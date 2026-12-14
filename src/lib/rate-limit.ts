import type { SupabaseClient } from '@supabase/supabase-js';

export interface RateLimitRule {
  endpoint: string;
  limit: number;
  windowSeconds: number;
}

export const RATE_LIMITS = {
  chat: {
    endpoint: 'api:chat',
    limit: 20,
    windowSeconds: 60,
  },
  models: {
    endpoint: 'api:models',
    limit: 15,
    windowSeconds: 60,
  },
  settings: {
    endpoint: 'api:settings',
    limit: 30,
    windowSeconds: 60,
  },
  conversations: {
    endpoint: 'api:conversations',
    limit: 60,
    windowSeconds: 60,
  },
  feedback: {
    endpoint: 'api:feedback',
    limit: 60,
    windowSeconds: 60,
  },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitEndpoint = keyof typeof RATE_LIMITS;

export type RateLimitReason = 'ok' | 'rate_limited' | 'rpc_error';

export interface RateLimitResult {
  allowed: boolean;
  reason: RateLimitReason;
  endpoint: string;
  limit: number;
  windowSeconds: number;
  retryAfterSeconds?: number;
  error?: string;
}

type RpcCapableSupabaseClient = Pick<SupabaseClient, 'rpc'>;

function resolveRule(target: RateLimitEndpoint | RateLimitRule): RateLimitRule {
  if (typeof target === 'string') {
    return RATE_LIMITS[target];
  }
  return target;
}

export async function checkRateLimit(
  supabase: RpcCapableSupabaseClient,
  target: RateLimitEndpoint | RateLimitRule,
): Promise<RateLimitResult> {
  const rule = resolveRule(target);

  if (!rule.endpoint.trim() || rule.limit <= 0 || rule.windowSeconds <= 0) {
    return {
      allowed: false,
      reason: 'rpc_error',
      endpoint: rule.endpoint,
      limit: rule.limit,
      windowSeconds: rule.windowSeconds,
      error: 'Konfigurasi rate limit tidak valid.',
    };
  }

  try {
    const { data, error } = await supabase.rpc('check_rate_limit', {
      p_endpoint: rule.endpoint,
      p_limit: rule.limit,
      p_window_seconds: rule.windowSeconds,
    });

    if (error) {
      console.error('[rate-limit] RPC check_rate_limit gagal:', {
        endpoint: rule.endpoint,
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      const devDetail =
        process.env.NODE_ENV === 'development'
          ? ` (${[error.code, error.message].filter(Boolean).join(': ')})`
          : '';
      return {
        allowed: false,
        reason: 'rpc_error',
        endpoint: rule.endpoint,
        limit: rule.limit,
        windowSeconds: rule.windowSeconds,
        error: `Gagal memverifikasi batas permintaan.${devDetail}`,
      };
    }

    if (data === true) {
      return {
        allowed: true,
        reason: 'ok',
        endpoint: rule.endpoint,
        limit: rule.limit,
        windowSeconds: rule.windowSeconds,
      };
    }

    return {
      allowed: false,
      reason: 'rate_limited',
      endpoint: rule.endpoint,
      limit: rule.limit,
      windowSeconds: rule.windowSeconds,
      retryAfterSeconds: rule.windowSeconds,
      error: 'Terlalu banyak permintaan. Coba lagi sebentar.',
    };
  } catch (err) {
    console.error('[rate-limit] Exception saat memanggil check_rate_limit:', {
      endpoint: rule.endpoint,
      error: err instanceof Error ? err.message : String(err),
    });
    const devDetail =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? ` (${err.message})`
        : '';
    return {
      allowed: false,
      reason: 'rpc_error',
      endpoint: rule.endpoint,
      limit: rule.limit,
      windowSeconds: rule.windowSeconds,
      error: `Gagal memverifikasi batas permintaan.${devDetail}`,
    };
  }
}
