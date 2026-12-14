import type { NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Jalankan proxy pada semua route halaman kecuali:
     * - api (Route Handler menangani validasi sesi & respons JSON 401 sendiri)
     * - _next/static (aset statis build Next.js)
     * - _next/image (optimasi gambar Next.js)
     * - favicon.ico, sitemap.xml, robots.txt
     * - sakuga/* dan images/* (aset statis di public/)
     * - file statis umum (gambar, font, CSS, JS, sourcemap)
     */
    '/((?!api|_next/static|_next/image|favicon\\.ico|sitemap\\.xml|robots\\.txt|sakuga/|images/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff|woff2|ttf|otf)$).*)',
  ],
};
