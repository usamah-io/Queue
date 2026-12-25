interface SupabaseLikeError {
	code?: string;
	message?: string;
	details?: string;
	hint?: string;
}

/**
 * Mengubah error dari Supabase/PostgREST/PostgreSQL menjadi pesan bahasa Indonesia
 * yang ramah pengguna tanpa membocorkan detail sensitif internal.
 */
export function formatSupabaseError(err: unknown, fallback = 'Terjadi kesalahan. Silakan coba lagi.'): string {
	if (!err || typeof err !== 'object') {
		return fallback;
	}

	const e = err as SupabaseLikeError;
	const code = e.code ?? '';
	const message = (e.message ?? '').toLowerCase();

	if (code === 'PGRST202' || code === '42883') {
		if (message.includes('add_event_member_by_email')) {
			return 'Fungsi tambah staf belum tersedia di database. Jalankan migrasi supabase/migrations/0002_event_staff_management.sql di Supabase SQL Editor terlebih dahulu.';
		}
		if (message.includes('get_event_by_code')) {
			return 'Fungsi pencarian kode acara belum tersedia di database. Jalankan migrasi supabase/migrations/0003_public_event_lookup.sql di Supabase SQL Editor terlebih dahulu.';
		}
		if (message.includes('cancel_my_entry')) {
			return 'Fungsi batalkan antrian belum tersedia di database. Jalankan migrasi supabase/migrations/0005_perf_cancel_and_delete_event.sql di Supabase SQL Editor terlebih dahulu.';
		}
		if (
			message.includes('hide_my_queue_entry') ||
			message.includes('clear_my_queue_history')
		) {
			return 'Fungsi bersihkan riwayat belum tersedia di database. Jalankan migrasi supabase/migrations/0006_participant_history_cleanup.sql di Supabase SQL Editor terlebih dahulu.';
		}
		if (message.includes('get_event_rooms_for_staff') || message.includes('set_entry_status')) {
			return 'Fungsi database terbaru belum tersedia. Jalankan migrasi supabase/migrations/0004_meeting_links_and_room_defaults.sql di Supabase SQL Editor terlebih dahulu.';
		}
		return 'Fungsi database yang dibutuhkan belum tersedia. Pastikan migrasi SQL terbaru sudah dijalankan di Supabase.';
	}

	if (code === '42703' || code === 'PGRST204') {
		if (message.includes('default_meet_link')) {
			return 'Kolom link default ruang belum tersedia di database. Jalankan migrasi supabase/migrations/0004_meeting_links_and_room_defaults.sql di Supabase SQL Editor terlebih dahulu.';
		}
		if (message.includes('hidden_by_participant_at')) {
			return 'Kolom arsip riwayat peserta belum tersedia di database. Jalankan migrasi supabase/migrations/0006_participant_history_cleanup.sql di Supabase SQL Editor terlebih dahulu.';
		}
	}

	if (code === '42P01' || code === 'PGRST205') {
		return 'Tabel database belum tersedia. Jalankan migrasi supabase/migrations/0001_init.sql di Supabase SQL Editor terlebih dahulu.';
	}

	if (code === '42501') {
		if (message.includes('only the queue entry owner can hide')) {
			return 'Anda hanya dapat membersihkan riwayat antrian milik sendiri.';
		}
		if (message.includes('only the queue entry owner')) {
			return 'Anda hanya dapat membatalkan antrian milik sendiri.';
		}
		if (message.includes('admin')) {
			return 'Tindakan ini hanya dapat dilakukan oleh admin acara.';
		}
		if (message.includes('staff')) {
			return 'Tindakan ini hanya dapat dilakukan oleh staf acara.';
		}
		return 'Anda tidak memiliki izin untuk melakukan tindakan ini.';
	}

	if (code === '23505') {
		if (message.includes('rooms_event_name_unique')) {
			return 'Nama ruang tersebut sudah digunakan di acara ini.';
		}
		return 'Data yang sama sudah tercatat sebelumnya.';
	}

	if (code === 'P0002') {
		if (message.includes('has not signed in to queue')) {
			return 'Akun dengan email tersebut belum pernah masuk ke Queue. Minta rekan Anda login Google sekali terlebih dahulu.';
		}
		if (message.includes('queue entry not found')) {
			return 'Data peserta antrian tidak ditemukan.';
		}
		if (message.includes('event not found')) {
			return 'Acara tidak ditemukan atau Anda tidak memiliki akses.';
		}
		return 'Data yang diminta tidak ditemukan.';
	}

	if (code === 'P0001') {
		if (message.includes('last event admin')) {
			return 'Acara harus memiliki minimal satu admin. Tambahkan admin lain sebelum mengubah atau menghapus peran ini.';
		}
		if (message.includes('closed')) {
			return 'Acara sedang ditutup untuk check-in baru.';
		}
		if (message.includes('only waiting or called entries can be cancelled')) {
			return 'Antrian hanya dapat dibatalkan saat status masih Menunggu atau Dipanggil.';
		}
		if (message.includes('only completed, cancelled, or closed-event skipped entries can be cleared')) {
			return 'Hanya antrian yang sudah selesai, dibatalkan, atau dilewati pada acara tertutup yang dapat dibersihkan.';
		}
		if (message.includes('invalid status transition')) {
			return 'Perubahan status tersebut tidak diizinkan untuk status peserta saat ini.';
		}
		return 'Permintaan tidak dapat diproses sesuai aturan acara.';
	}

	if (code === '22023') {
		if (message.includes('email')) {
			return 'Format alamat email tidak valid.';
		}
		if (message.includes('name')) {
			return 'Nama tidak boleh kosong dan maksimal 120 karakter.';
		}
		if (message.includes('meeting link') || message.includes('meet link')) {
			return 'Tautan rapat harus berupa HTTPS Google Meet (meet.google.com) atau Zoom (*.zoom.us).';
		}
		if (message.includes('room does not belong')) {
			return 'Ruang yang dipilih tidak terdaftar di acara ini.';
		}
		if (message.includes('event code')) {
			return 'Kode acara tidak valid.';
		}
		if (message.includes('role')) {
			return 'Peran staf harus Admin atau Pewawancara.';
		}
		return 'Data yang dimasukkan tidak valid. Periksa kembali isian Anda.';
	}

	if (code === '23514') {
		if (message.includes('rooms_default_meet_link_valid') || message.includes('entry_links_meet_url_valid')) {
			return 'Tautan rapat harus berupa HTTPS Google Meet (meet.google.com) atau Zoom (*.zoom.us).';
		}
		if (message.includes('rooms_name_len')) {
			return 'Nama ruang harus diisi (1–80 karakter).';
		}
		if (message.includes('events_name_len')) {
			return 'Nama acara harus diisi (1–120 karakter).';
		}
		return 'Nilai yang dimasukkan tidak memenuhi ketentuan.';
	}

	return fallback;
}

export function isMissingMigrationError(err: unknown): boolean {
	if (!err || typeof err !== 'object') return false;
	const code = (err as SupabaseLikeError).code ?? '';
	return code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || code === '42883';
}
