# Flowchart Sistem — Queue

Dokumen ini memetakan cara kerja aktual aplikasi **Queue** (aplikasi antrian interview real-time) berdasarkan kode di `src/`, migrasi SQL di `supabase/migrations/`, dan dokumentasi di `docs/` per tahap saat ini (Fondasi + Database SQL + UI Kerangka & Halaman Admin).

## Legenda Status pada Semua Diagram

Setiap kotak pada diagram memakai gaya dan warna konsisten untuk membedakan status aktual di proyek:

| Gaya Kotak | Warna | Arti Status |
| --- | --- | --- |
| Garis utuh (solid) | Hijau lembut (`#D6F0E0`) | **Terverifikasi** — sudah dibangun dan terverifikasi (misalnya login Google lokal, guard route, `/api/health`, PWA manifest/service worker, `bun run check`). |
| Garis utuh (solid) | Kuning hangat (`#FBF0BE`) | **Sudah dibangun, belum diuji live** — kode UI atau SQL sudah ditulis, tetapi belum dijalankan/diuji langsung terhadap database Supabase live atau environment produksi Vercel. |
| **Garis putus-putus** | Krem dengan tepi merah tua (`#74193B`) | **Belum tersedia** — belum dibangun pada tahap ini (selalu diberi label **"Belum tersedia"**). |
| Garis utuh (solid) | Biru langit (`#D6E8FA`) | **Layanan Eksternal** — Google OAuth, GitHub, atau infrastruktur pihak ketiga. |

---

## 1. Arsitektur Sistem

Aplikasi **Queue** memakai satu proyek SvelteKit 3 + Svelte 5 (frontend dan endpoint server menyatu) yang berkomunikasi ke layanan Supabase. Batas antara perangkat pengguna (klien/PWA), sisi server SvelteKit, dan database dijaga agar rahasia server (`SUPABASE_SECRET_KEY`) tidak pernah masuk ke browser dan permintaan data tidak pernah di-cache oleh service worker.

```mermaid
flowchart LR
    subgraph CLIENT["Sisi Klien (Browser / PWA)"]
        direction TB
        C1["1. UI Svelte 5 + Plus Jakarta Sans\n(/, /login, /dashboard, /events/[id])"]:::built
        C2["2. Service Worker PWA\nCache shell & aset statis saja;\n/api, /auth & Supabase network-only"]:::verified
        C3["3. UI Peserta /e/code &\nPanel Pewawancara\n(Belum tersedia)"]:::pending
    end

    subgraph SERVER["Sisi Server (SvelteKit di Vercel)"]
        direction TB
        S1["4. hooks.server.ts\nBuat klien cookie @supabase/ssr\n& validasi sesi safeGetSession()"]:::verified
        S2["5. Server Load & Endpoints\n/auth/callback, /dashboard,\n/events/[id], /api/health"]:::verified
        S3["6. Modul Server-Only\nsrc/lib/server/supabase-admin.ts\n($app/env/private: SUPABASE_SECRET_KEY)"]:::verified
    end

    subgraph SUPABASE["Layanan Supabase"]
        direction TB
        DB1["7. Supabase Auth\nOAuth PKCE & verifikasi JWT getUser()"]:::verified
        DB2["8. Postgres + RLS + 7 RPC\n(0001_init.sql & 0002_event_staff_management.sql)"]:::built
        DB3["9. Supabase Realtime\nPublication hanya public.queue_entries"]:::built
    end

    EXT["10. Google OAuth\nPemilihan akun Google"]:::external

    C1 -->|"Permintaan halaman\n(cookie sb-*)"| S1
    C1 -->|"RPC & query langsung\n(sb_publishable_ + JWT)"| DB2
    C2 -.->|"Cache-first aset statis;\nbypass /api & Supabase"| C1
    C3 -.->|"Check-in & panggil\n(Belum tersedia)"| DB2
    C3 -.->|"Langganan status\n(Belum tersedia)"| DB3

    S1 --> S2
    S2 -->|"Validasi sesi getUser()\n& tukar code PKCE"| DB1
    S2 -->|"Query SSR sesuai RLS"| DB2
    S3 -.->|"Disiapkan untuk tugas admin\n(belum dipakai route)"| DB2

    DB1 <-->|"OAuth 2.0"| EXT

    classDef verified fill:#D6F0E0,stroke:#114B2C,stroke-width:2px,color:#114B2C
    classDef built fill:#FBF0BE,stroke:#5A3E04,stroke-width:2px,color:#5A3E04
    classDef pending fill:#F7F4EE,stroke:#74193B,stroke-width:2px,stroke-dasharray: 6 4,color:#74193B
    classDef external fill:#D6E8FA,stroke:#10325A,stroke-width:2px,color:#10325A
```

---

## 2. Alur Login Google dan Validasi Sesi

Login memakai alur OAuth PKCE berbasis cookie melalui `@supabase/ssr`. Setiap halaman terlindungi tidak mempercayai cookie mentah secara langsung, melainkan memvalidasi token ke server Supabase Auth melalui `auth.getUser()` di sisi server.

```mermaid
flowchart TD
    L1["1. Pengguna membuka /login\natau diarahkan dari halaman terproteksi"]:::verified

    subgraph SRV_CHECK["Sisi Server (/login +page.server.ts)"]
        L2["2. Cek env Supabase & status provider Google\nlewat GET /auth/v1/settings"]:::verified
    end

    L3["3. Pengguna klik tombol 'Masuk dengan Google'\nsupabase.auth.signInWithOAuth (PKCE)"]:::verified
    L4["4. Google OAuth Consent\nPilih akun & kirim kode ke Supabase Auth"]:::external
    L5["5. Supabase Auth (/auth/v1/callback)\nTeruskan ke /auth/callback?code=..."]:::verified

    subgraph SRV_CB["Sisi Server (/auth/callback +server.ts)"]
        L6["6. Tukar code menjadi sesi cookie sb-*\nexchangeCodeForSession(code)\n& sanitasi target redirect (next)"]:::verified
    end

    L7["7. Trigger DB on_auth_user_created\nBuat baris public.profiles tanpa email\n(display_name = NamaDepan Inisial)"]:::built

    subgraph SRV_GUARD["Sisi Server (hooks.server.ts & +page.server.ts)"]
        L8["8. Setiap akses /dashboard atau /events/[id]\nJalankan safeGetSession() -> auth.getUser()"]:::verified
        L9{"9. Token sah di\nSupabase Auth?"}:::verified
    end

    L10["10a. Tampilkan halaman terproteksi\n& sinkronisasi onAuthStateChange"]:::verified
    L11["10b. Redirect 303 ke /login?next=..."]:::verified
    L12["11. Tombol Keluar (POST /dashboard?/signout)\nauth.signOut() -> hapus cookie -> /login"]:::verified

    L1 --> L2 --> L3 --> L4 --> L5 --> L6
    L5 -.->|"Jika pengguna baru pertama kali masuk"| L7
    L6 --> L8 --> L9
    L9 -->|"Ya"| L10
    L9 -->|"Tidak"| L11
    L10 --> L12

    classDef verified fill:#D6F0E0,stroke:#114B2C,stroke-width:2px,color:#114B2C
    classDef built fill:#FBF0BE,stroke:#5A3E04,stroke-width:2px,color:#5A3E04
    classDef external fill:#D6E8FA,stroke:#10325A,stroke-width:2px,color:#10325A
```

---

## 3. Alur Admin (Dashboard & Pengelolaan Acara)

Admin membuat acara langsung dari `/dashboard`, lalu mengelola kode QR, ruang interview, anggota staf, dan penghapusan data dari `/events/[id]` menggunakan 4 tab pill. Seluruh penulisan dicek oleh fungsi `SECURITY DEFINER` atau policy RLS khusus admin.

```mermaid
flowchart TD
    A1["1. Masuk ke /dashboard\nTampil 'Acara Saya', 'Antrian Saya', & kartu 'Acara Baru'"]:::built
    A2["2. Klik kartu 'Acara Baru' -> isi nama acara\nPanggil RPC create_event(name)"]:::built

    subgraph DB_CREATE["Sisi Database (Postgres RPC)"]
        A3["3. Buat baris di public.events (kode 6 karakter, status open)\n& otomatis daftar pembuat di event_members sebagai admin"]:::built
    end

    subgraph SRV_EVENT["Sisi Server (/events/[id] +page.server.ts)"]
        A4["4. Validasi sesi getUser() & cek event_members\nNon-staf ditolak dengan HTTP 403"]:::verified
    end

    A5["5. Ruang Kelola Acara (/events/[id])\nNavigasi 4 Tab Pill"]:::built

    T1["6a. Tab Ringkasan\nQR klien (qrcode) untuk /e/code,\nunduh PNG 1024px, layar penuh,\ntoggle events.status (open/closed)"]:::built
    T2["6b. Tab Ruang (Admin)\nTambah, ubah, hapus public.rooms\n(RLS is_event_admin)"]:::built
    T3["6c. Tab Staf (Admin)\nTambah via email (RPC add_event_member_by_email - migrasi 0002),\nubah peran & hapus (trigger cegah hapus admin terakhir)"]:::built
    T4["6d. Tab Pengaturan (Admin)\nUbah events.name atau hapus permanen\nRPC delete_event_data(event_id) + ketik kode konfirmasi"]:::built

    A1 --> A2 --> A3 --> A4 --> A5
    A5 --> T1
    A5 --> T2
    A5 --> T3
    A5 --> T4

    classDef verified fill:#D6F0E0,stroke:#114B2C,stroke-width:2px,color:#114B2C
    classDef built fill:#FBF0BE,stroke:#5A3E04,stroke-width:2px,color:#5A3E04
```

---

## 4. Alur Peserta (Scan QR sampai Masuk Google Meet)

Lapisan database untuk peserta (`check_in`, penomoran atomik, Realtime `queue_entries`, dan isolasi `entry_links`) sudah ditulis di migrasi `0001_init.sql`, namun halaman antarmuka peserta (`/e/<code>`) masih belum dibangun sehingga digambar dengan garis putus-putus.

```mermaid
flowchart TD
    P1["1. Peserta pindai QR acara (/e/code)\nHalaman check-in /e/code (Belum tersedia)"]:::pending
    P2["2. Login akun Google (/login -> /auth/callback)\nSesi cookie tervalidasi getUser()"]:::verified
    P3["3. Klik Check-in di UI peserta\n(Belum tersedia)"]:::pending

    subgraph DB_CHECKIN["Sisi Database (RPC check_in di 0001_init.sql)"]
        P4["4. Kunci transaksi per acara (pg_advisory_xact_lock)\nCek events.status = 'open'\nCegah check-in ganda (kembalikan entri lama jika sudah ada)"]:::built
        P5["5. Tetapkan nomor urut berikutnya (MAX + 1)\n& checked_in_at = now() server ke public.queue_entries\n(hanya display_name, tanpa email/nama lengkap)"]:::built
    end

    P6["6. Papan status antrian real-time di UI peserta\nLangganan Realtime public.queue_entries\n(Belum tersedia; saat ini hanya ringkasan statis di /dashboard)"]:::pending

    subgraph DB_MEET["Sisi Database (Isolasi RLS entry_links)"]
        P7["7. Saat status berubah ke called / in_progress\nPolicy private.can_read_entry_link(entry_id) membuka\nakses SELECT ke public.entry_links milik peserta ini saja"]:::built
    end

    P8["8. Kartu tombol 'Masuk Google Meet' di UI peserta\n(Belum tersedia)"]:::pending

    P1 -.-> P2
    P2 -.-> P3
    P3 -.->|"supabase.rpc('check_in')"| P4
    P4 --> P5
    P5 -.->|"Postgres Changes + RLS"| P6
    P6 -.->|"Tunggu giliran dipanggil"| P7
    P7 -.-> P8

    classDef verified fill:#D6F0E0,stroke:#114B2C,stroke-width:2px,color:#114B2C
    classDef built fill:#FBF0BE,stroke:#5A3E04,stroke-width:2px,color:#5A3E04
    classDef pending fill:#F7F4EE,stroke:#74193B,stroke-width:2px,stroke-dasharray: 6 4,color:#74193B
```

---

## 5. Alur Staf / Pewawancara & Transisi Status Sah

Pewawancara tidak mengubah tabel `queue_entries` atau `entry_links` secara langsung karena `GRANT` DML diblokir; semua pemanggilan dan perubahan status wajib lewat 3 fungsi RPC yang menegakkan penguncian baris (`FOR UPDATE SKIP LOCKED`) dan mesin status ketat. Panel UI pewawancara belum dibangun pada tahap ini.

```mermaid
flowchart TD
    I1["1. Panel Pewawancara UI\nTombol Panggil Berikutnya, Tempel Link Meet,\nMulai, Selesai, Lewati, Kembalikan\n(Belum tersedia)"]:::pending

    subgraph RPC_STAFF["Sisi Database (RPC Staf di 0001_init.sql — wajib is_event_staff)"]
        I2["2a. call_next(event_id, room_id)\nAmbil waiting nomor terkecil\n(FOR UPDATE SKIP LOCKED)\n-> ubah ke called + called_at = now()"]:::built
        I3["2b. assign_meet_link(entry_id, link)\nValidasi awalan https://meet.google.com/\n& panjang 25-255 karakter -> upsert entry_links"]:::built
        I4["2c. set_entry_status(entry_id, new_status)\nKunci baris (FOR UPDATE), cek transisi sah,\nisi timestamp (started_at / finished_at)"]:::built
    end

    subgraph FSM["3. Transisi Status Sah di queue_entries (Transisi lain ditolak DB)"]
        direction LR
        ST_W["Menunggu\n(waiting)"]:::built
        ST_C["Dipanggil\n(called)"]:::built
        ST_P["Sedang\n(in_progress)"]:::built
        ST_D["Selesai\n(done)"]:::built
        ST_S["Dilewati\n(skipped)"]:::built

        ST_W -->|"call_next /\nset_entry_status"| ST_C
        ST_C -->|"started_at = now()"| ST_P
        ST_P -->|"finished_at = now()"| ST_D
        ST_W -->|"Lewati"| ST_S
        ST_C -->|"Lewati"| ST_S
        ST_S -->|"Kembalikan\n(nomor asli TETAP)"| ST_W
    end

    I1 -.-> I2
    I1 -.-> I3
    I1 -.-> I4
    I2 --> ST_C
    I4 --> FSM

    classDef built fill:#FBF0BE,stroke:#5A3E04,stroke-width:2px,color:#5A3E04
    classDef pending fill:#F7F4EE,stroke:#74193B,stroke-width:2px,stroke-dasharray: 6 4,color:#74193B
```

---

## 6. Pemisahan Data Antar Acara (Matriks Akses & Isolasi RLS)

Karena proyek Supabase mematikan pemberian izin otomatis (*Grant API access automatically = OFF*) dan menyalakan RLS di semua tabel, akses data melewati dua gerbang berurutan: izin level role (`GRANT`) lalu saringan baris (`RLS`).

### Matriks Siapa Boleh Membaca / Menulis Apa

| Tabel / Fitur | Admin Acara | Pewawancara (`interviewer`) | Peserta (sudah check-in) | User Login Luar Acara | `anon` (Belum Login) |
| --- | --- | --- | --- | --- | --- |
| `profiles` (`full_name`, `display_name`) | Baca profil sendiri + peserta & staf acaranya | Baca profil sendiri + peserta & staf acaranya | Hanya baca profil sendiri | Hanya baca profil sendiri | **Tidak ada akses** |
| `events` | Baca + ubah `name` & `status` acaranya | Baca acaranya saja | Baca acara yang diikuti | 0 baris | **Tidak ada akses** |
| `event_members` | Baca, tambah, ubah peran, hapus staf acaranya | Baca daftar staf acaranya | 0 baris | 0 baris | **Tidak ada akses** |
| `rooms` | Baca, buat, ubah, hapus ruang acaranya | Baca ruang acaranya | Baca ruang acaranya | 0 baris | **Tidak ada akses** |
| `queue_entries` *(tanpa email & nama lengkap)* | **Baca saja** semua entri acaranya *(tulis wajib lewat RPC)* | **Baca saja** semua entri acaranya *(tulis wajib lewat RPC)* | **Baca saja** semua entri acaranya | 0 baris | **Tidak ada akses** |
| `entry_links` *(link Google Meet)* | **Baca saja** semua link acaranya *(tulis lewat `assign_meet_link`)* | **Baca saja** semua link acaranya *(tulis lewat `assign_meet_link`)* | **Hanya link miliknya sendiri** dan **hanya saat status `called`/`in_progress`** | 0 baris | **Tidak ada akses** |
| RPC `create_event` & `check_in` | Boleh panggil | Boleh panggil | Boleh panggil | Boleh panggil | **Ditolak (`GRANT`)** |
| RPC `call_next`, `set_entry_status`, `assign_meet_link` | Boleh untuk acaranya | Boleh untuk acaranya | **Ditolak (`42501`)** | **Ditolak (`42501`)** | **Ditolak (`GRANT`)** |
| RPC `delete_event_data` & `add_event_member_by_email` | Boleh untuk acaranya | **Ditolak (`42501`)** | **Ditolak (`42501`)** | **Ditolak (`42501`)** | **Ditolak (`GRANT`)** |

### Bagaimana RLS Mencegah Organisasi A Melihat Data Organisasi B

Setiap query yang masuk ke Postgres selalu membawa identitas pengguna dari JWT (`auth.uid()`), bukan parameter `event_id` yang bisa dipalsukan klien. Fungsi helper di schema `private` mencocokkan `(event_id, auth.uid())` pada tabel `event_members` dan `queue_entries`, sehingga baris milik Organisasi B otomatis tidak pernah lolos saringan untuk pengguna dari Organisasi A.

```mermaid
flowchart LR
    subgraph REQ["1. Permintaan Klien (JWT terverifikasi)"]
        U_A["Pengguna / Staf Organisasi A\n(JWT auth.uid = User A)"]:::built
        U_ANON["Pengunjung Anonim\n(role = anon)"]:::built
    end

    subgraph GATE["2. Dua Gerbang Keamanan Postgres (0001_init.sql)"]
        G1["Gerbang 1: Explicit GRANT\nRole anon langsung ditolak (42501)\nDML langsung ke queue_entries ditolak"]:::built
        G2["Gerbang 2: RLS + Helper schema private\nCek private.is_event_staff(event_id)\n& private.is_event_participant(event_id)\ndengan auth.uid() internal"]:::built
    end

    subgraph DATA["3. Data Tersimpan (Satu Database, Terisolasi per event_id)"]
        ORG_A["Data Acara Organisasi A\n(event_id = A)\nLOLOS untuk User A"]:::built
        ORG_B["Data Acara Organisasi B\n(event_id = B)\nTERSEMBUNYI (0 baris) untuk User A"]:::built
    end

    U_ANON -->|"Diblokir sebelum RLS"| G1
    U_A --> G1 --> G2
    G2 -->|"Cocok dengan event_id = A"| ORG_A
    G2 -.->|"Tidak cocok -> ditolak diam-diam (0 baris)"| ORG_B

    classDef built fill:#FBF0BE,stroke:#5A3E04,stroke-width:2px,color:#5A3E04
```

---

## 7. Alur Deployment (GitHub, Vercel, Env, dan Supabase)

Kode dikembangkan lokal menggunakan Bun, lalu diarahkan ke GitHub dan Vercel (`@sveltejs/adapter-vercel`) yang membangun proyek di lingkungan Linux sambil menyuntikkan 3 variabel lingkungan secara terpisah antara publik dan khusus server. Hingga saat ini, push ke GitHub dan deployment produksi ke Vercel belum dijalankan.

```mermaid
flowchart LR
    D1["1. Pengembangan Lokal\nBun + SvelteKit 3 + Svelte 5\nbun run check (Lulus)\n(build lokal Windows terkendala symlink EPERM)"]:::verified
    D2["2. Repository GitHub\nPush kode & migrasi SQL\n(Belum tersedia / belum dipush)"]:::pending

    subgraph VERCEL["3. Vercel (Build Linux — Belum tersedia / belum dideploy)"]
        V1["3a. Build @sveltejs/adapter-vercel\nHasilkan aset statis PWA + Serverless Function"]:::pending
        V2["3b. Environment Variables Vercel\nPUBLIC_SUPABASE_URL -> klien & server\nPUBLIC_SUPABASE_PUBLISHABLE_KEY -> klien & server\nSUPABASE_SECRET_KEY -> HANYA SERVER"]:::pending
    end

    subgraph SUPA_DEPLOY["4. Proyek Supabase"]
        SP1["4a. SQL Editor Manual\nJalankan 0001_init.sql\nlalu 0002_event_staff_management.sql"]:::built
        SP2["4b. Auth URL Configuration\nTambahkan https://domain-vercel/auth/callback\n& aktifkan Google Provider"]:::pending
    end

    D1 -.-> D2 -.-> V1
    V2 --> V1
    V1 -.->|"Koneksi runtime\nHTTPS + cookie SSR"| SP1
    SP1 --> SP2

    classDef verified fill:#D6F0E0,stroke:#114B2C,stroke-width:2px,color:#114B2C
    classDef built fill:#FBF0BE,stroke:#5A3E04,stroke-width:2px,color:#5A3E04
    classDef pending fill:#F7F4EE,stroke:#74193B,stroke-width:2px,stroke-dasharray: 6 4,color:#74193B
```

---

## Cara Menjelaskan dalam 60 Detik (Skrip Video Presentasi)

> **Masalah (15 detik):**
> "Saat open recruitment volunteer, urutan kedatangan peserta interview sering berantakan — peserta yang datang lebih awal malah dipanggil belakangan karena pencatatan manual. **Queue** menyelesaikan ini lewat aplikasi web PWA yang ringan di ponsel."
>
> **Alur Utama (25 detik):**
> "Panitia cukup membuat acara, menyiapkan ruang interview, dan menampilkan QR acara di layar. Peserta memindai QR, masuk dengan akun Google, lalu otomatis mendapat nomor urut dari server dan memantau statusnya secara real-time. Di sisi lain, pewawancara menekan tombol panggil berikutnya dan menempelkan tautan Google Meet untuk peserta yang sedang giliran masuk."
>
> **Mengapa Adil dan Aman (20 detik):**
> "Sistem ini **adil** karena nomor urut dan waktu check-in dikunci langsung oleh jam server database secara atomik — tidak bisa dimanipulasi dari ponsel, satu akun hanya bisa check-in sekali per acara, dan peserta yang dilewati tetap menjaga nomor aslinya saat kembali menunggu. Sistem ini juga **aman** karena daftar antrian publik tidak menampilkan email maupun nama lengkap, tautan Google Meet dipisah di tabel khusus yang hanya terbuka lewat Row Level Security saat peserta itu dipanggil, dan setiap acara terisolasi total sehingga panitia organisasi lain tidak bisa saling mengintip data."

---

## Cara Merender atau Mengekspor Ulang Diagram

Salinan visual tiap diagram berada di folder `docs/diagrams/` (jika berhasil diekspor). Jika Anda ingin menyunting atau mengekspor ulang dengan tema/resolusi berbeda secara cepat tanpa menginstal alat lokal:

1. Buka https://mermaid.live di browser.
2. Salin isi salah satu blok ` ```mermaid ... ``` ` dari dokumen ini, lalu tempel di panel kiri **Code**.
3. Di panel kanan, klik **Actions -> SVG** (tajam untuk slide/video presentasi) atau **PNG** untuk mengunduh gambar.
