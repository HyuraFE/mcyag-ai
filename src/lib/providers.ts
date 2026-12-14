export const PROVIDER_PRESETS = ['pylex', 'openrouter', 'openai', 'custom'] as const;

export type ProviderPreset = (typeof PROVIDER_PRESETS)[number];

export interface ProviderPresetConfig {
  id: ProviderPreset;
  label: string;
  defaultBaseUrl: string;
  requiresCustomBaseUrl: boolean;
}

export const DEFAULT_PROVIDER_PRESET: ProviderPreset = 'pylex';
export const OPENROUTER_APP_TITLE = 'mcyag-ai';

export const PROVIDER_CONFIGS: Record<ProviderPreset, ProviderPresetConfig> = {
  pylex: {
    id: 'pylex',
    label: 'Pylex Router',
    defaultBaseUrl: 'https://llm.pylex.my.id/v1',
    requiresCustomBaseUrl: false,
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    requiresCustomBaseUrl: false,
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    requiresCustomBaseUrl: false,
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    defaultBaseUrl: '',
    requiresCustomBaseUrl: true,
  },
};

export function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

export function resolveProviderBaseUrl(
  preset: ProviderPreset,
  customBaseUrl?: string | null,
): string {
  const config = PROVIDER_CONFIGS[preset];

  if (!config.requiresCustomBaseUrl) {
    return normalizeBaseUrl(config.defaultBaseUrl);
  }

  const normalized = normalizeBaseUrl(customBaseUrl ?? '');
  if (!normalized) {
    throw new Error('Base URL wajib diisi untuk preset provider custom.');
  }

  return normalized;
}

export function isOpenRouterTarget(
  preset: ProviderPreset,
  baseUrl?: string | null,
): boolean {
  if (preset === 'openrouter') {
    return true;
  }

  if (!baseUrl) {
    return false;
  }

  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase();
    return hostname === 'openrouter.ai' || hostname.endsWith('.openrouter.ai');
  } catch {
    return false;
  }
}

export interface BuildProviderHeadersOptions {
  appUrl?: string | null;
  baseUrl?: string | null;
}

function resolveValidRefererUrl(rawUrl?: string | null): string | null {
  const candidate = rawUrl?.trim();
  if (!candidate) {
    return null;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function buildProviderHeaders(
  preset: ProviderPreset,
  options: BuildProviderHeadersOptions = {},
): Record<string, string> {
  if (!isOpenRouterTarget(preset, options.baseUrl)) {
    return {};
  }

  const headers: Record<string, string> = {
    'X-Title': OPENROUTER_APP_TITLE,
  };

  const referer = resolveValidRefererUrl(
    options.appUrl ?? process.env.NEXT_PUBLIC_APP_URL,
  );
  if (referer) {
    headers['HTTP-Referer'] = referer;
  }

  return headers;
}
