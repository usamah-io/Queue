import { version } from '$app/env';
import { PUBLIC_SUPABASE_URL } from '$app/env/public';
import { assets, immutable } from '$app/manifest';
import { asset } from '$app/paths';
import { self } from '$app/service-worker';

const CACHE_NAME = `queue-shell-${version}`;
const OFFLINE_URL = asset('offline.html');

function resolveScopePathname(relativeOrRootPath: string): string {
	return new URL(relativeOrRootPath.replace(/^\/+/, ''), self.registration.scope).pathname;
}

const PRECACHE_PATHS = Array.from(
	new Set<string>([
		...immutable.map((entry) => resolveScopePathname(entry.path)),
		...assets.map((entry) => new URL(asset(entry.path), self.location.origin).pathname)
	])
);

const PRECACHE_SET = new Set<string>(PRECACHE_PATHS);

function getConfiguredSupabaseOrigin(): string | null {
	if (!PUBLIC_SUPABASE_URL) return null;
	try {
		return new URL(PUBLIC_SUPABASE_URL).origin;
	} catch {
		return null;
	}
}

const SUPABASE_ORIGIN = getConfiguredSupabaseOrigin();

function isSupabaseRequest(url: URL): boolean {
	if (SUPABASE_ORIGIN && url.origin === SUPABASE_ORIGIN) {
		return true;
	}

	const host = url.hostname.toLowerCase();
	if (
		host === 'supabase.co' ||
		host.endsWith('.supabase.co') ||
		host === 'supabase.in' ||
		host.endsWith('.supabase.in')
	) {
		return true;
	}

	return (
		url.pathname.startsWith('/auth/v1') ||
		url.pathname.startsWith('/rest/v1') ||
		url.pathname.startsWith('/realtime/v1') ||
		url.pathname.startsWith('/storage/v1')
	);
}

function isNetworkOnlyPath(pathname: string): boolean {
	return (
		pathname === '/api' ||
		pathname.startsWith('/api/') ||
		pathname === '/auth' ||
		pathname.startsWith('/auth/') ||
		pathname === '/dashboard' ||
		pathname.startsWith('/dashboard/') ||
		pathname === '/login' ||
		pathname.startsWith('/login/') ||
		pathname === '/events' ||
		pathname.startsWith('/events/') ||
		pathname === '/e' ||
		pathname.startsWith('/e/') ||
		pathname.endsWith('/__data.json')
	);
}

self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE_NAME);
			await cache.addAll(PRECACHE_PATHS);
			await self.skipWaiting();
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const keys = await caches.keys();
			await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
			await self.clients.claim();
		})()
	);
});

self.addEventListener('fetch', (event) => {
	const { request } = event;

	// Hanya cache GET; POST/PUT/DELETE/PATCH selalu network-only
	if (request.method !== 'GET') return;

	const url = new URL(request.url);

	// Permintaan ke Supabase, lintas origin, /api, /auth, atau data SvelteKit wajib bypass SW (network-only murni)
	if (
		isSupabaseRequest(url) ||
		url.origin !== self.location.origin ||
		url.pathname === '/api' ||
		url.pathname.startsWith('/api/') ||
		url.pathname === '/auth' ||
		url.pathname.startsWith('/auth/') ||
		url.pathname.endsWith('/__data.json')
	) {
		return;
	}

	// Navigasi halaman (/, /dashboard, /login, /events/*, /e/*) selalu network-only —
	// tidak pernah membaca/menulis HTML bergantung sesi ke cache SW; hanya fallback offline.html bila benar-benar offline
	if (request.mode === 'navigate') {
		event.respondWith(
			(async () => {
				try {
					return await fetch(request);
				} catch {
					const cache = await caches.open(CACHE_NAME);
					const offlineResponse = await cache.match(OFFLINE_URL);
					if (offlineResponse) {
						return offlineResponse;
					}
					return new Response('Offline', {
						status: 503,
						statusText: 'Service Unavailable',
						headers: { 'content-type': 'text/plain; charset=utf-8' }
					});
				}
			})()
		);
		return;
	}

	// Permintaan non-navigasi ke route bergantung sesi atau dokumen HTML tidak pernah di-cache
	const acceptHeader = request.headers.get('accept') ?? '';
	if (isNetworkOnlyPath(url.pathname) || acceptHeader.includes('text/html')) {
		return;
	}

	// Shell aplikasi (aset build immutable) dan aset statis dilayani cache-first
	if (PRECACHE_SET.has(url.pathname)) {
		event.respondWith(
			(async () => {
				const cache = await caches.open(CACHE_NAME);
				const cached = await cache.match(request);
				if (cached) {
					return cached;
				}

				const response = await fetch(request);
				if (response.ok && response.type === 'basic') {
					await cache.put(request, response.clone());
				}
				return response;
			})()
		);
	}
});
