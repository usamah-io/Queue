# Queue

Aplikasi web (PWA) **Queue** — aplikasi antrian interview real-time berbasis SvelteKit, Supabase SSR/Realtime, dan PWA.

> **Status saat ini:** Fondasi auth Google, skema database SQL (migrasi `0001`–`0004`), halaman admin (`/dashboard`, `/events/[id]`), halaman peserta real-time (`/e/[code]`), panel staf lengkap (aksi sah per status, dialog konfirmasi, link Google Meet/Zoom per entri & default ruang, timer tunggu/interview), statistik dampak, favicon & ikon PWA Queue, toast notifikasi, kontrol suara Web Audio, menu profil mobile bottom sheet, dan filter riwayat "Antrian Saya" telah dibangun.

## Stack

- **Framework:** SvelteKit 3 + Svelte 5 (runes) + TypeScript
- **Runtime / Package Manager:** Bun (`bun.lock`)
- **Adapter Deploy:** `@sveltejs/adapter-vercel`
- **Backend / Auth / Realtime:** Supabase (`@supabase/supabase-js` + `@supabase/ssr`, sesi berbasis cookie, validasi `getUser()`, Realtime Postgres Changes dengan fallback polling 5 detik)
- **API Keys Supabase:** format baru `sb_publishable_` dan `sb_secret_` (bukan key lama `anon` / `service_role`)
- **PWA:** Web App Manifest (`#0f766e`), favicon SVG + PNG `32`/`48`/`180` (`apple-touch-icon`), ikon PWA `192`/`512` (termasuk `maskable`), Service Worker (app shell & aset statis saja; Supabase dan `/api` selalu network-only), tombol **Pasang Aplikasi** (`beforeinstallprompt`)

## Prasyarat

- [Bun](https://bun.sh/) (teruji di Bun 1.4.4)
- Akun & proyek [Supabase](https://supabase.com/)
- OAuth Client ID & Secret dari [Google Cloud Console](https://console.cloud.google.com/) (untuk provider Google di Supabase Auth)

## Daftar Variabel Lingkungan (`.env` / Vercel)

Salin `.env.example` menjadi `.env` untuk pengembangan lokal (jangan pernah commit `.env` ke repository).

| Variabel | Scope | Wajib | Keterangan & Format |
| --- | --- | --- | --- |
| `PUBLIC_SUPABASE_URL` | Publik (server & klien) | Ya | URL proyek Supabase (`https://<project-ref>.supabase.co`) |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publik (server & klien) | Ya | Publishable key baru Supabase (diawali `sb_publishable_...`) |
| `PUBLIC_SITE_URL` | Publik (server & klien) | Disarankan saat deploy | URL produksi aplikasi (contoh: `https://queue-anda.vercel.app`) agar QR dan tautan check-in `/e/<code>` memuat domain Vercel, bukan `localhost`. Bila kosong, otomatis fallback ke origin browser saat ini. |
| `SUPABASE_SECRET_KEY` | **Khusus server** | Opsional (siap server-only) | Secret key baru Supabase (diawali `sb_secret_...`). Tidak pernah masuk bundle klien. |

Jika `.env` belum diisi, aplikasi tetap bisa dibuka tanpa crash dan akan menampilkan pesan konfigurasi yang jelas di halaman.

## Menjalankan Secara Lokal

1. Pasang dependensi:

   ```bash
   bun install
   ```

2. Salin `.env.example` menjadi `.env` lalu isi variabel di atas (`PUBLIC_SITE_URL` boleh dikosongkan saat lokal).

3. Jalankan migrasi SQL di **Supabase SQL Editor** secara berurutan:
   - `supabase/migrations/0001_init.sql`
   - `supabase/migrations/0002_event_staff_management.sql`
   - `supabase/migrations/0003_public_event_lookup.sql`
   - `supabase/migrations/0004_meeting_links_and_room_defaults.sql`

4. Jalankan server pengembangan:

   ```bash
   bun run dev
   ```

5. Jalankan unit test, pemeriksaan tipe, & build produksi:

   ```bash
   bun test
   bun run check
   bun run build
   ```

   > **Catatan pengguna Windows:** `@sveltejs/adapter-vercel` membuat *symbolic link* pada folder `.vercel/output/functions/` saat `bun run build`. Di Windows, aktifkan **Developer Mode** (*Settings -> Privacy & security -> For developers -> Developer Mode*) atau jalankan terminal sebagai Administrator agar pembuatan symlink tidak gagal dengan `EPERM`. Di lingkungan build Linux Vercel, proses ini berjalan normal tanpa pengaturan tambahan.

## Daftar URL yang Harus Didaftarkan (Supabase & Google)

Ganti `<project-ref>` dengan Project Ref Supabase Anda dan `<domain>` dengan domain produksi final Vercel Anda (mis. `queue-oprec.vercel.app`).

### 1. Google Cloud Console (`APIs & Services -> Credentials -> OAuth 2.0 Client ID`)
- **Authorized JavaScript origins:**
  - `http://localhost:5173` *(saat pengembangan lokal)*
  - `https://<domain>`
- **Authorized redirect URIs:**
  - `https://<project-ref>.supabase.co/auth/v1/callback`

### 2. Supabase Dashboard (`Authentication -> Sign In / Providers -> Google`)
- Aktifkan provider **Google**, masukkan **Client ID** dan **Client Secret** dari Google Cloud Console, lalu simpan.

### 3. Supabase Dashboard (`Authentication -> URL Configuration`)
- **Site URL:**
  - Lokal: `http://localhost:5173`
  - Produksi: `https://<domain>` *(domain produksi final, bukan alamat `*-projects.vercel.app`)*
- **Redirect URLs:**
  - `https://<domain>/**`
  - `http://localhost:5173/**`

### 4. Supabase Dashboard (`Database -> Publications -> supabase_realtime`)
- Pastikan hanya tabel `public.queue_entries` yang aktif pada publication `supabase_realtime` (`entry_links` dan `profiles` sengaja tidak dipublikasikan).

## Langkah Deploy ke Vercel

Proyek ini sudah dikonfigurasi menggunakan `@sveltejs/adapter-vercel` di `vite.config.ts` tanpa cache statis pada route dinamis maupun `/api`.

1. Push repository ke GitHub/GitLab/Bitbucket (hanya setelah Anda siap).
2. Di [Vercel](https://vercel.com/), klik **Add New -> Project** lalu impor repository **Queue**.
3. Pastikan pengaturan build:
   - **Framework Preset:** SvelteKit
   - **Install Command:** `bun install`
   - **Build Command:** `bun run build`
4. Di **Project Settings -> Environment Variables**, tambahkan keempat variabel berikut untuk environment **Production** (dan **Preview** bila diperlukan):
   - `PUBLIC_SUPABASE_URL`
   - `PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `PUBLIC_SITE_URL` = `https://<domain>` *(tanpa garis miring `/` di akhir)*
   - `SUPABASE_SECRET_KEY`
5. Klik **Deploy** dan tunggu hingga domain produksi final aktif.
6. Lakukan pengaturan Auth pasca-deploy pada bagian di bawah.
7. Verifikasi pasca-deploy:
   - Buka `https://<domain>/api/health` → harus mengembalikan `{"ok":true}` dengan header `Cache-Control: no-store`.
   - Buka `/events/<id>` → tab **Ringkasan** → pastikan tautan dan QR check-in sudah memuat `https://<domain>/e/<KODE>`, bukan `localhost`.
   - Pastikan Service Worker (`src/service-worker/index.ts`) hanya meng-cache app shell immutable dan aset statis (`favicon.svg`, ikon PNG, `manifest.webmanifest`, `offline.html`), sementara seluruh request ke Supabase (`/auth/v1`, `/rest/v1`, `/realtime/v1`, `/storage/v1`, domain `*.supabase.co`/`PUBLIC_SUPABASE_URL`), `/api/*`, `/auth/*`, `/__data.json`, dan navigasi HTML selalu **network-only**.

## Pengaturan Auth setelah deploy

Setelah domain produksi final aktif di Vercel (misalnya `https://queue-anda.vercel.app` atau custom domain), selaraskan tiga pengaturan berikut agar login Google tidak nyasar ke halaman beranda atau gagal menukar kode sesi:

1. **Site URL di Supabase (`Authentication -> URL Configuration`):**
   - Isi dengan **domain produksi final** Anda (contoh: `https://queue-anda.vercel.app`).
   - **Jangan** mengisi alamat deployment preview/tim Vercel yang berakhiran `-projects.vercel.app`, karena URL tersebut berubah/terkunci akses preview dan menyebabkan pengalihan OAuth tidak cocok.
2. **Redirect URLs di Supabase (`Authentication -> URL Configuration`):**
   - Tambahkan kedua pola wildcard berikut:
     - `https://<domain>/**` *(ganti `<domain>` dengan domain produksi final)*
     - `http://localhost:5173/**` *(untuk pengembangan lokal)*
3. **`PUBLIC_SITE_URL` di Vercel (`Project Settings -> Environment Variables`):**
   - Isi dengan domain produksi final **tanpa garis miring (`/`) di akhir**, contoh: `https://queue-anda.vercel.app` (bukan `https://queue-anda.vercel.app/`).
   - Setelah mengubah environment variable, jalankan **Redeploy** agar nilai terbaru masuk ke build produksi.
4. **Authorized JavaScript origins di Google Cloud Console:**
   - Pastikan `https://<domain>` (tanpa garis miring) dan `http://localhost:5173` terdaftar pada OAuth Client ID Anda, sedangkan **Authorized redirect URIs** tetap mengarah ke `https://<project-ref>.supabase.co/auth/v1/callback`.

> **Pengaman bawaan aplikasi:** bila karena satu dan lain hal pengalihan OAuth masih mendarat di `/?code=...`, halaman beranda otomatis meneruskannya ke `/auth/callback` dengan parameter yang sama. Jika penukaran kode tetap gagal, pengguna diarahkan ke `/login` dengan pesan ramah dan tombol **Coba masuk lagi** (tidak pernah layar kosong).

## Dokumentasi Terkait

- [PRD (`docs/PRD.md`)](./docs/PRD.md)
- [Arsitektur (`docs/ARCHITECTURE.md`)](./docs/ARCHITECTURE.md)
- [Sistem Desain (`docs/DESIGN.md`)](./docs/DESIGN.md)
- [Flowchart Sistem (`docs/FLOWCHART.md`)](./docs/FLOWCHART.md)
- [Referensi AI Agent (`AI_AGENT_REFERENCE.md`)](./AI_AGENT_REFERENCE.md)
