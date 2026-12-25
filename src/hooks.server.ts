import { createServerClient } from '@supabase/ssr';
import type { Session, User } from '@supabase/supabase-js';
import type { Handle } from '@sveltejs/kit/hooks';
import { createServerTiming } from '#lib/server/timing.ts';
import { getSupabaseEnvStatus, getSupabasePublicCredentials } from '#lib/supabase/config.ts';
import {
	isSecureOrigin,
	isSessionSensitivePathname,
	normalizeServerCookieOptions
} from '#lib/supabase/cookies.ts';
import type { Database } from '#lib/types/database.ts';

function appendVaryHeader(headers: Headers, value: string) {
	const current = headers.get('vary');
	if (!current) {
		headers.set('vary', value);
		return;
	}
	const parts = current
		.split(',')
		.map((item) => item.trim().toLowerCase())
		.filter(Boolean);
	if (!parts.includes(value.toLowerCase())) {
		headers.set('vary', `${current}, ${value}`);
	}
}

export const handle: Handle = async ({ event, resolve }) => {
	const requestStart = performance.now();
	const timing = createServerTiming();
	const envStatus = getSupabaseEnvStatus();
	const credentials = getSupabasePublicCredentials();
	const secureCookie = isSecureOrigin(event.url, event.request.headers.get('x-forwarded-proto'));
	const pendingAuthHeaders: Record<string, string> = {};
	let wroteAuthCookies = false;

	event.locals.supabaseEnv = envStatus;
	event.locals.timing = timing;

	if (credentials) {
		event.locals.supabase = createServerClient<Database>(
			credentials.url,
			credentials.publishableKey,
			{
				cookies: {
					getAll: () => event.cookies.getAll(),
					setAll: (cookiesToSet, headers) => {
						wroteAuthCookies = true;
						cookiesToSet.forEach(({ name, value, options }) => {
							try {
								event.cookies.set(
									name,
									value,
									normalizeServerCookieOptions(options, value, secureCookie)
								);
							} catch {
								// Abaikan bila respons HTTP sudah terlanjur dikirim saat refresh async selesai.
							}
						});

						if (headers) {
							for (const [key, val] of Object.entries(headers)) {
								pendingAuthHeaders[key] = val;
							}
						}
					}
				}
			}
		);
	} else {
		event.locals.supabase = null;
	}

	/**
	 * Memvalidasi sesi di sisi server menggunakan `auth.getClaims()` (sesuai rekomendasi resmi
	 * Supabase SSR untuk proyek berkunci asimetris ES256 + JWKS cache):
	 * - Memverifikasi tanda tangan kriptografis & masa berlaku JWT secara lokal via WebCrypto
	 *   tanpa roundtrip jaringan ke `/auth/v1/user` pada setiap perpindahan halaman.
	 * - Otomatis me-refresh sesi bila access token mendekati kedaluwarsa.
	 * - Di-memoize per-request (bukan module scope) agar `+layout.server.ts` dan `+page.server.ts`
	 *   tidak melakukan validasi berulang dalam satu request yang sama.
	 */
	let sessionPromise: Promise<{ session: Session | null; user: User | null }> | null = null;
	event.locals.safeGetSession = () => {
		if (!sessionPromise) {
			sessionPromise = timing.measure('auth', 'getClaims', async () => {
				if (!event.locals.supabase) {
					return { session: null, user: null };
				}

				const { data: claimsData, error: claimsError } =
					await event.locals.supabase.auth.getClaims();

				const claims = claimsError ? null : claimsData?.claims;
				if (!claims || typeof claims.sub !== 'string' || !claims.sub) {
					return { session: null, user: null };
				}

				const {
					data: { session }
				} = await event.locals.supabase.auth.getSession();

				const claimUserMeta =
					typeof claims.user_metadata === 'object' && claims.user_metadata !== null
						? (claims.user_metadata as Record<string, unknown>)
						: undefined;
				const claimAppMeta =
					typeof claims.app_metadata === 'object' && claims.app_metadata !== null
						? (claims.app_metadata as Record<string, unknown>)
						: undefined;

				const verifiedUser: User = {
					...(session?.user ?? {}),
					id: claims.sub,
					aud: typeof claims.aud === 'string' ? claims.aud : (session?.user?.aud ?? 'authenticated'),
					app_metadata: claimAppMeta ?? session?.user?.app_metadata ?? {},
					user_metadata: claimUserMeta ?? session?.user?.user_metadata ?? {},
					email: typeof claims.email === 'string' ? claims.email : session?.user?.email,
					created_at: session?.user?.created_at ?? ''
				};

				return { session, user: verifiedUser };
			});
		}

		return sessionPromise;
	};

	const response = await resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});

	// Terapkan header anti-cache dari @supabase/ssr saat ada penulisan/refresh cookie sesi
	for (const [key, val] of Object.entries(pendingAuthHeaders)) {
		response.headers.set(key, val);
	}

	// Pastikan respons HTML, redirect, dan data bergantung sesi tidak di-cache oleh browser, PWA WebView, atau CDN
	const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
	const isRedirect = response.status >= 300 && response.status < 400;
	const isHtmlOrData =
		isRedirect ||
		contentType.includes('text/html') ||
		event.url.pathname.endsWith('/__data.json') ||
		event.url.pathname.startsWith('/auth/') ||
		event.url.pathname.startsWith('/api/');

	if (wroteAuthCookies || (isSessionSensitivePathname(event.url.pathname) && isHtmlOrData)) {
		if (!response.headers.has('cache-control')) {
			response.headers.set('cache-control', 'private, no-cache, no-store, must-revalidate');
		}
		if (!response.headers.has('pragma')) {
			response.headers.set('pragma', 'no-cache');
		}
		appendVaryHeader(response.headers, 'Cookie');
	}

	// Lampirkan header Server-Timing untuk observabilitas performa rute server
	const totalMs = performance.now() - requestStart;
	const timingHeader = timing.formatHeader(totalMs);
	if (timingHeader) {
		response.headers.set('server-timing', timingHeader);
	}

	return response;
};
