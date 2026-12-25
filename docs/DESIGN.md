# Sistem Desain — Queue

Dokumen ini menjadi acuan tunggal gaya visual dan interaksi **Queue** agar halaman admin, peserta, dan pewawancara konsisten dari tahap ke tahap. Seluruh nilai token didefinisikan di `src/lib/styles/tokens.css`.

## 1. Prinsip Visual

- **Tema terang hangat & warna solid:** Latar utama menggunakan krem hangat (`#F7F4EE`), kartu konten putih solid (`#FFFFFF`), area sidebar dan rel tab menggunakan pasir hangat (`#EFECE4`), serta kartu kategori memakai pastel solid.
- **Tanpa efek artifisial:** Dilarang menggunakan *gradient*, *glassmorphism*, `backdrop-filter: blur`, *neon/glow*, dan emoji sebagai ikon UI.
- **Bentuk & ritme bento:** Sudut kartu sangat membulat (`24px` standar, `28px` untuk modal/kartu hero), panel dalam `20px`, kontrol input `14px`, serta tab, tombol aksi, dan chip berbentuk *pill* (`9999px`). Bayangan dijaga sangat tipis (`--shadow-card`).
- **Kartu aksi "Acara Baru":** Menggunakan garis putus-putus (`2px dashed`) di atas permukaan `#FBF9F4` agar jelas dibedakan dari kartu data yang sudah ada.
- **Setiap elemen punya fungsi:** Tidak ada dekorasi tanpa aksi atau informasi palsu. Teks berbahasa Indonesia singkat dan natural.

## 2. Tipografi & Ikon

- **Font tunggal self-hosted:** **Plus Jakarta Sans** (`@fontsource-variable/plus-jakarta-sans`, variabel bobot `200–800`) di-bundle langsung bersama aset Vite agar PWA tetap cepat tanpa permintaan jaringan font eksternal.
- **Monospace:** Hanya dipakai untuk kode QR pendek (mis. `K7M9P2`) dan potongan teknis (`--font-mono`).
- **Ikon:** Menggunakan `@lucide/svelte` (kompatibel native Svelte 5) dengan `strokeWidth={1.75}` dan ujung garis membulat (`round`). Jangan memakai emoji sebagai pengganti ikon.

## 3. Palet Warna & Kontras (WCAG AA)

### Permukaan & Teks
| Token | Nilai | Penggunaan |
| --- | --- | --- |
| `--color-canvas` | `#F7F4EE` | Latar halaman utama |
| `--color-surface` | `#FFFFFF` | Kartu utama, modal, input |
| `--color-surface-warm` | `#EFECE4` | Sidebar desktop, rel tab pill, tombol lembut |
| `--color-ink` | `#1C1917` | Teks utama & tombol aksi primer |
| `--color-ink-muted` | `#57534E` | Teks sekunder & label navigasi |
| `--color-brand` | `#0F766E` | Aksen merek Queue & indikator aktif terpilih |
| `--color-danger` | `#BE123C` | Aksi destruktif (hapus acara/ruang/staf) |

### Kartu Pastel Solid (Bento)
Dipakai bergantian secara deterministik (berdasarkan urutan indeks) pada kartu acara di `/dashboard`:
- Mentega hangat (`--pastel-butter-bg: #F8E594`, teks `#3D2E05`)
- Biru langit (`--pastel-sky-bg: #D6E8FA`, teks `#10325A`)
- Merah muda lembut (`--pastel-blush-bg: #F8DDE4`, teks `#5C1B30`)
- Hijau mint (`--pastel-mint-bg: #D8EFE2`, teks `#12452E`)
- Persik hangat (`--pastel-peach-bg: #FCE3D2`, teks `#5A270B`)

### Warna Status Antrian (Wajib Konsisten di Semua Halaman)
Status **tidak pernah** ditampilkan dengan warna saja — selalu gunakan komponen `src/lib/components/StatusChip.svelte` yang menampilkan **ikon Lucide + label teks Indonesia**.

| Status DB | Label UI | Latar | Teks | Ikon Lucide |
| --- | --- | --- | --- | --- |
| `waiting` | Menunggu | `#E5ECF4` (abu-biru) | `#2B425B` | `Clock` |
| `called` | Dipanggil | `#D6E7FF` (biru) | `#123C7A` | `BellRing` |
| `in_progress` | Sedang | `#FBF0BE` (kuning) | `#5A3E04` | `Play` |
| `done` | Selesai | `#D6F0E0` (hijau) | `#114B2C` | `CircleCheck` |
| `skipped` | Dilewati | `#FADCE6` (merah muda) | `#74193B` | `SkipForward` |
| `cancelled` | Dibatalkan | `#EBE7DF` (netral hangat) | `#44403C` | `CircleX` |

### Status Acara
| Status DB | Label UI | Latar | Teks | Ikon Lucide |
| --- | --- | --- | --- | --- |
| `open` | Dibuka | `#D6F0E0` | `#114B2C` | `DoorOpen` |
| `closed` | Ditutup | `#E7E2D7` | `#44403C` | `Lock` |

## 4. Tata Letak Responsif & Aksesibilitas

- **Mobile-first (`< 900px`):**
  - Header atas ringkas (logo Queue + tombol *Pasang Aplikasi* bila tersedia).
  - **Bottom tab bar** tetap di bagian bawah layar (`height >= 70px`, setiap tab minimal `44x44px`) untuk navigasi cepat dengan ibu jari.
  - Konten memakai grid bento 1–2 kolom dengan `padding-bottom` cukup agar tidak tertutup bottom bar.
- **Desktop (`>= 900px`):**
  - **Sidebar kiri** (`248px`, warna `--color-surface-warm`) berisi merek Queue, navigasi sadar peran (Ringkasan Dashboard, daftar cepat acara yang dikelola, tombol keluar), dan profil pengguna di bagian bawah.
  - Area konten utama dibatasi `max-width: 1120px` dengan spasi lega (`24px–32px`).
- **Aksesibilitas:**
  - Target sentuh minimum `--touch-min: 44px` pada semua tombol, tab pill, tautan navigasi, dan kolom input.
  - Fokus keyboard terlihat jelas (`outline: 2px solid #1C1917`).
  - Semua pasangan warna teks dan latar melampaui rasio kontras minimum WCAG AA (`>= 4.5:1`).

## 5. Komponen Bersama yang Tersedia

- `src/lib/components/StatusChip.svelte` — Chip status antrian (`waiting`, `called`, `in_progress`, `done`, `skipped`) dengan warna + ikon + label Indonesia.
- `src/lib/components/EventStatusChip.svelte` — Chip status acara (`open`, `closed`).
- `src/lib/components/ConnectionBadge.svelte` — Indikator koneksi real-time kecil (`Langsung`, `Menyegarkan berkala`, `Menghubungkan...`) dengan ikon Lucide + label teks.
- `src/lib/components/Toast.svelte` — Notifikasi toast melayang yang bisa dipakai ulang (auto-dismiss, tombol tutup `>= 44px`, `aria-live` untuk screen reader).
- `src/lib/components/AppShell.svelte` — Kerangka sidebar desktop (tetap) + bottom tab bar & bottom sheet menu Profil khusus ponsel sadar peran.
- `src/lib/components/EnvNotice.svelte` — Pemberitahuan bila `.env` Supabase belum diisi.
- `src/lib/components/InstallAppButton.svelte` — Tombol *Pasang Aplikasi* berbasis `beforeinstallprompt`.
