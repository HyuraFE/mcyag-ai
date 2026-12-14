import { describe, expect, it } from 'vitest';
import {
  REASONING_STREAM_PART_TYPES,
  ThinkTagFilter,
  createStreamPartFilterTransform,
  createThinkFilterTransform,
  createThinkTagFilter,
  filterStreamPart,
  isReasoningStreamPart,
  stripThinkTags,
  type StreamPartLike,
} from './stream-filter';

async function collectStream<T>(stream: ReadableStream<T>): Promise<T[]> {
  const reader = stream.getReader();
  const chunks: T[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
  }
  return chunks;
}

describe('stream-filter', () => {
  describe('stripThinkTags (blok utuh, multiple, case-insensitive, whitespace)', () => {
    it('mempertahankan teks biasa tanpa tag <think>', () => {
      const text = 'Halo, hasilnya 2 < 5 dan 10 > 3. Gunakan <div> biasa.';
      expect(stripThinkTags(text)).toBe(text);
    });

    it('menghapus blok <think>...</think> di awal teks beserta whitespace/newline berlebih setelahnya', () => {
      expect(stripThinkTags('<think>berpikir dulu...</think>\n\n  Halo dunia')).toBe(
        'Halo dunia',
      );
      expect(stripThinkTags('  \n<think>cek dulu</think>\n\nJawaban akhir')).toBe(
        'Jawaban akhir',
      );
    });

    it('menghapus blok <think> di tengah dan akhir tanpa merusak spasi normal di tengah kalimat', () => {
      expect(stripThinkTags('Halo <think>internal</think> dunia')).toBe(
        'Halo  dunia',
      );
      expect(stripThinkTags('Kalimat pertama. <think>ragu</think>Kalimat kedua.')).toBe(
        'Kalimat pertama. Kalimat kedua.',
      );
      expect(stripThinkTags('Selesai.<think>catatan akhir</think>')).toBe(
        'Selesai.',
      );
    });

    it('menangani beberapa blok <think> dalam satu respons dan case-insensitive', () => {
      const input =
        '<THINK>langkah 1</Think>\n\n<tHiNk>langkah 2</THINK>\nJawaban utama <Think>cek ulang</tHiNk>selesai.';
      expect(stripThinkTags(input)).toBe('Jawaban utama selesai.');
    });

    it('menangani karakter < yang mendahului <think> secara berurutan', () => {
      expect(stripThinkTags('<<think>secret</think>halo')).toBe('<halo');
      expect(stripThinkTags('<th<think>secret</think>halo')).toBe('<thhalo');
    });
  });

  describe('ThinkTagFilter state machine (chunk terbelah, partial suffix, abort/flush)', () => {
    it('menangani tag <think> dan </think> yang terbelah di berbagai batas chunk', () => {
      const filter = createThinkTagFilter();
      const chunks = [
        '<th',
        'ink>langkah ',
        'rahasia</t',
        'hin',
        'k>\n',
        '\n  ',
        'Hasil: ',
        'x < ',
        'y',
      ];

      let out = '';
      for (const chunk of chunks) {
        out += filter.push(chunk);
      }
      out += filter.flush();

      expect(out).toBe('Hasil: x < y');
      expect(filter.isInsideThink).toBe(false);
    });

    it('menangani streaming 1 karakter per chunk untuk tag campuran dan multiple blocks', () => {
      const input =
        '<ThInK>monolog 1</tHiNk>\n\nJawaban: a < b <THINK>monolog 2</think> dan <div>ok</div>';
      const filter = new ThinkTagFilter();

      let out = '';
      for (const ch of input) {
        out += filter.push(ch);
      }
      out += filter.flush();

      expect(out).toBe('Jawaban: a < b  dan <div>ok</div>');
    });

    it('menahan suffix kandidat tag parsial agar <thi tidak bocor sebelum jelas bukan <think>', () => {
      const filter = createThinkTagFilter();

      expect(filter.push('<')).toBe('');
      expect(filter.push('t')).toBe('');
      expect(filter.push('h')).toBe('');
      expect(filter.push('i')).toBe('');
      expect(filter.push('n')).toBe('');
      expect(filter.push('k')).toBe('');
      expect(filter.push('>')).toBe('');
      expect(filter.isInsideThink).toBe(true);
      expect(filter.push('rahasia internal')).toBe('');
      expect(filter.push('</thi')).toBe('');
      expect(filter.push('nk>\n\nAman')).toBe('Aman');
      expect(filter.flush()).toBe('');
    });

    it('melepas kandidat parsial dengan aman ketika karakter berikutnya membuktikan bukan <think>', () => {
      const filter = createThinkTagFilter();

      expect(filter.push('a ')).toBe('a ');
      expect(filter.push('<')).toBe('');
      expect(filter.push(' b')).toBe('< b');
      expect(filter.push(' dan <ti')).toBe(' dan <ti');
      expect(filter.push(' atau <div')).toBe(' atau <div');
      expect(filter.flush()).toBe('');
    });

    it('mem-flush teks biasa berawalan < dengan aman jika stream selesai di luar <think>', () => {
      for (const trailing of ['a < b', 'a <', '<div', '<ti', '<thi', '   <th']) {
        const filter = createThinkTagFilter();
        const streamed = filter.push(trailing);
        const flushed = filter.flush();
        expect(streamed + flushed).toBe(trailing);
      }
    });

    it('membuang seluruh isi reasoning tanpa bocor ketika flush() dipanggil pada <think> unclosed (abort/EOF)', () => {
      const filter1 = createThinkTagFilter();
      expect(filter1.push('<think>monolog panjang tanpa penutup')).toBe('');
      expect(filter1.isInsideThink).toBe(true);
      expect(filter1.flush()).toBe('');
      expect(filter1.isInsideThink).toBe(false);

      const filter2 = createThinkTagFilter();
      expect(filter2.push('<think>rahasia </thi')).toBe('');
      expect(filter2.flush()).toBe('');

      const filter3 = createThinkTagFilter();
      expect(filter3.push('Teks aman. <think>rahasia setelah teks')).toBe(
        'Teks aman. ',
      );
      expect(filter3.isInsideThink).toBe(true);
      expect(filter3.flush()).toBe('');
      // Idempoten saat flush dipanggil ulang
      expect(filter3.flush()).toBe('');
    });

    it('tidak membocorkan whitespace awal sebelum <think> yang unclosed atau hanya berisi <think>', () => {
      expect(stripThinkTags('   \n<think>unclosed')).toBe('');
      expect(stripThinkTags('<think>hanya berpikir</think>\n\n   ')).toBe('');
    });

    it('mendukung reset() agar instance bisa dipakai ulang bersih', () => {
      const filter = createThinkTagFilter();
      expect(filter.push('<think>terpotong')).toBe('');
      expect(filter.isInsideThink).toBe(true);

      filter.reset();
      expect(filter.isInsideThink).toBe(false);
      expect(filter.push('Bersih')).toBe('Bersih');
      expect(filter.flush()).toBe('');
    });
  });

  describe('createThinkFilterTransform (TransformStream<string, string>)', () => {
    it('menyaring stream teks lintas chunk dan mem-flush sisa teks aman', async () => {
      const inputChunks = ['<th', 'ink>rahasia</', 'think>\n\n', 'Halo ', '<th'];
      const source = new ReadableStream<string>({
        start(controller) {
          for (const chunk of inputChunks) {
            controller.enqueue(chunk);
          }
          controller.close();
        },
      });

      const out = await collectStream(
        source.pipeThrough(createThinkFilterTransform()),
      );
      expect(out.join('')).toBe('Halo <th');
    });

    it('membuang unclosed <think> pada akhir TransformStream', async () => {
      const source = new ReadableStream<string>({
        start(controller) {
          controller.enqueue('Awal ');
          controller.enqueue('<think>tidak ditutup');
          controller.close();
        },
      });

      const out = await collectStream(
        source.pipeThrough(createThinkFilterTransform()),
      );
      expect(out.join('')).toBe('Awal ');
    });
  });

  describe('Vercel AI SDK stream part helpers', () => {
    it('isReasoningStreamPart mengenali seluruh tipe reasoning dan mengabaikan non-reasoning', () => {
      for (const reasoningType of REASONING_STREAM_PART_TYPES) {
        expect(isReasoningStreamPart({ type: reasoningType })).toBe(true);
      }

      expect(isReasoningStreamPart({ type: 'reasoning', text: 'x' })).toBe(true);
      expect(isReasoningStreamPart({ type: 'reasoning-start', id: 'r1' })).toBe(
        true,
      );
      expect(
        isReasoningStreamPart({ type: 'reasoning-delta', id: 'r1', text: 'x' }),
      ).toBe(true);
      expect(isReasoningStreamPart({ type: 'reasoning-end', id: 'r1' })).toBe(
        true,
      );

      expect(
        isReasoningStreamPart({ type: 'text-delta', id: 't1', text: 'hi' }),
      ).toBe(false);
      expect(isReasoningStreamPart({ type: 'finish' })).toBe(false);
      expect(isReasoningStreamPart(null)).toBe(false);
      expect(isReasoningStreamPart(undefined)).toBe(false);
      expect(isReasoningStreamPart('reasoning')).toBe(false);
      expect(isReasoningStreamPart({})).toBe(false);
    });

    it('filterStreamPart mengabaikan reasoning parts dan menyaring text-delta (fullStream & UIMessageChunk)', () => {
      const filter = createThinkTagFilter();

      expect(
        filterStreamPart({ type: 'reasoning-start', id: 'r1' }, filter),
      ).toBeNull();
      expect(
        filterStreamPart(
          { type: 'reasoning-delta', id: 'r1', text: 'secret' },
          filter,
        ),
      ).toBeNull();
      expect(
        filterStreamPart({ type: 'reasoning-end', id: 'r1' }, filter),
      ).toBeNull();

      // fullStream shape (`text`)
      expect(
        filterStreamPart(
          { type: 'text-delta', id: 't1', text: '<think>rahasia' },
          filter,
        ),
      ).toBeNull();
      expect(
        filterStreamPart(
          { type: 'text-delta', id: 't1', text: '</think>\n\nHalo' },
          filter,
        ),
      ).toEqual({ type: 'text-delta', id: 't1', text: 'Halo' });

      // UIMessageChunk shape (`delta`)
      const uiFilter = createThinkTagFilter();
      expect(
        filterStreamPart(
          { type: 'text-delta', id: 'u1', delta: '<think>x</think>\nHai' },
          uiFilter,
        ),
      ).toEqual({ type: 'text-delta', id: 'u1', delta: 'Hai' });

      // Non-text, non-reasoning part lewat utuh
      const finishPart = { type: 'finish', finishReason: 'stop' };
      expect(filterStreamPart(finishPart, filter)).toBe(finishPart);
    });

    it('createStreamPartFilterTransform membuang reasoning parts, menyaring <think>, dan flush aman sebelum text-end', async () => {
      const parts: StreamPartLike[] = [
        { type: 'reasoning-start', id: 'r1' },
        { type: 'reasoning-delta', id: 'r1', text: 'internal reasoning' },
        { type: 'reasoning-end', id: 'r1' },
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', text: '<th' },
        { type: 'text-delta', id: 't1', text: 'ink>rahasia</think>\n\n' },
        { type: 'text-delta', id: 't1', text: 'Halo ' },
        { type: 'text-delta', id: 't1', text: '<th' },
        { type: 'text-end', id: 't1' },
        { type: 'finish', finishReason: 'stop' },
      ];

      const source = new ReadableStream<StreamPartLike>({
        start(controller) {
          for (const part of parts) {
            controller.enqueue(part);
          }
          controller.close();
        },
      });

      const out = await collectStream(
        source.pipeThrough(createStreamPartFilterTransform()),
      );

      expect(out).toEqual([
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', text: 'Halo ' },
        { type: 'text-delta', id: 't1', text: '<th' },
        { type: 'text-end', id: 't1' },
        { type: 'finish', finishReason: 'stop' },
      ]);
    });

    it('createStreamPartFilterTransform mendukung UIMessageChunk (delta) dan membuang unclosed <think>', async () => {
      const parts: StreamPartLike[] = [
        { type: 'reasoning-delta', id: 'r1', delta: 'rahasia' },
        { type: 'text-start', id: 'u1' },
        { type: 'text-delta', id: 'u1', delta: 'Jawab ' },
        { type: 'text-delta', id: 'u1', delta: '<think>unclosed' },
        { type: 'text-end', id: 'u1' },
      ];

      const source = new ReadableStream<StreamPartLike>({
        start(controller) {
          for (const part of parts) {
            controller.enqueue(part);
          }
          controller.close();
        },
      });

      const out = await collectStream(
        source.pipeThrough(createStreamPartFilterTransform()),
      );

      expect(out).toEqual([
        { type: 'text-start', id: 'u1' },
        { type: 'text-delta', id: 'u1', delta: 'Jawab ' },
        { type: 'text-end', id: 'u1' },
      ]);
    });
  });
});
