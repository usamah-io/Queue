import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { sanitizeRedirectPath } from '#lib/auth/redirect.ts';
import { getSupabasePublicCredentials } from '#lib/supabase/config.ts';

const ERROR_MESSAGES: Record<string, string> = {
	env_not_configured:
		'Konfigurasi Supabase belum diisi. Lengkapi file .env terlebih dahulu sebelum masuk.',
	oauth_denied:
		'Proses masuk dengan Google dibatalkan atau akses tidak disetujui. Silakan coba masuk lagi.',
	missing_code: 'Kode otorisasi dari Google tidak ditemukan. Silakan coba masuk lagi.',
	auth_callback_failed:
		'Sesi masuk tidak dapat diselesaikan karena kode otorisasi sudah kedaluwarsa atau pengalihan belum cocok. Silakan coba masuk lagi.'
};

interface AuthSettingsResponse {
	external?: {
		google?: boolean;
	};
}

async function checkGoogleProviderEnabled(
	supabaseUrl: string,
	publishableKey: string,
	fetchFn: typeof fetch
): Promise<boolean | null> {
	const settingsUrl = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/settings`;

	try {
		const response = await fetchFn(settingsUrl, {
			headers: {
				apikey: publishableKey
			},
			signal: AbortSignal.timeout(3000)
		});

		if (!response.ok) {
			return null;
		}

		const data = (await response.json()) as AuthSettingsResponse;
		if (typeof data.external?.google === 'boolean') {
			return data.external.google;
		}

		return null;
	} catch {
		return null;
	}
}

export const load: PageServerLoad = async ({ locals, url, fetch }) => {
	const next = sanitizeRedirectPath(url.searchParams.get('next'), '/dashboard');
	const { user } = await locals.safeGetSession();

	if (user) {
		redirect(303, next);
	}

	const errorCode = url.searchParams.get('error');
	const credentials = getSupabasePublicCredentials();

	const googleProviderEnabled = credentials
		? await checkGoogleProviderEnabled(credentials.url, credentials.publishableKey, fetch)
		: null;

	const supabaseCallbackUrl = credentials
		? `${credentials.url.replace(/\/+$/, '')}/auth/v1/callback`
		: null;

	return {
		next,
		googleProviderEnabled,
		supabaseCallbackUrl,
		errorMessage: errorCode ? (ERROR_MESSAGES[errorCode] ?? 'Autentikasi gagal. Coba lagi.') : null
	};
};
