# AI Agent Reference — Queue

Panduan dan aturan kerja wajib bagi AI agent yang berkontribusi pada proyek **Queue**.

## Aturan Kerja Wajib

1. **Jangan mengarang apa pun:**
   - Jangan mengarang file, endpoint, tabel database, library, environment variable, atau fitur yang tidak ada di repository atau tidak diminta.
   - Selalu verifikasi API dari dokumentasi resmi atau definisi tipe paket terpasang (`node_modules`) sebelum menulis kode.
2. **Keamanan secret dan kredensial:**
   - Jangan pernah mencetak, mencatat ke log, menampilkan di UI, atau menyimpan nilai secret/key asli di kode maupun repository.
   - Gunakan format API key baru Supabase: `PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`) untuk klien dan `SUPABASE_SECRET_KEY` (`sb_secret_...`) khusus server. Jangan gunakan key lama `anon` atau `service_role`.
   - `SUPABASE_SECRET_KEY` hanya boleh diakses lewat `$app/env/private` di modul server-only (`src/lib/server/*` atau `*.server.ts`) dan tidak boleh masuk ke bundle klien.
   - Pastikan `.env` selalu diabaikan oleh `.gitignore`.
3. **Kontrol Git dan Deployment:**
   - Jangan menjalankan `git commit`, `git push`, atau proses deploy tanpa instruksi eksplisit dari pemilik proyek.
4. **Verifikasi & Pelaporan Jujur:**
   - Jalankan `bun run check` dan `bun run build` setelah perubahan kode, lalu laporkan hasil sebenarnya dengan status **Lulus**, **Gagal**, atau **Belum diuji**.
   - Jangan pernah mengklaim integrasi eksternal (seperti login Google atau query Supabase live) berhasil sebelum benar-benar diuji dengan kredensial asli.
5. **Format Laporan Akhir:**
   Setiap penyelesaian tugas harus diakhiri dengan ringkasan terstruktur:
   - **Tujuan**
   - **Perubahan (file)**
   - **Verifikasi** (dengan status Lulus / Gagal / Belum diuji)
   - **Masalah Tersisa**
   - **Langkah Manual** (misalnya mengisi `.env` dan setelan dashboard pihak ketiga)

## Konvensi Teknis Proyek

- **Single Full-Stack App:** SvelteKit 3 + Svelte 5 (runes) + TypeScript, package manager Bun, deploy Vercel via `@sveltejs/adapter-vercel`.
- **API Routes:** Semua endpoint API ditempatkan di `src/routes/api/**/+server.ts`.
- **Environment Variables:** Dideklarasikan di `src/env.ts` (`defineEnvVars`), diakses melalui `$app/env/public` dan `$app/env/private`. Aplikasi tidak boleh crash jika `.env` belum diisi.
- **Supabase SSR Auth:** Klien server dibuat per-request di `src/hooks.server.ts` menggunakan `@supabase/ssr` berbasis cookie (`getAll`/`setAll`), dan validasi sesi server wajib memakai `auth.getUser()` (bukan hanya `getSession()`). Jangan gunakan `user_metadata` untuk keputusan otorisasi.
- **PWA Service Worker:** Hanya meng-cache app shell (`immutable`) dan aset statis (`assets`). Permintaan ke Supabase, `/api/*`, dan `/auth/*` harus selalu **network-only** (tidak pernah di-cache).
- **Privasi Data (untuk tahap fitur antrian):** Jangan pernah menampilkan email peserta pada tampilan antrian publik; tautan Google Meet hanya boleh terlihat oleh peserta yang dipersilakan masuk; simpan data pribadi seperlunya.
