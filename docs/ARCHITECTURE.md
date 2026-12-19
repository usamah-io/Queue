# Arsitektur Teknis — Queue (Tahap Fondasi)

Dokumen ini menjelaskan arsitektur aktual yang telah diimplementasikan pada tahap fondasi proyek **Queue**.

## 1. Stack & Konfigurasi Proyek

Aplikasi dibangun sebagai **satu proyek full-stack** (frontend dan endpoint API dalam satu aplikasi SvelteKit):

- **Framework:** `@sveltejs/kit` v3 + `svelte` v5 (mode runes diaktifkan untuk seluruh kode proyek di `vite.config.ts`)
- **Bahasa:** TypeScript (`strict: true`)
- **Bundler & Adapter:** Vite v8 + `@sveltejs/adapter-vercel` (dikonfigurasi di `vite.config.ts`)
- **Package Manager:** Bun (`bun.lock`, versi paket Supabase terkunci eksak di `package.json`)
- **Supabase SDK:** `@supabase/supabase-js` dan `@supabase/ssr`
- **Aliases:** Menggunakan *subpath imports* standar SvelteKit 3 di `package.json`:
  - `#lib` -> `./src/lib/index.ts`
  - `#lib/*` -> `./src/lib/*`
- **TypeScript Config:**
  - `tsconfig.json` meng-extend `$app/tsconfig` untuk kode aplikasi (`src/` dan `vite.config.ts`, mengecualikan `src/service-worker`).
  - `src/service-worker/tsconfig.json` meng-extend `$app/tsconfig/service-worker` khusus konteks `WebWorker`.
  - Script `bun run check` menjalankan `svelte-kit sync`, `svelte-check`, dan `tsc` untuk service worker sekaligus.

## 2. Struktur Direktori Aktual

```text
.
├── .env.example
├── .gitignore
├── AI_AGENT_REFERENCE.md
├── README.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── docs/
│   ├── ARCHITECTURE.md
│   └── PRD.md
├── static/
│   ├── icons/
│   │   ├── icon-192.png
│   │   ├── icon-192-maskable.png
│   │   ├── icon-512.png
│   │   └── icon-512-maskable.png
│   ├── manifest.webmanifest
│   ├── offline.html
│   └── robots.txt
└── src/
    ├── app.css
    ├── app.d.ts
    ├── app.html
    ├── env.ts
    ├── hooks.server.ts
    ├── service-worker/
    │   ├── index.ts
    │   └── tsconfig.json
    ├── lib/
    │   ├── index.ts
    │   ├── assets/favicon.svg
    │   ├── auth/redirect.ts
    │   ├── components/
    │   │   ├── EnvNotice.svelte
    │   │   └── InstallAppButton.svelte
    │   ├── server/
    │   │   └── supabase-admin.ts
    │   └── supabase/
    │       └── config.ts
    └── routes/
        ├── +layout.server.ts
        ├── +layout.ts
        ├── +layout.svelte
        ├── +page.svelte
        ├── api/
        │   └── health/+server.ts
        ├── auth/
        │   └── callback/+server.ts
        ├── dashboard/
        │   ├── +page.server.ts
        │   └── +page.svelte
        └── login/
            ├── +page.server.ts
            └── +page.svelte
```

## 3. Manajemen Environment & Isolasi Secret

Variabel lingkungan dideklarasikan eksplisit di `src/env.ts` memakai `defineEnvVars` dari `@sveltejs/kit/env`:

| Variabel | Modul Import | Scope | Keterangan |
| --- | --- | --- | --- |
| `PUBLIC_SUPABASE_URL` | `$app/env/public` | Publik (server & klien) | URL proyek Supabase |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `$app/env/public` | Publik (server & klien) | Publishable key baru (`sb_publishable_...`) |
| `SUPABASE_SECRET_KEY` | `$app/env/private` | **Server-only** | Secret key baru (`sb_secret_...`) |

Mekanisme keamanan dan ketahanan:
- Semua variabel memakai validator opsional sehingga aplikasi **tidak crash** saat build maupun runtime ketika `.env` belum diisi.
- `src/lib/supabase/config.ts` memeriksa kelengkapan dan validitas URL/key publik, menolak penggunaan `sb_secret_` pada variabel publik, dan menyediakan daftar variabel yang kurang untuk ditampilkan oleh komponen `EnvNotice.svelte`.
- `src/lib/server/supabase-admin.ts` berada di direktori server-only (`src/lib/server/`) dan mengimpor `SUPABASE_SECRET_KEY` dari `$app/env/private`. SvelteKit build guard memblokir segala upaya mengimpor modul ini ke kode klien.

## 4. Alur Autentikasi Supabase SSR (Google OAuth)

Proyek ini mengikuti pola resmi `@supabase/ssr` berbasis cookie untuk SvelteKit:

1. **Request Hook (`src/hooks.server.ts`):**
   - Jika env Supabase valid, membuat `event.locals.supabase` per-request via `createServerClient` dengan `cookies.getAll` dan `cookies.setAll` (`path: '/'`).
   - Jika env belum diisi, `event.locals.supabase = null` dan aplikasi tetap berjalan normal.
   - Menyediakan `event.locals.safeGetSession()` yang memanggil `supabase.auth.getUser()` untuk memvalidasi token langsung ke server Supabase Auth sebelum mengembalikan `{ session, user }`.
   - Meneruskan header respons `content-range` dan `x-supabase-api-version` lewat `filterSerializedResponseHeaders`.
2. **Root Layout (`+layout.server.ts`, `+layout.ts`, `+layout.svelte`):**
   - `+layout.server.ts` memanggil `safeGetSession()` dan meneruskan `session`, `user`, cookie berawalan `sb-`, serta status env (tanpa nilai rahasia) ke layout universal.
   - `+layout.ts` mendaftarkan `depends('supabase:auth')` dan membuat `createBrowserClient` di browser atau `createServerClient` saat SSR (hanya bila env valid).
   - `+layout.svelte` mendengarkan `supabase.auth.onAuthStateChange` dan memanggil `invalidate('supabase:auth')` saat sesi berubah.
3. **Login (`/login`):**
   - Jika sudah terautentikasi, server load langsung mengarahkan ke `/dashboard` (atau path internal aman dari parameter `next`).
   - Tombol **"Masuk dengan Google"** memanggil `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: '<origin>/auth/callback' } })`.
   - Jika env belum diisi, tombol dinonaktifkan dan peringatan `EnvNotice` ditampilkan.
4. **OAuth Callback (`/auth/callback`):**
   - Endpoint `GET /auth/callback` menukar parameter `code` (PKCE) menjadi cookie sesi melalui `locals.supabase.auth.exchangeCodeForSession(code)`.
   - Parameter `next` disanitasi melalui `sanitizeRedirectPath()` untuk mencegah celah *open redirect*.
   - Jika kode tidak valid, dibatalkan, atau env belum diisi, pengguna diarahkan kembali ke `/login` dengan kode error yang aman.
5. **Dashboard Terproteksi (`/dashboard`) & Keluar:**
   - `+page.server.ts` memanggil `locals.safeGetSession()`; jika `user` kosong, langsung `redirect(303, '/login?next=/dashboard')`.
   - Menampilkan nama (dari metadata tampilan) dan email pengguna.
   - Tombol **"Keluar"** mengirim form `POST ?/signout` ke server action yang memanggil `locals.supabase.auth.signOut()` (dilindungi CSRF bawaan SvelteKit) lalu redirect ke `/login`.

## 5. Endpoint API

Seluruh endpoint API ditempatkan di bawah `src/routes/api/**/+server.ts`.

- `GET /api/health` (`src/routes/api/health/+server.ts`): Mengembalikan JSON `{ "ok": true }` dengan header `Cache-Control: no-store`.

## 6. Arsitektur PWA & Service Worker

- **Manifest:** `static/manifest.webmanifest` (`name`, `short_name`, `display: "standalone"`, `theme_color: "#0f766e"`, ikon PNG placeholder `192x192` dan `512x512` untuk purpose `any` dan `maskable`), ditautkan dari `src/app.html`.
- **Tombol Pasang Aplikasi:** `src/lib/components/InstallAppButton.svelte` menangkap event `beforeinstallprompt`, menyimpan prompt secara reaktif dengan runes Svelte 5, menampilkan tombol **"Pasang Aplikasi"** ketika perangkat memenuhi syarat instalasi, dan menyembunyikannya kembali saat mode `standalone` atau setelah event `appinstalled`.
- **Service Worker (`src/service-worker/index.ts`):**
  - Menggunakan modul SvelteKit 3 (`$app/service-worker`, `$app/manifest`, `$app/env`, `$app/paths`, `$app/env/public`).
  - Meng-cache **hanya** aset build `immutable` (app shell JS/CSS) dan file statis `assets` (`manifest.webmanifest`, ikon, `offline.html`, `robots.txt`) dengan nama cache berversi (`queue-shell-${version}`).
  - **Network-only (tidak pernah di-cache):**
    - Semua permintaan non-GET.
    - Semua permintaan ke origin `PUBLIC_SUPABASE_URL`, domain `*.supabase.co` / `*.supabase.in`, dan endpoint `/auth/v1`, `/rest/v1`, `/realtime/v1`, `/storage/v1`.
    - Semua permintaan ke `/api` dan `/api/*`.
    - Semua permintaan ke `/auth` dan `/auth/*`.
    - Semua permintaan lintas origin dan data SvelteKit (`/__data.json`).
  - Permintaan navigasi HTML tidak disimpan ke Cache Storage agar data pengguna di `/dashboard` tidak pernah ter-cache; hanya jatuh ke halaman statis `static/offline.html` ketika perangkat benar-benar offline.
