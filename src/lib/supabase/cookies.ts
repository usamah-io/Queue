import type { CookieOptions } from '@supabase/ssr';

/**
 * Masa berlaku cookie sesi persisten (400 hari — sesuai batas maksimum browser modern
 * dan nilai bawaan `@supabase/ssr` agar cookie tidak pernah berubah menjadi session cookie
 * yang terhapus ketika aplikasi PWA/browser ditutup).
 */
export const SESSION_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

/**
 * Menentukan apakah request/origin berjalan di atas HTTPS (termasuk di belakang reverse proxy
 * seperti Vercel yang meneruskan header `x-forwarded-proto: https`).
 */
export function isSecureOrigin(url: URL, forwardedProto?: string | null): boolean {
	if (url.protocol === 'https:') {
		return true;
	}

	if (forwardedProto) {
		const primaryProto = forwardedProto.split(',')[0]?.trim().toLowerCase();
		if (primaryProto === 'https') {
			return true;
		}
	}

	return false;
}

/**
 * Menormalkan opsi cookie yang diterima dari `@supabase/ssr` `setAll` sebelum ditulis
 * lewat `event.cookies.set` di SvelteKit:
 * - `path`: selalu `'/'` agar cookie sesi tersedia di seluruh route.
 * - `sameSite`: bawaan `'lax'` agar tetap terbawa setelah redirect OAuth Google.
 * - `httpOnly`: bawaan `false` sesuai rekomendasi resmi `@supabase/ssr` (karena klien browser
 *   harus dapat membaca & me-refresh sesi untuk Realtime dan RPC; default SvelteKit adalah `true`
 *   sehingga perlu diteruskan secara eksplisit).
 * - `secure`: `true` di produksi HTTPS, `false` di `http://localhost`.
 * - `maxAge`: `0` saat penghapusan cookie; bila tidak diset (`undefined`) dan tidak ada `expires`,
 *   otomatis diisi 400 hari agar tidak pernah menjadi session cookie.
 */
export function normalizeServerCookieOptions(
	options: CookieOptions | undefined,
	value: string,
	isSecure: boolean
): CookieOptions & { path: string } {
	const opts: CookieOptions = options ?? {};
	const isDeleting = opts.maxAge === 0 || value === '';

	const normalized: CookieOptions & { path: string } = {
		...opts,
		path: '/',
		sameSite: opts.sameSite ?? 'lax',
		httpOnly: opts.httpOnly ?? false,
		secure: opts.secure ?? isSecure
	};

	if (isDeleting) {
		normalized.maxAge = 0;
	} else if (normalized.maxAge === undefined && normalized.expires === undefined) {
		normalized.maxAge = SESSION_COOKIE_MAX_AGE_SECONDS;
	}

	return normalized;
}

/**
 * Opsi cookie konsisten untuk `createBrowserClient` di browser agar saat token di-refresh
 * di sisi klien, cookie tetap memiliki `path`, `sameSite`, `secure` (pada HTTPS), dan `maxAge`
 * persisten 400 hari.
 */
export function getBrowserCookieOptions(protocol: string): CookieOptions {
	return {
		path: '/',
		sameSite: 'lax',
		secure: protocol === 'https:',
		maxAge: SESSION_COOKIE_MAX_AGE_SECONDS
	};
}

/**
 * Menentukan apakah path/respons bergantung pada sesi sehingga tidak boleh di-cache
 * oleh browser HTTP cache, PWA WebView, maupun CDN/reverse proxy.
 */
export function isSessionSensitivePathname(pathname: string): boolean {
	if (
		pathname.startsWith('/_app/immutable/') ||
		pathname.startsWith('/icons/') ||
		pathname === '/favicon.svg' ||
		pathname === '/manifest.webmanifest' ||
		pathname === '/offline.html' ||
		pathname === '/robots.txt' ||
		pathname === '/service-worker.js'
	) {
		return false;
	}

	return true;
}
