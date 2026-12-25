# Product Requirements Document (PRD) — Queue

## 1. Ringkasan Produk

**Queue** adalah aplikasi web (PWA) antrian interview real-time untuk proses *open recruitment volunteer*. Peserta memindai QR acara (`/e/<code>`), masuk dengan akun Google, mendapatkan nomor urut berdasarkan waktu server, dan memantau posisi serta status antrian secara real-time, sementara panitia/pewawancara memanggil giliran secara tertib.

## 2. Masalah

Pada pelaksanaan interview *open recruitment volunteer*, urutan kedatangan peserta sering tidak tercatat dengan jelas. Akibatnya, peserta yang datang lebih awal dapat dipanggil belakangan, menimbulkan ketidakpastian waktu tunggu dan ketidakteraturan di ruang tunggu maupun sesi daring.

## 3. Solusi

1. Panitia (admin) membuat acara interview beserta kode pendek QR (`/e/<code>`) dan ruang (*room*) interview.
2. Peserta memindai QR acara, lalu login menggunakan akun Google.
3. Sistem memberikan nomor urut antrian secara otomatis dan atomik berdasarkan **waktu server** (bukan waktu perangkat klien).
4. Peserta yang sudah check-in melihat status real-time dirinya dan daftar antrian peserta lain (hanya menampilkan **nomor urut**, **nama depan/inisial**, **status**, dan **room**; **email dan nama lengkap tidak ditampilkan** ke peserta lain).
5. Pewawancara memanggil peserta berikutnya (`Panggil berikutnya`), memulai/menyelesaikan sesi (`Sedang` -> `Selesai`), melewati peserta yang belum hadir (`Lewati`), atau mengembalikan peserta yang dilewati ke antrian `Menunggu` tanpa kehilangan nomor urut aslinya.
6. Staf acara menempelkan tautan rapat online (`https://meet.google.com/...` atau `https://*.zoom.us/...`) per peserta atau sebagai link default ruang; tautan disimpan terpisah/terisolasi dan **hanya terlihat oleh peserta terkait saat dipersilakan masuk** (serta staf acara).
7. Admin dapat menghapus seluruh data acara setelah acara selesai agar data operasional tidak disimpan lebih lama dari perlu.

## 4. Status Antrian & Transisi yang Sah

| Status UI | Nilai Database | Makna |
| --- | --- | --- |
| `Menunggu` | `waiting` | Peserta telah check-in dan menunggu giliran dipanggil. |
| `Dipanggil` | `called` | Giliran peserta telah dipanggil oleh pewawancara dan dipersilakan masuk. |
| `Sedang` | `in_progress` | Interview peserta sedang berlangsung. |
| `Selesai` | `done` | Interview peserta telah selesai. |
| `Dilewati` | `skipped` | Peserta dilewati karena belum hadir/merespons saat dipanggil. |
| `Dibatalkan` | `cancelled` | Peserta membatalkan antriannya sendiri saat masih `waiting` atau `called`. |

**Transisi status yang diizinkan (divalidasi di database):**
- Staf (`set_entry_status` / `call_next`):
  - `waiting` -> `called`
  - `called` -> `in_progress`
  - `in_progress` -> `done`
  - `waiting` -> `skipped`
  - `called` -> `skipped`
  - `skipped` -> `waiting` *(nomor urut asli dipertahankan, tidak dipindah ke belakang)*
- Peserta (`cancel_my_entry` / `check_in`):
  - `waiting` / `called` -> `cancelled` *(hanya oleh pemilik entri sendiri; dikecualikan dari rata-rata waktu tunggu dan diabaikan oleh `call_next`)*
  - `cancelled` -> `waiting` lewat `check_in` saat acara `open` *(mendapat nomor urut BARU di belakang `max + 1` dan `checked_in_at` baru)*

Transisi di luar daftar di atas ditolak oleh database.

## 5. Peran Pengguna

### Admin
- Membuat acara interview (pembuat otomatis menjadi admin) dan membuka/menutup status acara (`open` / `closed`).
- Menghasilkan QR acara berbasis kode pendek (`/e/<code>`).
- Mengelola anggota staf acara (`admin` / `interviewer`) dan ruang (*room*) interview.
- Menempelkan tautan Google Meet per peserta.
- Melihat profil (`full_name`) peserta pada acara yang dikelolanya.
- Menghapus seluruh data acara (`delete_event_data`) bila acara telah selesai.

### Pewawancara (`interviewer`)
- Memanggil peserta berikutnya (`call_next` -> `called` pada room tertentu).
- Mengubah status entri (`in_progress`, `done`, `skipped`, atau `skipped` -> `waiting`).
- Menempelkan tautan Google Meet per peserta di acaranya.
- Melihat profil (`full_name`) peserta pada acara tempat ia bertugas.

### Peserta
- Memindai QR acara (`/e/<code>`) dan masuk menggunakan akun Google.
- Melakukan check-in saat acara berstatus `open` dan mendapatkan nomor urut berdasarkan waktu server (maksimal satu check-in per akun per acara; check-in ulang mengembalikan entri yang sudah ada, kecuali bila status sebelumnya `cancelled` maka mendapat nomor baru di belakang).
- Melihat posisi, status antrian real-time dirinya, dan daftar ringkas seluruh peserta acara tersebut (hanya nomor urut, `display_name`, status, dan room).
- Melihat tautan rapat online miliknya hanya ketika statusnya `called` atau `in_progress`.
- Membersihkan riwayat antrian yang sudah selesai (`done`), dibatalkan (`cancelled`), atau dilewati pada acara tertutup (`skipped` + `closed`) dari daftar "Antrian Saya" secara permanen lintas perangkat (via `hidden_by_participant_at`, tanpa menghapus baris database), serta penyembunyian otomatis setelah 24 jam.

## 6. Aturan Bisnis & Privasi Data

- **Satu akun, satu check-in per acara:** Dijaga dengan constraint unik `(event_id, user_id)` dan pengecekan atomik di fungsi `check_in`.
- **Urutan berbasis waktu server & tahan konkurensi:** Penomoran memakai penguncian transaksi per acara (`pg_advisory_xact_lock`) dan timestamp `now()` server agar tidak ada nomor ganda saat banyak peserta check-in bersamaan.
- **Privasi tampilan antrian:** Tabel `queue_entries` tidak menyimpan kolom `email` maupun `full_name` — hanya `display_name` (nama depan/inisial). `anon` tidak memiliki akses apa pun ke data antrian.
- **Isolasi tautan rapat online (Meet & Zoom):** Tautan rapat per peserta dipisahkan ke tabel `entry_links` (divalidasi HTTPS `meet.google.com` atau `*.zoom.us`, tidak masuk publikasi Realtime, RLS hanya mengizinkan baca bagi staf dan pemilik entri saat `called`/`in_progress`). Link default ruang di `rooms.default_meet_link` diproteksi dengan *column-level GRANT* sehingga peserta `waiting` tidak dapat membacanya; hanya staf yang membacanya melalui `get_event_rooms_for_staff()`.
- **Minimisasi & retensi data pribadi:** Simpan data pribadi seperlunya (`profiles` tidak menduplikasi email), dan sediakan `delete_event_data(event_id)` khusus admin untuk menghapus data acara secara tuntas.

## 7. Cakupan Tahap Pengembangan

### Tahap 1 — Fondasi (Selesai)
- Struktur proyek satu repositori SvelteKit 3 + Svelte 5 + TypeScript + Bun + `@sveltejs/adapter-vercel`.
- Autentikasi Google via Supabase SSR berbasis cookie (`/login`, `/auth/callback`, tombol keluar, `/dashboard` terproteksi dengan validasi `getUser()`).
- Fondasi PWA (manifest, ikon 192 & 512 termasuk maskable, service worker cache shell/statis dengan Supabase & `/api` network-only, tombol **Pasang Aplikasi**).
- Endpoint `/api/health` dan penanganan ramah ketika `.env` belum diisi.

### Tahap 2 — Skema Database, RPC, RLS & Realtime (Selesai)
- File migrasi SQL idempoten `supabase/migrations/0001_init.sql` (6 tabel, indeks, trigger `auth.users` -> `profiles`, 6 fungsi RPC `SECURITY DEFINER`, RLS + `GRANT` eksplisit untuk konfigurasi Data API opt-in, dan publikasi `supabase_realtime` untuk `queue_entries`).
- Skrip verifikasi manual `supabase/verify.sql`.
- Tipe TypeScript database `src/lib/types/database.ts` yang terhubung ke klien Supabase aplikasi.

### Tahap 3 — Kerangka UI & Halaman Admin (Selesai)
- Sistem desain hangat solid bento (`src/lib/styles/tokens.css`, `docs/DESIGN.md`, Plus Jakarta Sans self-hosted, `@lucide/svelte`).
- App shell sadar peran, `/dashboard` ("Acara Saya", "Antrian Saya", modal "Acara Baru"), dan `/events/[id]` (Ringkasan + QR, Ruang, Staf dengan migrasi `0002_event_staff_management.sql`, Pengaturan + hapus data acara).

### Tahap 4 — Halaman Peserta Real-Time & Panel Staf Minimal (Selesai)
- Migrasi terpisah `supabase/migrations/0003_public_event_lookup.sql` (`get_event_by_code` `SECURITY DEFINER` yang hanya mengembalikan `id`, `name`, `status` tanpa melonggarkan RLS `events`).
- Halaman peserta `/e/[code]` dengan semua kondisi (tidak ditemukan, ditutup, belum login dengan redirect `?next=` aman, belum check-in, dan tampilan antrian real-time lengkap dengan nomor urut besar, "N orang di depan Anda", daftar peserta anonim-email, banner "Giliranmu" + getar + bunyi setelah interaksi, tombol "Masuk Room" dari `entry_links`, indikator koneksi, dan fallback polling 5 detik).
- Tautan kartu "Antrian Saya" di `/dashboard` ke `/e/<code>`.
- Variabel lingkungan `PUBLIC_SITE_URL` untuk QR dan tautan check-in (fallback ke origin saat ini).

### Tahap 5 — Panel Staf Lengkap, Link Meet/Zoom, Statistik Dampak, & Perbaikan Uji (Saat Ini)
- Perbaikan hasil uji `/e/[code]`: tampilan kartu "Ruang" sesuai status (tersembunyi saat `done`), perbaikan loop re-subscribe Realtime (`checkedInEntryId`), dan pembungkusan teks nama panjang + tooltip.
- Migrasi terpisah `supabase/migrations/0004_meeting_links_and_room_defaults.sql`: validasi link rapat HTTPS Google Meet (`meet.google.com`) & Zoom (`*.zoom.us`), kolom opsional `rooms.default_meet_link` dengan *column-level GRANT* agar tidak terbaca peserta `waiting`, RPC `get_event_rooms_for_staff`, serta salin otomatis link default saat `call_next` / `set_entry_status(..., 'called', room_id)` (tetap menghormati link yang ditimpa staf).
- Panel staf lengkap di tab **Antrian** (`/events/[id]`): aksi sah per status + dialog konfirmasi untuk `Selesai` dan `Lewati`, ingat ruang terakhir per acara (`localStorage`), filter pill status, lama menunggu & durasi interview langsung, serta tempel/ubah/salin link rapat per entri.
- Kartu **Statistik Dampak** real-time di tab **Ringkasan** (rata-rata waktu tunggu, rata-rata durasi interview, selesai, dilewati) dengan modul murni + unit test.
