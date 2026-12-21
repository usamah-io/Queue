# Arsitektur Teknis — Queue

Dokumen ini menjelaskan arsitektur aktual yang telah diimplementasikan pada proyek **Queue** (fondasi aplikasi SvelteKit + PWA + autentikasi Supabase SSR serta rancangan/migrasi database SQL).

## 1. Stack & Konfigurasi Proyek

Aplikasi dibangun sebagai **satu proyek full-stack** (frontend dan endpoint API dalam satu aplikasi SvelteKit):

- **Framework:** `@sveltejs/kit` v3 + `svelte` v5 (mode runes diaktifkan untuk seluruh kode proyek di `vite.config.ts`)
- **Bahasa:** TypeScript (`strict: true`)
- **Bundler & Adapter:** Vite v8 + `@sveltejs/adapter-vercel` (dikonfigurasi di `vite.config.ts`)
- **Package Manager:** Bun (`bun.lock`, versi paket Supabase terkunci eksak di `package.json`)
- **Supabase SDK:** `@supabase/supabase-js` dan `@supabase/ssr` (diketik menggunakan `Database` dari `src/lib/types/database.ts`)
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
│   ├── DESIGN.md
│   ├── FLOWCHART.md
│   ├── PRD.md
│   └── diagrams/
├── supabase/
│   ├── migrations/
│   │   ├── 0001_init.sql
│   │   ├── 0002_event_staff_management.sql
│   │   ├── 0003_public_event_lookup.sql
│   │   └── 0004_meeting_links_and_room_defaults.sql
│   └── verify.sql
├── static/
│   ├── favicon.svg
│   ├── icons/
│   │   ├── apple-touch-icon.png
│   │   ├── favicon-32.png
│   │   ├── favicon-48.png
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
    │   ├── site-url.ts
    │   ├── site-url.test.ts
    │   ├── auth/
    │   │   ├── redirect.ts
    │   │   └── redirect.test.ts
    │   ├── components/
    │   │   ├── AppShell.svelte
    │   │   ├── ConnectionBadge.svelte
    │   │   ├── EnvNotice.svelte
    │   │   ├── EventStatusChip.svelte
    │   │   ├── InstallAppButton.svelte
    │   │   ├── StatusChip.svelte
    │   │   ├── Toast.svelte
    │   │   └── event/
    │   │       ├── QrShareCard.svelte
    │   │       ├── QueuePanel.svelte
    │   │       ├── RoomsPanel.svelte
    │   │       ├── SettingsPanel.svelte
    │   │       └── StaffPanel.svelte
    │   ├── queue/
    │   │   ├── helpers.ts
    │   │   ├── helpers.test.ts
    │   │   ├── meeting-link.ts
    │   │   ├── meeting-link.test.ts
    │   │   ├── my-entries-filter.ts
    │   │   ├── my-entries-filter.test.ts
    │   │   ├── stats.ts
    │   │   └── stats.test.ts
    │   ├── realtime/
    │   │   └── queue-subscription.ts
    │   ├── server/
    │   │   └── supabase-admin.ts
    │   ├── styles/
    │   │   └── tokens.css
    │   ├── supabase/
    │   │   ├── config.ts
    │   │   └── errors.ts
    │   ├── types/
    │   │   └── database.ts
    │   └── utils/
    │       └── notification-sound.ts
    └── routes/
        ├── +error.svelte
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
        ├── e/
        │   └── [code]/
        │       ├── +page.server.ts
        │       └── +page.svelte
        ├── events/
        │   └── [id]/
        │       ├── +page.server.ts
        │       └── +page.svelte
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
| `PUBLIC_SITE_URL` | `$app/env/public` | Publik (server & klien) | URL publik situs untuk QR & tautan check-in `/e/<code>` (opsional, fallback ke origin saat ini) |
| `SUPABASE_SECRET_KEY` | `$app/env/private` | **Server-only** | Secret key baru (`sb_secret_...`) |

Mekanisme keamanan dan ketahanan:
- Semua variabel memakai validator opsional sehingga aplikasi **tidak crash** saat build maupun runtime ketika `.env` belum diisi.
- `src/lib/supabase/config.ts` memeriksa kelengkapan dan validitas URL/key publik, menolak penggunaan `sb_secret_` pada variabel publik, dan menyediakan daftar variabel yang kurang untuk ditampilkan oleh komponen `EnvNotice.svelte`.
- `src/lib/server/supabase-admin.ts` berada di direktori server-only (`src/lib/server/`) dan mengimpor `SUPABASE_SECRET_KEY` dari `$app/env/private`. SvelteKit build guard memblokir segala upaya mengimpor modul ini ke kode klien.

## 4. Alur Autentikasi Supabase SSR (Google OAuth)

Proyek ini mengikuti pola resmi `@supabase/ssr` berbasis cookie untuk SvelteKit:

1. **Request Hook (`src/hooks.server.ts`):**
   - Jika env Supabase valid, membuat `event.locals.supabase` bertipe `SupabaseClient<Database>` per-request via `createServerClient<Database>` dengan `cookies.getAll` dan `cookies.setAll` (`path: '/'`).
   - Jika env belum diisi, `event.locals.supabase = null` dan aplikasi tetap berjalan normal.
   - Menyediakan `event.locals.safeGetSession()` yang memanggil `supabase.auth.getUser()` untuk memvalidasi token langsung ke server Supabase Auth sebelum mengembalikan `{ session, user }`.
   - Meneruskan header respons `content-range` dan `x-supabase-api-version` lewat `filterSerializedResponseHeaders`.
2. **Root Layout (`+layout.server.ts`, `+layout.ts`, `+layout.svelte`):**
   - `+layout.server.ts` memanggil `safeGetSession()` dan meneruskan `session`, `user`, cookie berawalan `sb-`, serta status env (tanpa nilai rahasia) ke layout universal.
   - `+layout.ts` mendaftarkan `depends('supabase:auth')` dan membuat `createBrowserClient<Database>` di browser atau `createServerClient<Database>` saat SSR (hanya bila env valid).
   - `+layout.svelte` mendengarkan `supabase.auth.onAuthStateChange` dan memanggil `invalidate('supabase:auth')` saat sesi berubah.
3. **Login (`/login`):**
   - Jika sudah terautentikasi, server load langsung mengarahkan ke `/dashboard` (atau path internal aman dari parameter `next`).
   - Saat env Supabase terisi, server load memeriksa status provider Google melalui endpoint publik `/auth/v1/settings` (mengirim header `apikey` publishable, timeout 3 detik, *fail-open* bila jaringan gagal). Jika `external.google === false`, halaman menampilkan peringatan panduan aktivasi di Supabase Dashboard sehingga pengguna tidak diarahkan ke error JSON mentah `400`.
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

- **Manifest & Ikon:** `static/manifest.webmanifest` (`name`, `short_name`, `display: "standalone"`, `theme_color: "#0f766e"`, `background_color: "#f7f4ee"`, ikon merek Queue huruf Q putih di kotak `#0f766e` ukuran `192x192` & `512x512` untuk `any` dan `maskable`), dilengkapi `static/favicon.svg`, `favicon-32.png`, `favicon-48.png`, dan `apple-touch-icon.png` (`180x180`) yang ditautkan dari `src/app.html`.
- **Tombol Pasang Aplikasi:** `src/lib/components/InstallAppButton.svelte` menangkap event `beforeinstallprompt`, menyimpan prompt secara reaktif dengan runes Svelte 5, menampilkan tombol **"Pasang Aplikasi"** ketika perangkat memenuhi syarat instalasi, dan menyembunyikannya kembali saat mode `standalone` atau setelah event `appinstalled`.
- **Service Worker (`src/service-worker/index.ts`):**
  - Menggunakan modul SvelteKit 3 (`$app/service-worker`, `$app/manifest`, `$app/env`, `$app/paths`, `$app/env/public`).
  - Meng-cache **hanya** aset build `immutable` (app shell JS/CSS) dan file statis `assets` (`manifest.webmanifest`, ikon, `offline.html`, `robots.txt`) dengan nama cache berversi (`queue-shell-${version}`).
  - **Network-only (tidak pernah di-cache):** semua permintaan non-GET, permintaan ke origin `PUBLIC_SUPABASE_URL` / `*.supabase.co` / `*.supabase.in` / endpoint `/auth/v1`, `/rest/v1`, `/realtime/v1`, `/storage/v1`, `/api/*`, `/auth/*`, lintas origin, dan `/__data.json`.
  - Permintaan navigasi HTML tidak disimpan ke Cache Storage agar data pengguna di `/dashboard` tidak pernah ter-cache; hanya jatuh ke halaman statis `static/offline.html` ketika perangkat benar-benar offline.

## 7. Arsitektur Database, RLS, GRANT, RPC, & Realtime

Skema database didefinisikan di `supabase/migrations/0001_init.sql`, `0002_event_staff_management.sql`, `0003_public_event_lookup.sql`, dan `0004_meeting_links_and_room_defaults.sql`, skenario pengujian di `supabase/verify.sql`, serta tipe TypeScript di `src/lib/types/database.ts`.

### 7.1 Model Data & Privasi

| Tabel | Primary Key | Ringkasan & Batasan Privasi |
| --- | --- | --- |
| `public.profiles` | `id` (`uuid` = `auth.users.id`) | `full_name`, `display_name`, `created_at`. Tidak menyimpan `email`. Dibuat otomatis lewat trigger `on_auth_user_created` (`private.handle_new_user`) + backfill untuk pengguna yang sudah ada. |
| `public.events` | `id` (`uuid`) | `code` (unik, 6 karakter alfanumerik kapital untuk QR `/e/<code>`), `name`, `status` (`open`/`closed`), `created_by`, `created_at`. |
| `public.event_members` | `(event_id, user_id)` | `role` (`admin`/`interviewer`), `created_at`. Sumber otorisasi staf (bukan `user_metadata`). |
| `public.rooms` | `id` (`uuid`) | `event_id`, `name` (unik per acara), `default_meet_link` (opsional, migrasi `0004`, tidak di-`GRANT SELECT` langsung ke `authenticated` agar tidak bocor ke peserta `waiting`), `created_at`. |
| `public.queue_entries` | `id` (`uuid`) | `event_id`, `user_id`, `number`, `display_name`, `status` (`waiting`/`called`/`in_progress`/`done`/`skipped`), `room_id`, `checked_in_at` (server `now()`), `called_at`, `started_at`, `finished_at`. Unik `(event_id, user_id)` & `(event_id, number)`. **Tanpa email dan tanpa nama lengkap.** |
| `public.entry_links` | `entry_id` (`uuid`) | `meet_link` (HTTPS `meet.google.com` atau `*.zoom.us`, 20–500 karakter via `private.is_valid_meeting_link`), `updated_by`, `updated_at`. Dipisahkan dari `queue_entries` untuk isolasi ketat tautan rapat online. |

**Indeks:** Seluruh kolom *foreign key* diindeks (`events_created_by_idx`, `event_members_user_id_idx`, `queue_entries_user_id_idx`, `queue_entries_room_id_idx`, `entry_links_updated_by_idx`) ditambah *partial index* `queue_entries_waiting_order_idx (event_id, number) WHERE status = 'waiting'` khusus untuk mempercepat `call_next()`.

### 7.2 Schema `private` (Helper Internal Anti-Rekursi)

Fungsi helper RLS (`private.is_event_staff`, `private.is_event_admin`, `private.is_event_participant`, `private.staff_can_view_profile`, `private.can_read_entry_link`) serta trigger `private.handle_new_user` ditempatkan di schema `private` yang tidak diekspos ke Data API (PostgREST). Seluruh helper menggunakan `SECURITY DEFINER SET search_path = ''` dan selalu memeriksa `(select auth.uid())` di dalam tubuh fungsi (tidak menerima `user_id` dari pemanggil).

### 7.3 Fungsi RPC Bisnis (`public`, `SECURITY DEFINER`, `SET search_path = ''`)

| Fungsi | Otorisasi | Mekanisme Utama |
| --- | --- | --- |
| `create_event(name)` | `authenticated` | Membuat acara dengan kode pendek unik 6 karakter dan otomatis mendaftarkan pembuat sebagai `admin` di `event_members`. |
| `check_in(event_code)` | `authenticated` | Memegang `pg_advisory_xact_lock` per acara; menolak bila acara `closed`; mengembalikan entri yang sudah ada bila check-in ganda; menetapkan nomor urut atomik & `checked_in_at = now()` server. |
| `call_next(event_id, room_id)` | Staf acara (`admin`/`interviewer`) | Memvalidasi `room_id` milik `event_id`; mengambil entri `waiting` nomor terkecil dengan `FOR UPDATE SKIP LOCKED`, mengubah ke `called`, mengisi `called_at`, serta otomatis menyalin `rooms.default_meet_link` ke `entry_links` bila belum ada link khusus (`ON CONFLICT DO NOTHING`, migrasi `0004`). |
| `set_entry_status(entry_id, new_status, room_id)` | Staf acara (`admin`/`interviewer`) | Mengunci baris (`FOR UPDATE`), memvalidasi transisi sah (`waiting->called`, `called->in_progress`, `in_progress->done`, `waiting/called->skipped`, `skipped->waiting` dengan nomor asli tetap), mengisi timestamp terkait, serta menyimpan `room_id` & menyalin `default_meet_link` saat `waiting->called` dengan ruang terpilih (`0004`). |
| `assign_meet_link(entry_id, link)` | Staf acara (`admin`/`interviewer`) | Memvalidasi tautan rapat HTTPS Google Meet (`meet.google.com`) atau Zoom (`*.zoom.us`) melalui `private.is_valid_meeting_link` lalu upsert ke `entry_links` (dapat menimpa link default ruang). |
| `delete_event_data(event_id)` | Khusus `admin` acara | Menghapus acara beserta seluruh `rooms`, `event_members`, `queue_entries`, dan `entry_links` secara `ON DELETE CASCADE`. |
| `add_event_member_by_email(event_id, member_email, member_role)` | Khusus `admin` acara (migrasi `0002`) | Menambahkan/memperbarui peran staf berdasarkan email akun Google yang sudah pernah login ke Queue tanpa mengekspos `auth.users`. |
| `get_event_by_code(event_code)` | `anon`, `authenticated` (migrasi `0003`) | Lookup minimal satu acara berdasarkan kode QR eksak; hanya mengembalikan `id`, `name`, `status` tanpa melonggarkan RLS `public.events`. |
| `get_event_rooms_for_staff(event_id)` | Staf acara (`admin`/`interviewer`, migrasi `0004`) | Mengembalikan daftar ruang beserta `default_meet_link` khusus untuk staf acara tanpa mengekspos kolom `default_meet_link` ke peserta `waiting`. |

### 7.4 Model Keamanan: Explicit `GRANT` + RLS

Karena proyek Supabase menonaktifkan *"Grant API access to new tables automatically"* dan mengaktifkan *"Enable RLS on new tables automatically"*, migrasi melakukan `REVOKE ALL ... FROM PUBLIC, anon, authenticated` lalu memberikan hak minimal secara eksplisit:

| Objek | `anon` | `authenticated` (tetap dibatasi RLS) | `service_role` |
| --- | --- | --- | --- |
| `profiles` | Tidak ada | `SELECT` (diri sendiri / staf acara peserta) | `SELECT, INSERT, UPDATE, DELETE` |
| `events` | Tidak ada | `SELECT` (staf / peserta check-in), `UPDATE (name, status)` (khusus admin) | `SELECT, INSERT, UPDATE, DELETE` |
| `event_members` | Tidak ada | `SELECT` (staf acara), `INSERT/UPDATE/DELETE` (khusus admin) | `SELECT, INSERT, UPDATE, DELETE` |
| `rooms` | Tidak ada | `SELECT (id, event_id, name, created_at)` (staf / peserta check-in — **tanpa** `default_meet_link`), `INSERT/UPDATE/DELETE` (khusus admin) | `SELECT, INSERT, UPDATE, DELETE` |
| `queue_entries` | Tidak ada | **`SELECT` saja** (staf / peserta check-in acara; DML langsung diblokir) | `SELECT, INSERT, UPDATE, DELETE` |
| `entry_links` | Tidak ada | **`SELECT` saja** (staf acara / pemilik entri saat status `called` atau `in_progress`) | `SELECT, INSERT, UPDATE, DELETE` |
| 8 Fungsi RPC staf/peserta `public.*` | Tidak ada | `EXECUTE` (validasi peran di dalam fungsi) | `EXECUTE` |
| `public.get_event_by_code(text)` (migrasi `0003`) | `EXECUTE` (hanya `id, name, status` by exact code) | `EXECUTE` | `EXECUTE` |

### 7.5 Realtime (`supabase_realtime`) & Verifikasi

- Hanya `public.queue_entries` yang ditambahkan ke publication `supabase_realtime`. Tabel `entry_links` dan `profiles` sengaja tidak dipublikasikan agar tautan Meet dan nama lengkap tidak ikut tersiar.
- Untuk event `INSERT` dan `UPDATE`, Supabase Realtime mengevaluasi policy `SELECT` RLS `queue_entries` terhadap JWT klien sehingga hanya staf dan peserta yang sudah check-in pada acara tersebut yang menerima pembaruan.
- Catatan resmi Supabase: event `DELETE` pada Postgres Changes tidak menerapkan filter RLS per baris dan hanya mengirim primary key (`id` UUID) saat `REPLICA IDENTITY` tetap `DEFAULT`, sehingga tidak ada data pribadi yang bocor ketika admin menghapus data acara.
- Di sisi klien (`src/lib/realtime/queue-subscription.ts`), baik halaman peserta (`/e/[code]`) maupun halaman staf (`/events/[id]`) berlangganan `postgres_changes` pada `public.queue_entries` dengan filter `event_id=eq.<uuid>`, menampilkan indikator `ConnectionBadge` (`Langsung` / `Menyegarkan berkala`), otomatis beralih ke fallback polling 5 detik bila WebSocket gagal/timeout, dan membersihkan channel lewat `supabase.removeChannel()` saat halaman ditutup.
