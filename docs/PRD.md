# Product Requirements Document (PRD) — Queue

## 1. Ringkasan Produk

**Queue** adalah aplikasi web (PWA) antrian interview real-time untuk proses *open recruitment volunteer*. Peserta memindai QR acara, masuk dengan akun Google, mendapatkan nomor urut berdasarkan waktu server, dan memantau posisi serta status antrian secara real-time, sementara panitia/pewawancara memanggil giliran secara tertib.

## 2. Masalah

Pada pelaksanaan interview *open recruitment volunteer*, urutan kedatangan peserta sering tidak tercatat dengan jelas. Akibatnya, peserta yang datang lebih awal dapat dipanggil belakangan, menimbulkan ketidakpastian waktu tunggu dan ketidakteraturan di ruang tunggu maupun sesi daring.

## 3. Solusi

1. Panitia membuat acara interview beserta QR code acara dan ruang (*room*) interview.
2. Peserta memindai QR acara, lalu login menggunakan akun Google.
3. Sistem memberikan nomor urut antrian secara otomatis berdasarkan **waktu server** (bukan waktu perangkat klien).
4. Peserta melihat status real-time dirinya dan daftar antrian peserta lain (hanya menampilkan **nomor urut**, **nama depan/inisial**, dan **status**; **email tidak ditampilkan** ke publik/peserta lain).
5. Pewawancara memanggil peserta berikutnya, menandai sesi selesai, atau melewati peserta yang belum hadir.
6. Admin/panitia menempelkan tautan Google Meet per peserta/sesi; tautan tersebut **hanya terlihat oleh peserta yang sedang dipersilakan masuk**.

## 4. Status Antrian

| Status | Makna |
| --- | --- |
| `Menunggu` | Peserta telah check-in dan menunggu giliran dipanggil. |
| `Dipanggil` | Giliran peserta telah dipanggil oleh pewawancara dan dipersilakan masuk. |
| `Sedang` | Interview peserta sedang berlangsung. |
| `Selesai` | Interview peserta telah selesai. |
| `Dilewati` | Peserta dilewati karena belum hadir/merespons saat dipanggil. |

## 5. Peran Pengguna

### Admin
- Membuat dan mengelola acara interview.
- Menghasilkan QR acara untuk check-in peserta.
- Mengelola ruang (*room*) interview.
- Menempelkan tautan Google Meet per peserta.

### Pewawancara
- Memanggil peserta berikutnya (`Panggil berikutnya`).
- Menandai sesi interview selesai (`Selesai`).
- Melewati peserta yang tidak hadir/belum siap (`Lewati`).

### Peserta
- Memindai QR acara dan masuk menggunakan akun Google.
- Mendapatkan nomor urut berdasarkan waktu server (maksimal satu check-in per akun per acara).
- Melihat posisi, status antrian real-time dirinya, dan daftar ringkas peserta lain.
- Melihat tautan Google Meet hanya ketika statusnya dipersilakan masuk.

## 6. Aturan Bisnis & Privasi Data

- **Satu akun, satu check-in per acara:** Satu akun pengguna tidak boleh mengambil lebih dari satu nomor urut pada acara yang sama.
- **Urutan berbasis waktu server:** Penentuan nomor urut mengandalkan timestamp server/database agar adil dan tidak dapat dimanipulasi dari jam perangkat peserta.
- **Privasi tampilan antrian:** Daftar antrian publik hanya menampilkan nomor urut, nama depan atau inisial, dan status — **email tidak boleh ditampilkan**.
- **Visibilitas tautan Google Meet:** Tautan Meet bersifat sensitif dan hanya boleh diakses/ditampilkan kepada peserta terkait yang sedang dipersilakan masuk (serta panitia/admin berwenang).
- **Minimisasi data pribadi:** Simpan data pribadi seperlunya saja untuk keperluan operasional antrian.

## 7. Cakupan Tahap Pengembangan

### Tahap 1 — Fondasi (Saat Ini)
- Struktur proyek satu repositori SvelteKit + Svelte 5 + TypeScript + Bun + `@sveltejs/adapter-vercel`.
- Autentikasi Google via Supabase SSR berbasis cookie (`/login`, `/auth/callback`, tombol keluar, `/dashboard` terproteksi dengan validasi `getUser()`).
- Fondasi PWA (manifest, ikon 192 & 512 termasuk maskable, service worker cache shell/statis dengan Supabase & `/api` network-only, tombol **Pasang Aplikasi**).
- Endpoint `/api/health`.
- Penanganan ramah tanpa crash ketika variabel `.env` belum diisi.

### Tahap Berikutnya (Belum Dibangun)
- Skema database Postgres + RLS untuk acara, peran, ruang interview, dan tiket antrian.
- Pembuatan acara, QR code check-in, dan manajemen room oleh admin.
- Alur check-in peserta, nomor urut berbasis waktu server, dan pembaruan status real-time (Supabase Realtime).
- Kontrol pemanggilan pewawancara (`Panggil berikutnya`, `Selesai`, `Lewati`) dan penyampaian tautan Google Meet secara aman.
