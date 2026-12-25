import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	SESSION_COOKIE_MAX_AGE_SECONDS,
	getBrowserCookieOptions,
	isSecureOrigin,
	isSessionSensitivePathname,
	normalizeServerCookieOptions
} from './cookies.ts';

describe('isSecureOrigin', () => {
	it('mengembalikan true untuk URL HTTPS atau header x-forwarded-proto https', () => {
		assert.equal(isSecureOrigin(new URL('https://queueku.vercel.app/dashboard')), true);
		assert.equal(isSecureOrigin(new URL('http://queueku.vercel.app/'), 'https'), true);
		assert.equal(isSecureOrigin(new URL('http://queueku.vercel.app/'), 'https, http'), true);
	});

	it('mengembalikan false untuk pengembangan lokal HTTP', () => {
		assert.equal(isSecureOrigin(new URL('http://localhost:5173/')), false);
		assert.equal(isSecureOrigin(new URL('http://127.0.0.1:5173/'), 'http'), false);
	});
});

describe('normalizeServerCookieOptions', () => {
	it('memastikan cookie sesi persisten (bukan session cookie), path /, sameSite lax, secure di produksi, dan httpOnly false sesuai @supabase/ssr', () => {
		const opts = normalizeServerCookieOptions(undefined, 'token-value', true);
		assert.equal(opts.path, '/');
		assert.equal(opts.sameSite, 'lax');
		assert.equal(opts.httpOnly, false);
		assert.equal(opts.secure, true);
		assert.equal(opts.maxAge, SESSION_COOKIE_MAX_AGE_SECONDS);
	});

	it('menjaga maxAge bawaan dari @supabase/ssr dan mematikan secure di localhost HTTP', () => {
		const opts = normalizeServerCookieOptions(
			{ path: '/auth', maxAge: 34560000, httpOnly: false, sameSite: 'lax' },
			'token-value',
			false
		);
		assert.equal(opts.path, '/');
		assert.equal(opts.maxAge, 34560000);
		assert.equal(opts.httpOnly, false);
		assert.equal(opts.secure, false);
		assert.equal(opts.sameSite, 'lax');
	});

	it('mempertahankan maxAge 0 saat menghapus cookie (signOut / bersih-bersih chunk)', () => {
		const byMaxAge = normalizeServerCookieOptions({ maxAge: 0 }, 'old', true);
		assert.equal(byMaxAge.maxAge, 0);
		assert.equal(byMaxAge.path, '/');

		const byEmptyValue = normalizeServerCookieOptions({}, '', true);
		assert.equal(byEmptyValue.maxAge, 0);
	});

	it('tidak menimpa expires jika sudah diberikan secara eksplisit', () => {
		const expires = new Date('2027-01-01T00:00:00Z');
		const opts = normalizeServerCookieOptions({ expires }, 'token-value', true);
		assert.equal(opts.expires, expires);
		assert.equal(opts.maxAge, undefined);
	});
});

describe('getBrowserCookieOptions', () => {
	it('menyetel secure true hanya untuk https serta maxAge persisten 400 hari', () => {
		assert.deepEqual(getBrowserCookieOptions('https:'), {
			path: '/',
			sameSite: 'lax',
			secure: true,
			maxAge: SESSION_COOKIE_MAX_AGE_SECONDS
		});
		assert.deepEqual(getBrowserCookieOptions('http:'), {
			path: '/',
			sameSite: 'lax',
			secure: false,
			maxAge: SESSION_COOKIE_MAX_AGE_SECONDS
		});
	});
});

describe('isSessionSensitivePathname', () => {
	it('menandai halaman aplikasi dan endpoint auth/api sebagai sensitif sesi', () => {
		assert.equal(isSessionSensitivePathname('/'), true);
		assert.equal(isSessionSensitivePathname('/dashboard'), true);
		assert.equal(isSessionSensitivePathname('/login'), true);
		assert.equal(isSessionSensitivePathname('/auth/callback'), true);
		assert.equal(isSessionSensitivePathname('/api/health'), true);
		assert.equal(isSessionSensitivePathname('/e/ABC123'), true);
		assert.equal(isSessionSensitivePathname('/events/123'), true);
	});

	it('tidak menandai aset statis & immutable sebagai sensitif sesi', () => {
		assert.equal(isSessionSensitivePathname('/_app/immutable/entry/app.js'), false);
		assert.equal(isSessionSensitivePathname('/icons/icon-192.png'), false);
		assert.equal(isSessionSensitivePathname('/manifest.webmanifest'), false);
		assert.equal(isSessionSensitivePathname('/service-worker.js'), false);
		assert.equal(isSessionSensitivePathname('/offline.html'), false);
		assert.equal(isSessionSensitivePathname('/favicon.svg'), false);
	});
});
