import { NextResponse, type NextRequest } from 'next/server';
import { CryptoError, decryptApiKey } from '@/lib/crypto';
import {
  buildProviderHeaders,
  DEFAULT_PROVIDER_PRESET,
  normalizeBaseUrl,
  resolveProviderBaseUrl,
  type ProviderPreset,
} from '@/lib/providers';
import { checkRateLimit } from '@/lib/rate-limit';
import { SsrfError, ssrfSafeFetch } from '@/lib/ssrf';
import { createClient } from '@/lib/supabase/server';
import { formatValidationError, modelsPostSchema } from '@/lib/validation';

export const runtime = 'nodejs';

const UPSTREAM_TIMEOUT_MS = 15_000;
const MAX_UPSTREAM_BODY_BYTES = 5 * 1024 * 1024;
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

interface SavedProviderRow {
  provider_preset: ProviderPreset;
  base_url: string;
  api_key_encrypted: string;
}

interface NormalizedModelItem {
  id: string;
  name?: string;
  ownedBy?: string;
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === 'AbortError' || error.name === 'TimeoutError';
}

function normalizeModelsPayload(payload: unknown): NormalizedModelItem[] | null {
  let rawList: unknown = null;

  if (Array.isArray(payload)) {
    rawList = payload;
  } else if (typeof payload === 'object' && payload !== null) {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) {
      rawList = record.data;
    } else if (Array.isArray(record.models)) {
      rawList = record.models;
    }
  }

  if (!Array.isArray(rawList)) {
    return null;
  }

  const uniqueById = new Map<string, NormalizedModelItem>();

  for (const entry of rawList) {
    if (typeof entry === 'string') {
      const id = entry.trim();
      if (id && !uniqueById.has(id)) {
        uniqueById.set(id, { id });
      }
      continue;
    }

    if (typeof entry !== 'object' || entry === null) {
      continue;
    }

    const record = entry as Record<string, unknown>;
    const rawId = typeof record.id === 'string' ? record.id.trim() : '';
    if (!rawId || uniqueById.has(rawId)) {
      continue;
    }

    const item: NormalizedModelItem = { id: rawId };
    if (typeof record.name === 'string' && record.name.trim()) {
      item.name = record.name.trim();
    }
    if (typeof record.owned_by === 'string' && record.owned_by.trim()) {
      item.ownedBy = record.owned_by.trim();
    }

    uniqueById.set(rawId, item);
  }

  return Array.from(uniqueById.values()).sort((a, b) =>
    a.id.localeCompare(b.id),
  );
}

export async function POST(request: NextRequest) {
  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json(
      { error: 'Layanan autentikasi belum dikonfigurasi.' },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Sesi tidak valid. Silakan masuk terlebih dahulu.' },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const rateLimit = await checkRateLimit(supabase, 'models');
  if (!rateLimit.allowed) {
    const status = rateLimit.reason === 'rate_limited' ? 429 : 500;
    const headers: Record<string, string> = { ...NO_STORE_HEADERS };
    if (rateLimit.retryAfterSeconds !== undefined) {
      headers['Retry-After'] = String(rateLimit.retryAfterSeconds);
    }
    return NextResponse.json(
      { error: rateLimit.error ?? 'Terlalu banyak permintaan.' },
      { status, headers },
    );
  }

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    if (text.trim().length > 0) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return NextResponse.json(
      { error: 'Payload JSON tidak valid.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = modelsPostSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: formatValidationError(parsed.error) },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const input = parsed.data;
  const needsSavedSettings =
    !input.apiKey ||
    (!input.providerPreset && !input.baseUrl) ||
    (input.providerPreset === 'custom' && !input.baseUrl);

  let savedSettings: SavedProviderRow | null = null;
  if (needsSavedSettings) {
    const { data, error } = await supabase
      .from('user_settings')
      .select('provider_preset, base_url, api_key_encrypted')
      .eq('user_id', user.id)
      .maybeSingle<SavedProviderRow>();

    if (error) {
      return NextResponse.json(
        { error: 'Gagal memuat konfigurasi provider tersimpan.' },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }

    savedSettings = data;
  }

  const preset: ProviderPreset =
    input.providerPreset ??
    (input.baseUrl ? 'custom' : savedSettings?.provider_preset) ??
    DEFAULT_PROVIDER_PRESET;

  let resolvedBaseUrl: string;
  try {
    resolvedBaseUrl = resolveProviderBaseUrl(
      preset,
      input.baseUrl ?? savedSettings?.base_url,
    );
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Base URL provider tidak valid.',
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let resolvedApiKey: string;
  if (input.apiKey) {
    resolvedApiKey = input.apiKey;
  } else if (savedSettings?.api_key_encrypted) {
    try {
      resolvedApiKey = decryptApiKey(savedSettings.api_key_encrypted);
    } catch (error) {
      const message =
        error instanceof CryptoError
          ? 'Gagal mendekripsi API key tersimpan.'
          : 'Gagal membaca API key tersimpan.';
      return NextResponse.json(
        { error: message },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
  } else {
    return NextResponse.json(
      {
        error:
          'API key belum tersedia. Isi API key di form atau simpan pengaturan terlebih dahulu.',
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const targetUrl = `${normalizeBaseUrl(resolvedBaseUrl)}/models`;
  const upstreamHeaders = new Headers({
    Accept: 'application/json',
    Authorization: `Bearer ${resolvedApiKey}`,
    ...buildProviderHeaders(preset, { baseUrl: resolvedBaseUrl }),
  });

  const timeoutSignal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  const combinedSignal = AbortSignal.any([request.signal, timeoutSignal]);

  let upstreamResponse: Response;
  try {
    upstreamResponse = await ssrfSafeFetch(targetUrl, {
      method: 'GET',
      headers: upstreamHeaders,
      redirect: 'error',
      signal: combinedSignal,
    });
  } catch (error) {
    if (error instanceof SsrfError) {
      return NextResponse.json(
        {
          error:
            'Endpoint provider ditolak oleh proteksi SSRF atau mencoba melakukan redirect.',
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    if (isAbortOrTimeoutError(error)) {
      return NextResponse.json(
        { error: 'Permintaan ke endpoint daftar model melebihi batas waktu.' },
        { status: 504, headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json(
      { error: 'Gagal menghubungi endpoint daftar model provider.' },
      { status: 502, headers: NO_STORE_HEADERS },
    );
  }

  if (!upstreamResponse.ok) {
    const status = upstreamResponse.status;
    let errorMessage = `Endpoint provider mengembalikan status ${status}.`;
    if (status === 401 || status === 403) {
      errorMessage =
        'Provider menolak API key (401/403). Periksa kembali API key kamu.';
    } else if (status === 404) {
      errorMessage =
        'Endpoint /models tidak ditemukan pada Base URL tersebut. Kamu tetap bisa mengisi Model ID secara manual.';
    } else if (status === 429) {
      errorMessage =
        'Provider membatasi jumlah permintaan (429). Coba lagi sebentar.';
    }

    return NextResponse.json(
      { error: errorMessage, upstreamStatus: status },
      { status: 502, headers: NO_STORE_HEADERS },
    );
  }

  const contentLengthHeader = upstreamResponse.headers.get('content-length');
  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_UPSTREAM_BODY_BYTES) {
      return NextResponse.json(
        { error: 'Respons daftar model dari provider terlalu besar.' },
        { status: 502, headers: NO_STORE_HEADERS },
      );
    }
  }

  let parsedPayload: unknown;
  try {
    const rawText = await upstreamResponse.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_UPSTREAM_BODY_BYTES) {
      return NextResponse.json(
        { error: 'Respons daftar model dari provider terlalu besar.' },
        { status: 502, headers: NO_STORE_HEADERS },
      );
    }
    parsedPayload = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      {
        error:
          'Format respons /models dari provider bukan JSON yang valid. Isi Model ID secara manual.',
      },
      { status: 502, headers: NO_STORE_HEADERS },
    );
  }

  const models = normalizeModelsPayload(parsedPayload);
  if (!models) {
    return NextResponse.json(
      {
        error:
          'Daftar model tidak ditemukan dalam respons provider. Isi Model ID secara manual.',
      },
      { status: 502, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { models },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
