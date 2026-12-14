import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const STATIC_PREFIXES = ['/_next/static', '/_next/image', '/sakuga/', '/images/'] as const;
const STATIC_EXACT_PATHS = new Set(['/favicon.ico', '/sitemap.xml', '/robots.txt']);

function isStaticAssetPath(pathname: string): boolean {
  if (STATIC_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function isDevPreviewPath(pathname: string): boolean {
  return pathname === '/dev-preview' || pathname.startsWith('/dev-preview/');
}

function isAuthCallbackPath(pathname: string): boolean {
  return pathname === '/auth/callback' || pathname.startsWith('/auth/callback/');
}

function isLoginPath(pathname: string): boolean {
  return pathname === '/login' || pathname.startsWith('/login/');
}

function isProtectedPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/chat' ||
    pathname.startsWith('/chat/') ||
    pathname === '/settings' ||
    pathname.startsWith('/settings/')
  );
}

function getSupabaseEnv(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
  } catch {
    return null;
  }

  return { url, anonKey };
}

function redirectWithCookies(
  targetUrl: URL,
  sourceResponse: NextResponse,
): NextResponse {
  const redirectResponse = NextResponse.redirect(targetUrl);

  sourceResponse.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie);
  });

  const cacheControl = sourceResponse.headers.get('cache-control');
  if (cacheControl) {
    redirectResponse.headers.set('cache-control', cacheControl);
  }

  return redirectResponse;
}

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  if (isStaticAssetPath(pathname)) {
    return NextResponse.next({ request });
  }

  if (isDevPreviewPath(pathname)) {
    if (process.env.NODE_ENV === 'production') {
      return new NextResponse('Not Found', { status: 404 });
    }
    return NextResponse.next({ request });
  }

  if (isAuthCallbackPath(pathname)) {
    return NextResponse.next({ request });
  }

  const supabaseEnv = getSupabaseEnv();

  if (!supabaseEnv) {
    if (isProtectedPath(pathname)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.search = '';
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(supabaseEnv.url, supabaseEnv.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        supabaseResponse = NextResponse.next({ request });

        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });

        Object.entries(headers).forEach(([key, value]) => {
          supabaseResponse.headers.set(key, value);
        });
      },
    },
  });

  let user: { id: string } | null = null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) {
      user = data.user;
    }
  } catch {
    user = null;
  }

  if (!user && isProtectedPath(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    return redirectWithCookies(loginUrl, supabaseResponse);
  }

  if (user && isLoginPath(pathname)) {
    const chatUrl = request.nextUrl.clone();
    chatUrl.pathname = '/chat';
    chatUrl.search = '';
    return redirectWithCookies(chatUrl, supabaseResponse);
  }

  return supabaseResponse;
}
