import { NextResponse, type NextRequest } from 'next/server';
import { CryptoError, encryptApiKey, getApiKeyHint } from '@/lib/crypto';
import {
  DEFAULT_PROVIDER_PRESET,
  PROVIDER_CONFIGS,
  resolveProviderBaseUrl,
  type ProviderPreset,
} from '@/lib/providers';
import { checkRateLimit } from '@/lib/rate-limit';
import { assertSafeExternalUrl, SsrfError } from '@/lib/ssrf';
import { createClient } from '@/lib/supabase/server';
import { formatValidationError, settingsPutSchema } from '@/lib/validation';

export const runtime = 'nodejs';

interface UserSettingsRow {
  provider_preset: ProviderPreset;
  base_url: string;
  api_key_hint: string;
  model_id: string;
  custom_system_prompt: string | null;
  updated_at: string;
}

interface SettingsResponsePayload {
  providerPreset: ProviderPreset;
  baseUrl: string;
  hasKey: boolean;
  keyHint: string | null;
  modelId: string;
  customSystemPrompt: string | null;
  updatedAt: string | null;
}

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

function toSettingsResponse(row: UserSettingsRow | null): SettingsResponsePayload {
  if (!row) {
    return {
      providerPreset: DEFAULT_PROVIDER_PRESET,
      baseUrl: PROVIDER_CONFIGS[DEFAULT_PROVIDER_PRESET].defaultBaseUrl,
      hasKey: false,
      keyHint: null,
      modelId: '',
      customSystemPrompt: null,
      updatedAt: null,
    };
  }

  const trimmedHint = row.api_key_hint.trim();

  return {
    providerPreset: row.provider_preset,
    baseUrl: row.base_url,
    hasKey: trimmedHint.length > 0,
    keyHint: trimmedHint.length > 0 ? trimmedHint : null,
    modelId: row.model_id,
    customSystemPrompt: row.custom_system_prompt,
    updatedAt: row.updated_at,
  };
}

export async function GET() {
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

  const { data, error } = await supabase
    .from('user_settings')
    .select(
      'provider_preset, base_url, api_key_hint, model_id, custom_system_prompt, updated_at',
    )
    .eq('user_id', user.id)
    .maybeSingle<UserSettingsRow>();

  if (error) {
    return NextResponse.json(
      { error: 'Gagal memuat pengaturan pengguna.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(toSettingsResponse(data), {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}

export async function PUT(request: NextRequest) {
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

  const rateLimit = await checkRateLimit(supabase, 'settings');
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Payload JSON tidak valid.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = settingsPutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: formatValidationError(parsed.error) },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const { providerPreset, baseUrl, apiKey, modelId, customSystemPrompt } =
    parsed.data;

  let resolvedBaseUrl: string;
  try {
    resolvedBaseUrl = resolveProviderBaseUrl(providerPreset, baseUrl);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Base URL provider tidak valid.',
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    await assertSafeExternalUrl(resolvedBaseUrl);
  } catch (error) {
    const message =
      error instanceof SsrfError
        ? 'Base URL tidak diizinkan atau gagal divalidasi oleh proteksi SSRF.'
        : 'Gagal memvalidasi Base URL provider.';
    return NextResponse.json(
      { error: message },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let apiKeyEncrypted: string;
  let apiKeyHint: string;

  if (apiKey !== undefined) {
    try {
      apiKeyEncrypted = encryptApiKey(apiKey);
      apiKeyHint = getApiKeyHint(apiKey);
    } catch (error) {
      if (error instanceof CryptoError) {
        return NextResponse.json(
          { error: 'Konfigurasi enkripsi server belum siap.' },
          { status: 500, headers: NO_STORE_HEADERS },
        );
      }
      return NextResponse.json(
        { error: 'Gagal mengenkripsi API key.' },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
  } else {
    const { data: existing, error: existingError } = await supabase
      .from('user_settings')
      .select('api_key_encrypted, api_key_hint')
      .eq('user_id', user.id)
      .maybeSingle<{ api_key_encrypted: string; api_key_hint: string }>();

    if (existingError) {
      return NextResponse.json(
        { error: 'Gagal memeriksa pengaturan yang tersimpan.' },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }

    if (!existing || !existing.api_key_encrypted) {
      return NextResponse.json(
        { error: 'API key wajib diisi saat menyimpan pengaturan pertama kali.' },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    apiKeyEncrypted = existing.api_key_encrypted;
    apiKeyHint = existing.api_key_hint;
  }

  const { data: saved, error: upsertError } = await supabase
    .from('user_settings')
    .upsert(
      {
        user_id: user.id,
        provider_preset: providerPreset,
        base_url: resolvedBaseUrl,
        api_key_encrypted: apiKeyEncrypted,
        api_key_hint: apiKeyHint,
        model_id: modelId,
        custom_system_prompt: customSystemPrompt,
      },
      { onConflict: 'user_id' },
    )
    .select(
      'provider_preset, base_url, api_key_hint, model_id, custom_system_prompt, updated_at',
    )
    .single<UserSettingsRow>();

  if (upsertError || !saved) {
    return NextResponse.json(
      { error: 'Gagal menyimpan pengaturan pengguna.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(toSettingsResponse(saved), {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
