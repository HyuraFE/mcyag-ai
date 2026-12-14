'use client';

import { Suspense, useMemo, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';

type AuthMode = 'signin' | 'signup';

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

function mapAuthError(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi tidak cocok. Coba periksa kembali.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email kamu belum diverifikasi. Cek kotak masuk atau folder spam.';
  }
  if (lower.includes('user already registered')) {
    return 'Email ini sudah terdaftar. Silakan pindah ke tab Masuk.';
  }
  if (lower.includes('password should be at least')) {
    return 'Kata sandi minimal 6 karakter.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.';
  }

  return 'Autentikasi gagal. Periksa data yang dimasukkan lalu coba lagi.';
}

function GoogleIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
    >
      <path
        d="M21.805 12.23c0-.7-.063-1.372-.18-2.018H12v3.82h5.498a4.7 4.7 0 0 1-2.04 3.084v2.562h3.3c1.931-1.778 3.047-4.398 3.047-7.448Z"
        fill="#4285F4"
      />
      <path
        d="M12 22c2.76 0 5.075-.916 6.766-2.478l-3.3-2.562c-.916.614-2.088.978-3.466.978-2.665 0-4.922-1.8-5.728-4.218H2.86v2.643A10.22 10.22 0 0 0 12 22Z"
        fill="#34A853"
      />
      <path
        d="M6.272 13.72A6.135 6.135 0 0 1 5.95 12c0-.597.11-1.178.322-1.72V7.637H2.86A10.214 10.214 0 0 0 1.78 12c0 1.648.395 3.208 1.08 4.363l3.412-2.643Z"
        fill="#FBBC05"
      />
      <path
        d="M12 6.062c1.5 0 2.848.516 3.908 1.53l2.93-2.93C17.07 3.015 14.756 2 12 2A10.22 10.22 0 0 0 2.86 7.637l3.412 2.643C7.078 7.862 9.335 6.062 12 6.062Z"
        fill="#EA4335"
      />
    </svg>
  );
}

function LoginCard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabaseReady = useMemo(() => isSupabaseConfigured(), []);

  const callbackError = searchParams.get('error');
  const nextPath = resolveSafeNextPath(searchParams.get('next'));

  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    callbackError === 'auth_callback_failed'
      ? 'Sesi login gagal diproses. Silakan coba masuk lagi.'
      : null,
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isBusy = isSubmitting || isGoogleLoading;

  async function handleGoogleLogin() {
    if (!supabaseReady || isBusy) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setIsGoogleLoading(true);

    try {
      const supabase = createClient();
      const callbackUrl = new URL('/auth/callback', window.location.origin);
      if (nextPath !== '/chat') {
        callbackUrl.searchParams.set('next', nextPath);
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: callbackUrl.toString(),
        },
      });

      if (error) {
        setErrorMessage(mapAuthError(error.message));
        setIsGoogleLoading(false);
      }
    } catch {
      setErrorMessage('Tidak bisa menghubungkan ke Google OAuth saat ini.');
      setIsGoogleLoading(false);
    }
  }

  async function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabaseReady || isBusy) {
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Email dan kata sandi wajib diisi.');
      return;
    }

    if (mode === 'signup' && password.length < 6) {
      setErrorMessage('Kata sandi minimal 6 karakter.');
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      const supabase = createClient();

      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          setErrorMessage(mapAuthError(error.message));
          setIsSubmitting(false);
          return;
        }

        router.push(nextPath);
        router.refresh();
        return;
      }

      const callbackUrl = new URL('/auth/callback', window.location.origin);
      if (nextPath !== '/chat') {
        callbackUrl.searchParams.set('next', nextPath);
      }

      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          emailRedirectTo: callbackUrl.toString(),
        },
      });

      if (error) {
        setErrorMessage(mapAuthError(error.message));
        setIsSubmitting(false);
        return;
      }

      if (data.session) {
        router.push(nextPath);
        router.refresh();
        return;
      }

      setStatusMessage(
        'Akun berhasil dibuat. Cek kotak masuk email kamu untuk tautan verifikasi sebelum masuk.',
      );
      setPassword('');
      setIsSubmitting(false);
    } catch {
      setErrorMessage('Terjadi kesalahan saat memproses autentikasi.');
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh w-full items-center justify-center bg-bg-page px-4 py-10 text-sk-ink">
      <section
        aria-labelledby="login-heading"
        className="w-full max-w-[420px] rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-sk-ink bg-sk-card p-6 shadow-[var(--sk-sh)] sm:p-8"
      >
        <header className="mb-6 flex items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[length:var(--sk-bw)] border-sk-ink bg-sk-soft text-base font-bold text-sk-ink"
          >
            M
          </div>
          <div className="min-w-0">
            <h1
              id="login-heading"
              className="text-xl font-bold leading-tight tracking-tight text-sk-ink"
            >
              mcyag-ai
            </h1>
            <p className="text-[13px] text-sk-dim">
              Masuk dulu sebelum mulai ngobrol dengan Miyagi.
            </p>
          </div>
        </header>

        {!supabaseReady && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border-[1.5px] border-sk-ink bg-bg-bubble-user px-3.5 py-3 text-[13.5px] leading-snug text-sk-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Konfigurasi Supabase belum diisi. Atur{' '}
              <code className="font-mono text-xs font-semibold">
                NEXT_PUBLIC_SUPABASE_URL
              </code>{' '}
              dan{' '}
              <code className="font-mono text-xs font-semibold">
                NEXT_PUBLIC_SUPABASE_ANON_KEY
              </code>{' '}
              di environment lokal untuk mengaktifkan login.
            </p>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border-[1.5px] border-sk-acc bg-[#fff2f7] px-3.5 py-3 text-[13.5px] leading-snug text-sk-ink"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-sk-ink"
              aria-hidden="true"
            />
            <p>{errorMessage}</p>
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="mb-5 flex items-start gap-2.5 rounded-xl border-[1.5px] border-sk-ink bg-bg-bubble-user px-3.5 py-3 text-[13.5px] leading-snug text-sk-ink"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-sk-ink"
              aria-hidden="true"
            />
            <p>{statusMessage}</p>
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={!supabaseReady || isBusy}
          className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border-[length:var(--sk-bw)] border-sk-ink bg-sk-card px-4 py-2.5 text-[15px] font-semibold text-sk-ink shadow-[var(--sk-sh)] transition-transform active:translate-x-[1px] active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isGoogleLoading ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <GoogleIcon />
          )}
          <span>
            {isGoogleLoading ? 'Menghubungkan ke Google…' : 'Lanjutkan dengan Google'}
          </span>
        </button>

        <div className="my-5 flex items-center gap-3" aria-hidden="true">
          <div className="h-px flex-1 bg-border-subtle" />
          <span className="text-xs font-medium text-sk-dim">atau pakai email</span>
          <div className="h-px flex-1 bg-border-subtle" />
        </div>

        <div
          role="group"
          aria-label="Pilih mode autentikasi"
          className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border-[1.5px] border-sk-ink bg-bg-sidebar p-1"
        >
          <button
            type="button"
            aria-pressed={mode === 'signin'}
            onClick={() => {
              setMode('signin');
              setErrorMessage(null);
              setStatusMessage(null);
            }}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm transition-colors ${
              mode === 'signin'
                ? 'border-[1.5px] border-sk-ink bg-sk-card font-bold text-sk-ink'
                : 'border-[1.5px] border-transparent font-medium text-sk-ink hover:bg-bg-page'
            }`}
          >
            Masuk
          </button>
          <button
            type="button"
            aria-pressed={mode === 'signup'}
            onClick={() => {
              setMode('signup');
              setErrorMessage(null);
              setStatusMessage(null);
            }}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm transition-colors ${
              mode === 'signup'
                ? 'border-[1.5px] border-sk-ink bg-sk-card font-bold text-sk-ink'
                : 'border-[1.5px] border-transparent font-medium text-sk-ink hover:bg-bg-page'
            }`}
          >
            Daftar
          </button>
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="login-email"
              className="block text-[13.5px] font-semibold text-sk-ink"
            >
              Email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              disabled={!supabaseReady || isBusy}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nama@contoh.com"
              className="w-full rounded-xl border-[1.5px] border-sk-ink bg-sk-card px-3.5 py-2.5 text-[15px] text-sk-ink placeholder:text-sk-dim disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-[13.5px] font-semibold text-sk-ink"
            >
              Kata Sandi
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={
                  mode === 'signin' ? 'current-password' : 'new-password'
                }
                required
                minLength={6}
                disabled={!supabaseReady || isBusy}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  mode === 'signin' ? 'Masukkan kata sandi' : 'Minimal 6 karakter'
                }
                className="w-full rounded-xl border-[1.5px] border-sk-ink bg-sk-card py-2.5 pr-11 pl-3.5 text-[15px] text-sk-ink placeholder:text-sk-dim disabled:cursor-not-allowed disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={
                  showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'
                }
                aria-pressed={showPassword}
                disabled={!supabaseReady || isBusy}
                className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-sk-ink hover:bg-bg-bubble-user disabled:cursor-not-allowed disabled:opacity-50"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={!supabaseReady || isBusy}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-[length:var(--sk-bw)] border-sk-ink bg-sk-ink px-4 py-2.5 text-[15px] font-semibold text-sk-on-pri shadow-[var(--sk-sh)] transition-transform active:translate-x-[1px] active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            <span>
              {isSubmitting
                ? mode === 'signin'
                  ? 'Sedang masuk…'
                  : 'Membuat akun…'
                : mode === 'signin'
                  ? 'Masuk dengan Email'
                  : 'Buat Akun Baru'}
            </span>
          </button>
        </form>

        <p className="mt-5 text-center text-[12.5px] leading-relaxed text-sk-dim">
          API key BYOK kamu disimpan terenkripsi AES-256-GCM di server dan tidak
          pernah dikirim kembali ke browser.
        </p>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh w-full items-center justify-center bg-bg-page px-4 py-10 text-sk-ink">
          <div className="w-full max-w-[420px] rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-sk-ink bg-sk-card p-8 text-center text-sm text-sk-dim shadow-[var(--sk-sh)]">
            Memuat halaman masuk…
          </div>
        </main>
      }
    >
      <LoginCard />
    </Suspense>
  );
}
