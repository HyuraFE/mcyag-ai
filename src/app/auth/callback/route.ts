import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
]);

function resolveSafeNextPath(rawNext: string | null): string {
  if (!rawNext) {
    return '/chat';
  }

  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\r\n\0]/.test(trimmed)
  ) {
    return '/chat';
  }

  return trimmed;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type');
  const nextPath = resolveSafeNextPath(searchParams.get('next'));

  const loginErrorUrl = new URL('/login', request.url);
  loginErrorUrl.searchParams.set('error', 'auth_callback_failed');

  if (!code && !(tokenHash && type && ALLOWED_OTP_TYPES.has(type as EmailOtpType))) {
    return NextResponse.redirect(loginErrorUrl);
  }

  try {
    const supabase = await createClient();

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        return NextResponse.redirect(loginErrorUrl);
      }
      return NextResponse.redirect(new URL(nextPath, request.url));
    }

    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash as string,
      type: type as EmailOtpType,
    });

    if (error) {
      return NextResponse.redirect(loginErrorUrl);
    }

    return NextResponse.redirect(new URL(nextPath, request.url));
  } catch {
    return NextResponse.redirect(loginErrorUrl);
  }
}
