import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptApiKey } from '@/lib/crypto';
import { SsrfError } from '@/lib/ssrf';

const TEST_ENCRYPTION_SECRET =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_USER_ID = '11111111-1111-4111-8111-111111111111';
const TEST_CONV_ID = '22222222-2222-4222-8222-222222222222';
const TEST_API_KEY = 'sk-super-secret-miyagi-key-987654321';

interface MockSettingsRow {
  user_id: string;
  provider_preset: string;
  base_url: string;
  api_key_encrypted: string;
  model_id: string;
  custom_system_prompt: string | null;
}

interface MockConversationRow {
  id: string;
  user_id: string;
  title: string;
  mode: 'santai' | 'fokus';
  created_at: string;
  updated_at: string;
}

interface MockMessageRow {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  feedback: 'like' | null;
  model_used: string | null;
  created_at: string;
}

interface MockDbState {
  user: { id: string } | null;
  rateLimitAllowed: boolean;
  rateLimitRpcError: boolean;
  settings: MockSettingsRow[];
  conversations: MockConversationRow[];
  messages: MockMessageRow[];
  updatedConversationCalls: number;
}

let dbState: MockDbState;
let nextIdCounter = 1;

function nextUuid(prefix: string): string {
  const suffix = String(nextIdCounter++).padStart(12, '0');
  return `${prefix}-0000-4000-8000-${suffix}`;
}

function createMockSupabase() {
  const applyFilters = <T extends Record<string, unknown>>(
    rows: T[],
    filters: Array<{ col: string; val: unknown }>,
  ): T[] =>
    rows.filter((row) => filters.every((f) => row[f.col] === f.val));

  const createQueryBuilder = (table: string) => {
    const filters: Array<{ col: string; val: unknown }> = [];
    const orders: Array<{ col: string; ascending: boolean }> = [];
    let limitCount: number | null = null;
    let action: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: Record<string, unknown> | null = null;
    let expectSingle: 'single' | 'maybeSingle' | null = null;

    const getTableRows = (): Record<string, unknown>[] => {
      if (table === 'user_settings') {
        return dbState.settings as unknown as Record<string, unknown>[];
      }
      if (table === 'conversations') {
        return dbState.conversations as unknown as Record<string, unknown>[];
      }
      if (table === 'messages') {
        return dbState.messages as unknown as Record<string, unknown>[];
      }
      return [];
    };

    const execute = async (): Promise<{ data: unknown; error: unknown }> => {
      if (action === 'insert' && payload) {
        const now = new Date(Date.now() + nextIdCounter * 1000).toISOString();
        if (table === 'conversations') {
          const row: MockConversationRow = {
            id: (payload.id as string | undefined) ?? nextUuid('33333333'),
            user_id: payload.user_id as string,
            title: payload.title as string,
            mode: (payload.mode as 'santai' | 'fokus') ?? 'santai',
            created_at: now,
            updated_at: now,
          };
          dbState.conversations.push(row);
          return { data: expectSingle ? row : [row], error: null };
        }

        if (table === 'messages') {
          const row: MockMessageRow = {
            id: (payload.id as string | undefined) ?? nextUuid('44444444'),
            conversation_id: payload.conversation_id as string,
            user_id: payload.user_id as string,
            role: payload.role as 'user' | 'assistant',
            content: payload.content as string,
            feedback: null,
            model_used: (payload.model_used as string | null | undefined) ?? null,
            created_at: now,
          };
          dbState.messages.push(row);
          return { data: expectSingle ? row : [row], error: null };
        }
      }

      if (action === 'update' && payload) {
        const rows = applyFilters(getTableRows(), filters);
        for (const row of rows) {
          Object.assign(row, payload);
        }
        if (table === 'conversations' && 'updated_at' in payload) {
          dbState.updatedConversationCalls += 1;
        }
        return { data: rows, error: null };
      }

      if (action === 'delete') {
        if (table === 'messages') {
          const toDelete = new Set(
            applyFilters(getTableRows(), filters).map((row) => row.id),
          );
          dbState.messages = dbState.messages.filter((m) => !toDelete.has(m.id));
        }
        return { data: null, error: null };
      }

      // select
      let rows = [...applyFilters(getTableRows(), filters)];
      if (orders.length > 0) {
        rows.sort((a, b) => {
          for (const ord of orders) {
            const av = String(a[ord.col] ?? '');
            const bv = String(b[ord.col] ?? '');
            if (av !== bv) {
              return ord.ascending ? av.localeCompare(bv) : bv.localeCompare(av);
            }
          }
          return 0;
        });
      }
      if (limitCount !== null) {
        rows = rows.slice(0, limitCount);
      }

      if (expectSingle === 'maybeSingle') {
        return { data: rows[0] ?? null, error: null };
      }
      if (expectSingle === 'single') {
        return rows[0]
          ? { data: rows[0], error: null }
          : { data: null, error: { message: 'Row not found' } };
      }
      return { data: rows, error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      insert(data: Record<string, unknown>) {
        action = 'insert';
        payload = data;
        return builder;
      },
      update(data: Record<string, unknown>) {
        action = 'update';
        payload = data;
        return builder;
      },
      delete() {
        action = 'delete';
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push({ col, val });
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orders.push({ col, ascending: opts?.ascending ?? true });
        return builder;
      },
      limit(count: number) {
        limitCount = count;
        return builder;
      },
      single() {
        expectSingle = 'single';
        return execute();
      },
      maybeSingle() {
        expectSingle = 'maybeSingle';
        return execute();
      },
      then<TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
        onfulfilled?:
          | ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>)
          | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
      ) {
        return execute().then(onfulfilled, onrejected);
      },
    };

    return builder;
  };

  return {
    auth: {
      async getUser() {
        return { data: { user: dbState.user }, error: null };
      },
    },
    async rpc() {
      if (dbState.rateLimitRpcError) {
        return { data: null, error: { message: 'RPC unavailable' } };
      }
      return { data: dbState.rateLimitAllowed, error: null };
    },
    from(table: string) {
      return createQueryBuilder(table);
    },
  };
}

const mockAssertSafeExternalUrl = vi.fn();
const mockSsrfSafeFetch = vi.fn<typeof globalThis.fetch>();

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => createMockSupabase(),
}));

vi.mock('@/lib/ssrf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ssrf')>();
  return {
    ...actual,
    assertSafeExternalUrl: (...args: unknown[]) =>
      mockAssertSafeExternalUrl(...args),
    ssrfSafeFetch: (...args: Parameters<typeof globalThis.fetch>) =>
      mockSsrfSafeFetch(...args),
  };
});

import { POST } from './route';

function makeOpenAiSseResponse(
  deltas: Array<Record<string, unknown>>,
  options?: { abortAfterIndex?: number; controller?: AbortController },
): Response {
  const encoder = new TextEncoder();
  let idx = 0;

  const stream = new ReadableStream<Uint8Array>({
    async pull(streamController) {
      if (idx < deltas.length) {
        const delta = deltas[idx];
        const payload = {
          id: 'chatcmpl-test',
          object: 'chat.completion.chunk',
          created: 1700000000,
          model: 'test-model',
          choices: [
            {
              index: 0,
              delta,
              finish_reason: null,
            },
          ],
        };
        streamController.enqueue(
          encoder.encode(`data: ${JSON.stringify(payload)}\n\n`),
        );

        const currentIdx = idx;
        idx += 1;

        if (
          options?.abortAfterIndex !== undefined &&
          currentIdx === options.abortAfterIndex &&
          options.controller
        ) {
          await new Promise((resolve) => setTimeout(resolve, 15));
          options.controller.abort();
          return;
        }
        return;
      }

      const finalPayload = {
        id: 'chatcmpl-test',
        object: 'chat.completion.chunk',
        created: 1700000000,
        model: 'test-model',
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      };
      streamController.enqueue(
        encoder.encode(`data: ${JSON.stringify(finalPayload)}\n\ndata: [DONE]\n\n`),
      );
      streamController.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

async function readStreamText(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

describe('POST /api/chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.API_KEY_ENCRYPTION_SECRET = TEST_ENCRYPTION_SECRET;
    process.env.NEXT_PUBLIC_APP_URL = 'https://mcyag.pylexia.fun';
    nextIdCounter = 1;

    dbState = {
      user: { id: TEST_USER_ID },
      rateLimitAllowed: true,
      rateLimitRpcError: false,
      settings: [
        {
          user_id: TEST_USER_ID,
          provider_preset: 'pylex',
          base_url: 'https://llm.pylex.my.id/v1',
          api_key_encrypted: encryptApiKey(TEST_API_KEY, TEST_ENCRYPTION_SECRET),
          model_id: 'miyagi-fast-v1',
          custom_system_prompt: 'Selalu jawab ringkas.',
        },
      ],
      conversations: [],
      messages: [],
      updatedConversationCalls: 0,
    };

    mockAssertSafeExternalUrl.mockResolvedValue({
      url: new URL('https://llm.pylex.my.id/v1'),
      hostname: 'llm.pylex.my.id',
      addresses: [{ address: '1.1.1.1', family: 4 }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mengembalikan 401 jika user belum login', async () => {
    dbState.user = null;
    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Halo Miyagi' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('mengembalikan 429 dengan Retry-After jika melebihi rate limit', async () => {
    dbState.rateLimitAllowed = false;
    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Halo Miyagi' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
  });

  it('mengembalikan 400 jika body invalid', async () => {
    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it('mengembalikan 422 jika user_settings belum dikonfigurasi', async () => {
    dbState.settings = [];
    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Halo' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('SETTINGS_NOT_CONFIGURED');
  });

  it('mengembalikan 400 jika base_url ditolak proteksi SSRF', async () => {
    mockAssertSafeExternalUrl.mockRejectedValueOnce(
      new SsrfError('Blocked private IP'),
    );
    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Halo' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('SSRF_BLOCKED');
  });

  it('membuat percakapan baru, menyaring <think> lintas chunk & reasoning, menyimpan sekali dengan model_used, dan tidak membocorkan API key', async () => {
    let capturedRequestBody: Record<string, unknown> | null = null;
    const capturedHeaders: Record<string, string> = {};

    dbState.settings[0].provider_preset = 'openrouter';
    dbState.settings[0].base_url = 'https://openrouter.ai/api/v1';

    mockSsrfSafeFetch.mockImplementationOnce(async (_url, init) => {
      capturedRequestBody = JSON.parse(String(init?.body ?? '{}')) as Record<
        string,
        unknown
      >;
      const hdrs = new Headers(init?.headers);
      hdrs.forEach((value, key) => {
        capturedHeaders[key.toLowerCase()] = value;
      });

      return makeOpenAiSseResponse([
        { role: 'assistant', reasoning_content: 'Internal reasoning secret' },
        { content: '<thi' },
        { content: 'nk>Monolog rahasia' },
        { content: '</thi' },
        { content: 'nk>\n\n*melirik sinis* Kenapa juga ' },
        { content: 'aku harus bantuin kamu?' },
      ]);
    });

    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Tolong jelasin soal integral dasar dong',
        mode: 'fokus',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const convId = res.headers.get('X-Conversation-Id');
    expect(convId).toBeTruthy();

    const streamedText = await readStreamText(res);
    expect(streamedText).toBe('*melirik sinis* Kenapa juga aku harus bantuin kamu?');
    expect(streamedText).not.toContain('<think>');
    expect(streamedText).not.toContain('Monolog rahasia');
    expect(streamedText).not.toContain('Internal reasoning secret');
    expect(streamedText).not.toContain(TEST_API_KEY);

    // Header OpenRouter & Authorization terkirim ke upstream
    expect(capturedHeaders['x-title']).toBe('mcyag-ai');
    expect(capturedHeaders['http-referer']).toBe('https://mcyag.pylexia.fun');
    expect(capturedHeaders['authorization']).toBe(`Bearer ${TEST_API_KEY}`);

    // System prompt 3-layer Miyagi Shiori terkirim ke upstream
    const sentMessages = (
      capturedRequestBody as unknown as {
        messages: Array<{ role: string; content: string }>;
      }
    ).messages;
    expect(sentMessages[0].role).toBe('system');
    expect(sentMessages[0].content).toContain('Miyagi Shiori');
    expect(sentMessages[0].content).toContain('Mode Aktif: Fokus');
    expect(sentMessages[0].content).toContain('Selalu jawab ringkas.');

    // Percakapan & 2 pesan (user + assistant) tersimpan persis sekali
    expect(dbState.conversations).toHaveLength(1);
    expect(dbState.conversations[0].id).toBe(convId);
    expect(dbState.conversations[0].mode).toBe('fokus');
    expect(dbState.conversations[0].title).toBe(
      'Tolong jelasin soal integral dasar dong',
    );

    expect(dbState.messages).toHaveLength(2);
    expect(dbState.messages[0].role).toBe('user');
    expect(dbState.messages[1].role).toBe('assistant');
    expect(dbState.messages[1].content).toBe(
      '*melirik sinis* Kenapa juga aku harus bantuin kamu?',
    );
    expect(dbState.messages[1].model_used).toBe('miyagi-fast-v1');
    expect(dbState.updatedConversationCalls).toBe(1);
  });

  it('membatasi konteks maksimal 20 pesan terakhir dan mendukung regenerate (hapus pesan asisten terakhir)', async () => {
    dbState.conversations.push({
      id: TEST_CONV_ID,
      user_id: TEST_USER_ID,
      title: 'Diskusi Lama',
      mode: 'fokus',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    });

    // 25 pesan (user/assistant bergantian, terakhir assistant ke-25)
    for (let i = 1; i <= 25; i++) {
      dbState.messages.push({
        id: nextUuid('55555555'),
        conversation_id: TEST_CONV_ID,
        user_id: TEST_USER_ID,
        role: i % 2 === 1 ? 'user' : 'assistant',
        content: `Pesan ke-${i}`,
        feedback: i === 25 ? null : null,
        model_used: i % 2 === 0 ? 'old-model' : null,
        created_at: new Date(1700000000000 + i * 1000).toISOString(),
      });
    }
    // Tambah 1 pesan assistant di paling akhir (ke-26)
    const lastAssistantId = nextUuid('66666666');
    dbState.messages.push({
      id: lastAssistantId,
      conversation_id: TEST_CONV_ID,
      user_id: TEST_USER_ID,
      role: 'assistant',
      content: 'Jawaban lama yang mau diganti',
      feedback: 'like',
      model_used: 'old-model',
      created_at: new Date(1700000000000 + 26 * 1000).toISOString(),
    });

    let sentContextMessages: Array<{ role: string; content: string }> = [];
    mockSsrfSafeFetch.mockImplementationOnce(async (_url, init) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        messages: Array<{ role: string; content: string }>;
      };
      sentContextMessages = parsed.messages;
      return makeOpenAiSseResponse([{ content: 'Jawaban baru hasil regenerate.' }]);
    });

    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: TEST_CONV_ID,
        regenerate: true,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const output = await readStreamText(res);
    expect(output).toBe('Jawaban baru hasil regenerate.');

    // Pesan assistant terakhir dihapus sebelum stream ulang
    expect(dbState.messages.some((m) => m.id === lastAssistantId)).toBe(false);

    // 1 system + 20 pesan konteks terakhir (bukan 25)
    expect(sentContextMessages[0].role).toBe('system');
    expect(sentContextMessages[0].content).toContain('Mode Aktif: Fokus');
    expect(sentContextMessages.slice(1)).toHaveLength(20);
    expect(sentContextMessages[1].content).toBe('Pesan ke-6');
    expect(sentContextMessages[20].content).toBe('Pesan ke-25');

    // Jawaban baru tersimpan dengan model_used terbaru
    const savedAssistant = dbState.messages[dbState.messages.length - 1];
    expect(savedAssistant.role).toBe('assistant');
    expect(savedAssistant.content).toBe('Jawaban baru hasil regenerate.');
    expect(savedAssistant.model_used).toBe('miyagi-fast-v1');
  });

  it('menyimpan teks parsial secara idempoten saat stream di-abort (onAbort) tanpa duplikasi', async () => {
    const abortController = new AbortController();

    mockSsrfSafeFetch.mockImplementationOnce(async () =>
      makeOpenAiSseResponse(
        [
          { content: '<think>rahasia</think>Bagian pertama ' },
          { content: 'yang sempat keluar.' },
          { content: ' Bagian yang tidak sempat keluar.' },
        ],
        { abortAfterIndex: 1, controller: abortController },
      ),
    );

    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Ceritakan sesuatu yang panjang' }),
      signal: abortController.signal,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    await readStreamText(res);

    const assistantMessages = dbState.messages.filter(
      (m) => m.role === 'assistant',
    );
    expect(assistantMessages).toHaveLength(1);
    expect(assistantMessages[0].content).toBe(
      'Bagian pertama yang sempat keluar.',
    );
    expect(assistantMessages[0].model_used).toBe('miyagi-fast-v1');
    expect(dbState.updatedConversationCalls).toBe(1);
  });

  it('tidak menyimpan pesan asisten kosong jika di-abort saat masih di dalam blok <think>', async () => {
    const abortController = new AbortController();

    mockSsrfSafeFetch.mockImplementationOnce(async () =>
      makeOpenAiSseResponse(
        [
          { content: '<think>masih berpikir panjang...' },
          { content: ' belum selesai berpikir' },
        ],
        { abortAfterIndex: 0, controller: abortController },
      ),
    );

    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Tes abort dalam think' }),
      signal: abortController.signal,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const out = await readStreamText(res);
    expect(out).toBe('');

    const assistantMessages = dbState.messages.filter(
      (m) => m.role === 'assistant',
    );
    expect(assistantMessages).toHaveLength(0);
  });

  it('tidak membocorkan API key saat upstream menolak key (401) dan mengembalikan error terstruktur', async () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    mockSsrfSafeFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            message: `Incorrect API key provided: ${TEST_API_KEY}`,
            type: 'invalid_request_error',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const req = new Request('http://localhost:7755/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Tes key salah' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(502);

    const bodyText = await res.text();
    expect(bodyText).not.toContain(TEST_API_KEY);
    const bodyJson = JSON.parse(bodyText) as { code: string };
    expect(bodyJson.code).toBe('UPSTREAM_AUTH_ERROR');

    // Pastikan console.error juga tidak pernah mencatat API key asli
    for (const call of consoleErrorSpy.mock.calls) {
      expect(call.join(' ')).not.toContain(TEST_API_KEY);
    }
  });
});
