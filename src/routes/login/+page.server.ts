import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { sanitizeRedirectPath } from '#lib/auth/redirect.ts';

const ERROR_MESSAGES: Record<string, string> = {
	env_not_configured:
		'Konfigurasi Supabase belum diisi. Lengkapi file .env terlebih dahulu sebelum masuk.',
	oauth_denied: 'Proses login Google dibatalkan atau akses tidak disetujui.',
	missing_code: 'Kode otorisasi dari Google tidak ditemukan. Silakan coba masuk kembali.',
	auth_callback_failed:
		'Gagal menukar kode otorisasi menjadi sesi. Periksa pengaturan Redirect URL dan provider Google di Supabase.'
};

export const load: PageServerLoad = async ({ locals, url }) => {
	const next = sanitizeRedirectPath(url.searchParams.get('next'), '/dashboard');
	const { user } = await locals.safeGetSession();

	if (user) {
		redirect(303, next);
	}

	const errorCode = url.searchParams.get('error');

	return {
		next,
		errorMessage: errorCode ? (ERROR_MESSAGES[errorCode] ?? 'Autentikasi gagal. Coba lagi.') : null
	};
};
