# mcyag-ai

Website chatbot AI berbasis **BYOK (Bring Your Own Key)** dengan persona **Miyagi Shiori** (`Miyagi`), dibangun menggunakan Next.js (App Router), React 19, Tailwind CSS v4, Vercel AI SDK, dan Supabase. Antarmukanya mengusung tema **Warm Pop-Ink** yang tenang untuk membaca percakapan panjang dan ekspresif pada kontrol aksi lewat `sakuga-vfx`.

## Fitur Utama

- **BYOK Multi-Provider:** Mendukung preset Pylex Router (`https://llm.pylex.my.id/v1`), OpenRouter, OpenAI, serta endpoint OpenAI-compatible kustom (HTTPS) lengkap dengan fetch daftar model otomatis (`/api/models`) atau input Model ID manual.
- **Persona Berlapis & Dual Mode:** System prompt 3 lapisan (Base Persona `Miyagi`, Mode `Santai` / `Fokus`, dan `Custom System Prompt` opsional dengan guardrail) yang bisa diganti kapan saja di tengah percakapan.
- **Streaming & Kontrol Percakapan:** Streaming real-time via Vercel AI SDK, filter otomatis blok reasoning `<think>...</think>`, tombol Stop Streaming (menyimpan teks parsial), Regenerate jawaban terakhir, Copy, Like/Feedback, serta Rename dan Delete riwayat chat.
- **Rendering Markdown & Kode:** Dukungan GitHub Flavored Markdown (`react-markdown` + `remark-gfm`) dan syntax highlighting (`shiki`) dengan tombol salin kode, tanpa raw HTML untuk mencegah XSS.
- **Tema Warm Pop-Ink & `sakuga-vfx`:** 5 custom element interaktif (`<sakuga-send>`, `<sakuga-like>`, `<sakuga-copy>`, `<sakuga-mode-switch>`, `<sakuga-new-chat>`) yang menghormati `prefers-reduced-motion: reduce` dan navigasi keyboard.

## Tech Stack

- **Framework:** Next.js 16 (App Router, TypeScript), React 19
- **Styling & UI:** Tailwind CSS v4, `lucide-react`, `sakuga-vfx` (Web Components), `Plus Jakarta Sans` & `JetBrains Mono`
- **AI & Streaming:** Vercel AI SDK (`ai`, `@ai-sdk/react`, `@ai-sdk/openai-compatible`)
- **Database & Auth:** Supabase (`@supabase/supabase-js`, `@supabase/ssr`) dengan Postgres Row Level Security (RLS)
- **Markdown & Validasi:** `react-markdown`, `remark-gfm`, `shiki`, `zod`
- **Testing & Quality:** Vitest, ESLint, TypeScript

## Mulai Cepat (Lokal)

### 1. Install Dependencies

```bash
npm install
```

### 2. Konfigurasi Environment

Salin `.env.example` menjadi `.env.local`:

```bash
cp .env.example .env.local
```

Buat kunci enkripsi 32-byte (64 karakter hex) untuk `API_KEY_ENCRYPTION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Isi variabel berikut di `.env.local`:

| Variabel | Wajib | Keterangan |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Ya | URL project Supabase (`https://<project-ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Ya | Anon/public key Supabase |
| `API_KEY_ENCRYPTION_SECRET` | Ya | Kunci server-only 64 hex char untuk enkripsi AES-256-GCM (jangan pakai prefix `NEXT_PUBLIC_`) |
| `NEXT_PUBLIC_APP_URL` | Ya | Base URL aplikasi (misal `http://localhost:7755`), dipakai untuk redirect OAuth dan header `HTTP-Referer` OpenRouter |

### 3. Setup Database & Auth Supabase

1. Jalankan skema migrasi [`supabase/migrations/0001_initial_schema.sql`](./supabase/migrations/0001_initial_schema.sql) di SQL Editor Supabase (atau lewat Supabase CLI). Migrasi ini membuat tabel `user_settings`, `conversations`, `messages`, `rate_limit_buckets`, RPC `check_rate_limit`, index, trigger `updated_at`, serta policy RLS ketat (`auth.uid() = user_id`).
2. Aktifkan provider **Email/Password** dan/atau **Google OAuth** di dashboard Supabase Auth, lalu daftarkan callback URL `<APP_URL>/auth/callback`.

### 4. Jalankan Development Server

```bash
npm run dev
```

Aplikasi berjalan di `http://localhost:7755` (`0.0.0.0:7755`).

> **Preview UI tanpa Supabase live:** Pada mode development (`NODE_ENV !== 'production'`), buka `http://localhost:7755/dev-preview` untuk melihat tampilan chat, blok kode, dan 5 kontrol `sakuga-vfx` tanpa login.

## Perintah NPM

```bash
npm run dev          # Jalankan dev server di 0.0.0.0:7755
npm run build:sakuga # Gabungkan src/sakuga/core.js + controls.js -> public/sakuga/bundle.js
npm run build        # Jalankan build:sakuga diikuti next build
npm run start        # Jalankan build production di 0.0.0.0:7755
npm run lint         # Jalankan ESLint
npm run typecheck    # Cek tipe TypeScript (tsc --noEmit)
npm test             # Jalankan unit test Vitest
```

## Struktur Proyek

```text
.
├── public/sakuga/bundle.js      # Bundle runtime SakugaFX (hasil npm run build:sakuga)
├── scripts/build-sakuga.mjs     # Script builder untuk bundle sakuga-vfx
├── supabase/migrations/         # Skema SQL, RLS, dan RPC rate limiting
└── src/
    ├── proxy.ts                 # Guard sesi Supabase pada route halaman (Next.js 16)
    ├── sakuga/                  # Source core.js dan 5 custom element controls.js
    ├── app/
    │   ├── api/                 # Route Handlers: chat, settings, models, conversations, feedback
    │   ├── auth/callback/       # Callback OAuth Supabase
    │   ├── chat/                # Halaman percakapan (/chat dan /chat/[id])
    │   ├── settings/            # Pengaturan BYOK, model, dan custom system prompt
    │   ├── login/               # Halaman login (Email/Password & Google OAuth)
    │   └── dev-preview/         # Preview UI lokal (otomatis 404 di production)
    ├── components/              # AppShell, Sidebar, ChatWorkspace, Composer, Markdown/Shiki, SakugaControls
    └── lib/                     # crypto, ssrf, rate-limit, providers, prompts, stream-filter, validation, supabase
```

## Keamanan & Arsitektur

- **Enkripsi API Key:** API key pengguna dienkripsi di server memakai `AES-256-GCM` dengan IV acak per penyimpanan (`v1:iv:tag:ciphertext`). Browser hanya menerima status `hasKey` dan 4 karakter terakhir (`keyHint`).
- **Proteksi SSRF:** Endpoint kustom wajib memakai `https://`, melalui validasi DNS terhadap alamat loopback, private, link-local, dan IPv4-mapped IPv6, serta mematikan redirect otomatis (`redirect: 'error'`).
- **Rate Limiting & Konteks:** Pembatasan frekuensi request memakai tabel `rate_limit_buckets` dan RPC `check_rate_limit` di Postgres. Pengiriman konteks dibatasi maksimal 20 pesan terakhir untuk efisiensi token.
- **Filter Output:** Stream server-side mengabaikan chunk `reasoning` dan membersihkan blok `<think>...</think>` lintas chunk secara real-time sebelum diteruskan ke UI maupun disimpan ke database.

## Dokumentasi Terkait

- [SPEC.md](./SPEC.md) - Spesifikasi teknis MVP, kontrak API, dan skema database
- [DESIGN.md](./DESIGN.md) - Panduan visual Warm Pop-Ink, token CSS, dan spesifikasi `sakuga-vfx`
- [PERSONA.md](./PERSONA.md) - Definisi persona Miyagi Shiori dan aturan mode `Santai` / `Fokus`
- [PLAN.md](./PLAN.md) - Rencana implementasi dan keputusan arsitektur
- [TASKS.md](./TASKS.md) - Daftar tugas pengembangan
