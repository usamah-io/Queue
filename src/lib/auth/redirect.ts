const INTERNAL_ORIGIN = 'https://queue.internal';

/**
 * Memastikan target redirect setelah login adalah path relatif internal yang aman
 * (diawali tepat satu "/", bukan "//", bukan URL lengkap, tanpa backslash atau karakter kontrol)
 * sehingga mencegah celah open redirect ke domain eksternal.
 */
export function sanitizeRedirectPath(
	next: string | null | undefined,
	fallback = '/dashboard'
): string {
	if (!next) {
		return fallback;
	}

	const trimmed = next.trim();
	if (!trimmed) {
		return fallback;
	}

	// Tolak karakter kontrol (CR, LF, TAB, NUL, dll.) dan backslash yang bisa ditafsirkan browser sebagai '/'
	if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) {
		return fallback;
	}

	// Wajib diawali tepat satu '/' (menolak URL penuh seperti https://..., javascript:..., dan protocol-relative //...)
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
		return fallback;
	}

	// Verifikasi ulang dengan WHATWG URL parser agar tidak pernah keluar dari origin internal
	try {
		const parsed = new URL(trimmed, INTERNAL_ORIGIN);
		if (
			parsed.origin !== INTERNAL_ORIGIN ||
			parsed.username !== '' ||
			parsed.password !== '' ||
			!parsed.pathname.startsWith('/') ||
			parsed.pathname.startsWith('//')
		) {
			return fallback;
		}

		return `${parsed.pathname}${parsed.search}${parsed.hash}`;
	} catch {
		return fallback;
	}
}

/**
 * Membentuk URL `/auth/callback` aman dengan parameter `next` yang sudah disanitasi.
 */
export function buildAuthCallbackUrl(
	origin: string,
	next: string | null | undefined,
	fallback = '/dashboard'
): string {
	const callbackUrl = new URL('/auth/callback', origin);
	const safeNext = sanitizeRedirectPath(next, fallback);

	if (safeNext !== '/dashboard') {
		callbackUrl.searchParams.set('next', safeNext);
	}

	return callbackUrl.toString();
}

/**
 * Jika halaman beranda (`/`) menerima parameter OAuth nyasar seperti `?code=...`
 * (atau error OAuth dari penyedia), teruskan ke `/auth/callback` dengan query yang sama.
 */
export function getOAuthCallbackForwardPath(url: URL): string | null {
	const hasCode = url.searchParams.has('code');
	const hasOAuthError =
		url.searchParams.has('error') &&
		(url.searchParams.has('error_code') || url.searchParams.has('error_description'));

	if (!hasCode && !hasOAuthError) {
		return null;
	}

	return `/auth/callback${url.search}`;
}

/**
 * Membentuk path `/login` dengan kode error dan tetap mempertahankan tujuan `next` internal yang aman.
 */
export function buildLoginErrorPath(errorCode: string, next?: string | null): string {
	const params = new URLSearchParams({ error: errorCode });
	const safeNext = sanitizeRedirectPath(next, '/dashboard');

	if (safeNext !== '/dashboard') {
		params.set('next', safeNext);
	}

	return `/login?${params.toString()}`;
}
