const OPEN_THINK_TAG = '<think>';
const CLOSE_THINK_TAG = '</think>';

/**
 * Tipe stream part Vercel AI SDK (`ai` v7 fullStream / UIMessageChunk)
 * yang berisi reasoning internal dan harus diabaikan.
 */
export const REASONING_STREAM_PART_TYPES: ReadonlySet<string> = new Set([
  'reasoning',
  'reasoning-start',
  'reasoning-delta',
  'reasoning-end',
  'reasoning-file',
  'redacted-reasoning',
]);

export interface StreamPartLike {
  type: string;
  [key: string]: unknown;
}

/**
 * Mengecek apakah sebuah stream part/chunk adalah reasoning part
 * yang harus dibuang sebelum dikirim ke client atau disimpan ke DB.
 */
export function isReasoningStreamPart(part: unknown): boolean {
  if (typeof part !== 'object' || part === null || !('type' in part)) {
    return false;
  }

  const partType = (part as { type: unknown }).type;
  return typeof partType === 'string' && REASONING_STREAM_PART_TYPES.has(partType);
}

/**
 * Mencari panjang suffix terpanjang dari `lowerText` yang merupakan prefix
 * dari `lowerTag` (panjang 1..lowerTag.length - 1).
 */
function findPartialTagSuffixLength(lowerText: string, lowerTag: string): number {
  const maxLen = Math.min(lowerText.length, lowerTag.length - 1);

  for (let len = maxLen; len >= 1; len--) {
    if (lowerTag.startsWith(lowerText.slice(lowerText.length - len))) {
      return len;
    }
  }

  return 0;
}

/**
 * State-machine streaming filter untuk membuang blok `<think>...</think>`
 * secara real-time, termasuk tag case-insensitive, multiple blocks, dan tag
 * yang terbelah di batas chunk (hingga per 1 karakter).
 */
export class ThinkTagFilter {
  private inThink = false;
  private pending = '';
  private leadingWhitespace = '';
  private hasEmittedContent = false;
  private trimLeadingWhitespace = false;

  get isInsideThink(): boolean {
    return this.inThink;
  }

  private appendSafeText(text: string): string {
    if (text.length === 0) {
      return '';
    }

    if (this.trimLeadingWhitespace) {
      const trimmed = text.replace(/^\s+/, '');
      if (trimmed.length === 0) {
        return '';
      }
      this.trimLeadingWhitespace = false;
      this.hasEmittedContent = true;
      return trimmed;
    }

    if (!this.hasEmittedContent) {
      if (/^\s+$/.test(text)) {
        this.leadingWhitespace += text;
        return '';
      }
      const prefix = this.leadingWhitespace;
      this.leadingWhitespace = '';
      this.hasEmittedContent = true;
      return prefix + text;
    }

    return text;
  }

  push(chunk: string): string {
    if (!chunk) {
      return '';
    }

    let data = this.pending + chunk;
    this.pending = '';
    let output = '';

    while (data.length > 0) {
      const lower = data.toLowerCase();

      if (!this.inThink) {
        const openIdx = lower.indexOf(OPEN_THINK_TAG);

        if (openIdx !== -1) {
          if (openIdx > 0) {
            output += this.appendSafeText(data.slice(0, openIdx));
          }
          if (!this.hasEmittedContent) {
            this.leadingWhitespace = '';
          }
          this.inThink = true;
          data = data.slice(openIdx + OPEN_THINK_TAG.length);
          continue;
        }

        const partialLen = findPartialTagSuffixLength(lower, OPEN_THINK_TAG);
        const safeEnd = data.length - partialLen;

        if (safeEnd > 0) {
          output += this.appendSafeText(data.slice(0, safeEnd));
        }
        this.pending = partialLen > 0 ? data.slice(safeEnd) : '';
        break;
      } else {
        const closeIdx = lower.indexOf(CLOSE_THINK_TAG);

        if (closeIdx !== -1) {
          this.inThink = false;
          if (!this.hasEmittedContent) {
            this.leadingWhitespace = '';
            this.trimLeadingWhitespace = true;
          }
          data = data.slice(closeIdx + CLOSE_THINK_TAG.length);
          continue;
        }

        // Buang isi reasoning yang sudah pasti bukan bagian dari `</think>`
        // agar penggunaan memori tetap O(1).
        const partialLen = findPartialTagSuffixLength(lower, CLOSE_THINK_TAG);
        this.pending = partialLen > 0 ? data.slice(data.length - partialLen) : '';
        break;
      }
    }

    return output;
  }

  /**
   * Flush akhir stream normal maupun saat `onAbort`:
   * - Jika masih di dalam `<think>` yang belum ditutup, buang seluruh buffer
   *   reasoning dan kembalikan `""`.
   * - Jika di luar `<think>`, kembalikan sisa teks biasa yang tertahan di buffer.
   */
  flush(): string {
    if (this.inThink) {
      this.reset();
      return '';
    }

    let output = '';
    if (this.pending.length > 0) {
      output = this.appendSafeText(this.pending);
    } else if (
      !this.hasEmittedContent &&
      !this.trimLeadingWhitespace &&
      this.leadingWhitespace.length > 0
    ) {
      output = this.leadingWhitespace;
    }

    this.reset();
    return output;
  }

  reset(): void {
    this.inThink = false;
    this.pending = '';
    this.leadingWhitespace = '';
    this.hasEmittedContent = false;
    this.trimLeadingWhitespace = false;
  }
}

export function createThinkTagFilter(): ThinkTagFilter {
  return new ThinkTagFilter();
}

export function stripThinkTags(text: string): string {
  const filter = new ThinkTagFilter();
  return filter.push(text) + filter.flush();
}

export function createThinkFilterTransform(): TransformStream<string, string> {
  const filter = new ThinkTagFilter();

  return new TransformStream<string, string>({
    transform(chunk, controller) {
      const output = filter.push(chunk);
      if (output.length > 0) {
        controller.enqueue(output);
      }
    },
    flush(controller) {
      const remaining = filter.flush();
      if (remaining.length > 0) {
        controller.enqueue(remaining);
      }
    },
  });
}

/**
 * Memfilter satu stream part dari Vercel AI SDK (`fullStream` / `UIMessageChunk`):
 * - Mengembalikan `null` untuk semua reasoning parts.
 * - Jika `thinkFilter` diberikan dan part bertipe `text-delta`, membersihkan
 *   blok `<think>...</think>` dari properti `text` (fullStream) atau `delta` (UIMessageChunk).
 */
export function filterStreamPart<T extends StreamPartLike>(
  part: T,
  thinkFilter?: ThinkTagFilter,
): T | null {
  if (isReasoningStreamPart(part)) {
    return null;
  }

  if (thinkFilter && part.type === 'text-delta') {
    if (typeof part.text === 'string') {
      const filtered = thinkFilter.push(part.text);
      if (filtered.length === 0) {
        return null;
      }
      return { ...part, text: filtered };
    }

    if (typeof part.delta === 'string') {
      const filtered = thinkFilter.push(part.delta);
      if (filtered.length === 0) {
        return null;
      }
      return { ...part, delta: filtered };
    }
  }

  return part;
}

/**
 * TransformStream untuk memfilter stream part Vercel AI SDK (`fullStream` / `UIMessageChunk`):
 * membuang reasoning parts, menyaring `<think>...</think>` pada `text-delta`,
 * dan melakukan flush aman sebelum `text-end` atau saat stream berakhir.
 */
export function createStreamPartFilterTransform<
  T extends StreamPartLike,
>(): TransformStream<T, T> {
  const filter = new ThinkTagFilter();
  let lastTextDeltaShape: { field: 'text' | 'delta'; id?: string } | null = null;

  const enqueueRemaining = (
    controller: TransformStreamDefaultController<T>,
    fallbackId?: string,
  ): void => {
    const remaining = filter.flush();
    if (remaining.length === 0) {
      return;
    }

    const field = lastTextDeltaShape?.field ?? 'text';
    const id = lastTextDeltaShape?.id ?? fallbackId;
    const syntheticPart: StreamPartLike = {
      type: 'text-delta',
      [field]: remaining,
      ...(id !== undefined ? { id } : {}),
    };
    controller.enqueue(syntheticPart as T);
  };

  return new TransformStream<T, T>({
    transform(part, controller) {
      if (part.type === 'text-delta') {
        const id = typeof part.id === 'string' ? part.id : undefined;
        if (typeof part.text === 'string') {
          lastTextDeltaShape = { field: 'text', id };
        } else if (typeof part.delta === 'string') {
          lastTextDeltaShape = { field: 'delta', id };
        }
      }

      if (part.type === 'text-end') {
        const id = typeof part.id === 'string' ? part.id : undefined;
        enqueueRemaining(controller, id);
        controller.enqueue(part);
        return;
      }

      const filtered = filterStreamPart(part, filter);
      if (filtered !== null) {
        controller.enqueue(filtered);
      }
    },
    flush(controller) {
      enqueueRemaining(controller);
    },
  });
}
