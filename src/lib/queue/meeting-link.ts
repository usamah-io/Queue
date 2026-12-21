/**
 * Daftar host rapat online yang diizinkan (khusus HTTPS).
 * Ubah konstanta ini bila ingin menambah/mengubah penyedia rapat yang didukung
 * (pastikan selaras dengan `private.is_valid_meeting_link` di migrasi database).
 */
export const ALLOWED_MEETING_HOSTS = {
	exact: ['meet.google.com', 'zoom.us'] as readonly string[],
	suffixes: ['.zoom.us'] as readonly string[]
} as const;

export const MEETING_LINK_MIN_LENGTH = 20;
export const MEETING_LINK_MAX_LENGTH = 500;

export type MeetingLinkValidationResult =
	| { valid: true; url: string; provider: 'Google Meet' | 'Zoom' }
	| { valid: false; error: string };

const SUBDOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SAFE_PATH_AND_QUERY_REGEX = /^\/[A-Za-z0-9._/?=&%+#-]+$/;

export function isAllowedMeetingHost(hostname: string): boolean {
	const host = hostname.trim().toLowerCase();
	if (!host) return false;

	if (ALLOWED_MEETING_HOSTS.exact.includes(host)) {
		return true;
	}

	for (const suffix of ALLOWED_MEETING_HOSTS.suffixes) {
		if (host.endsWith(suffix) && host.length > suffix.length) {
			const prefix = host.slice(0, -suffix.length);
			const labels = prefix.split('.');
			if (labels.every((label) => SUBDOMAIN_LABEL_REGEX.test(label))) {
				return true;
			}
		}
	}

	return false;
}

export function getMeetingProviderLabel(url: string): 'Google Meet' | 'Zoom' {
	try {
		const host = new URL(url).hostname.toLowerCase();
		if (host === 'meet.google.com') {
			return 'Google Meet';
		}
	} catch {
		// Abaikan dan gunakan fallback Zoom bila host bukan meet.google.com
	}
	return 'Zoom';
}

/**
 * Validasi tautan rapat online (HTTPS Google Meet atau Zoom).
 */
export function validateMeetingLink(raw: string | null | undefined): MeetingLinkValidationResult {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) {
		return { valid: false, error: 'Tautan rapat tidak boleh kosong.' };
	}

	if (trimmed.length < MEETING_LINK_MIN_LENGTH || trimmed.length > MEETING_LINK_MAX_LENGTH) {
		return {
			valid: false,
			error: `Panjang tautan rapat harus antara ${MEETING_LINK_MIN_LENGTH} hingga ${MEETING_LINK_MAX_LENGTH} karakter.`
		};
	}

	if (/[\s\\]/.test(trimmed)) {
		return { valid: false, error: 'Tautan rapat tidak boleh mengandung spasi atau backslash.' };
	}

	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return {
			valid: false,
			error: 'Format tautan tidak valid. Gunakan URL lengkap yang diawali https://.'
		};
	}

	if (parsed.protocol !== 'https:') {
		return { valid: false, error: 'Tautan rapat wajib menggunakan protokol https://.' };
	}

	if (parsed.username || parsed.password || parsed.port) {
		return { valid: false, error: 'Tautan rapat tidak boleh menyertakan kredensial atau port khusus.' };
	}

	if (!isAllowedMeetingHost(parsed.hostname)) {
		return {
			valid: false,
			error: 'Host tautan harus Google Meet (meet.google.com) atau Zoom (*.zoom.us).'
		};
	}

	const pathWithQuery = `${parsed.pathname}${parsed.search}${parsed.hash}`;
	if (parsed.pathname === '/' || !SAFE_PATH_AND_QUERY_REGEX.test(pathWithQuery)) {
		return {
			valid: false,
			error: 'Tautan rapat harus menyertakan kode atau jalur ruang rapat yang valid.'
		};
	}

	return {
		valid: true,
		url: trimmed,
		provider: getMeetingProviderLabel(trimmed)
	};
}

export function isSafeMeetingUrl(link: string | null | undefined): link is string {
	return validateMeetingLink(link).valid;
}
