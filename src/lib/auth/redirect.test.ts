import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	buildAuthCallbackUrl,
	buildLoginErrorPath,
	getOAuthCallbackForwardPath,
	sanitizeRedirectPath
} from './redirect.ts';

describe('sanitizeRedirectPath', () => {
	it('menerima path internal yang valid termasuk /e/<code>, query, dan hash', () => {
		assert.equal(sanitizeRedirectPath('/e/K7M9P2'), '/e/K7M9P2');
		assert.equal(sanitizeRedirectPath('/e/K7M9P2?ref=qr'), '/e/K7M9P2?ref=qr');
		assert.equal(sanitizeRedirectPath('/dashboard'), '/dashboard');
		assert.equal(sanitizeRedirectPath('/dashboard#antrian-saya'), '/dashboard#antrian-saya');
		assert.equal(sanitizeRedirectPath('/events/123e4567-e89b-12d3-a456-426614174000'), '/events/123e4567-e89b-12d3-a456-426614174000');
		assert.equal(sanitizeRedirectPath('  /e/ABC123  '), '/e/ABC123');
		assert.equal(sanitizeRedirectPath('/'), '/');
	});

	it('mengembalikan fallback untuk input kosong atau tidak terdefinisi', () => {
		assert.equal(sanitizeRedirectPath(null), '/dashboard');
		assert.equal(sanitizeRedirectPath(undefined), '/dashboard');
		assert.equal(sanitizeRedirectPath(''), '/dashboard');
		assert.equal(sanitizeRedirectPath('   '), '/dashboard');
		assert.equal(sanitizeRedirectPath('', '/custom'), '/custom');
	});

	it('menolak URL eksternal lengkap dan skema berbahaya', () => {
		assert.equal(sanitizeRedirectPath('https://evil.example/phish'), '/dashboard');
		assert.equal(sanitizeRedirectPath('http://evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('HTTP://EVIL.EXAMPLE/e/ABC123'), '/dashboard');
		assert.equal(sanitizeRedirectPath('javascript:alert(1)'), '/dashboard');
		assert.equal(sanitizeRedirectPath('data:text/html,<script>alert(1)</script>'), '/dashboard');
		assert.equal(sanitizeRedirectPath('evil.example/e/ABC123'), '/dashboard');
	});

	it('menolak protocol-relative URL (//) dan backslash bypass (/\\)', () => {
		assert.equal(sanitizeRedirectPath('//evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('//evil.example/e/K7M9P2'), '/dashboard');
		assert.equal(sanitizeRedirectPath('///evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('/\\evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('/\\/evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('/e/K7M9P2\\@evil.example'), '/dashboard');
	});

	it('menolak karakter kontrol seperti tab, newline, atau null byte', () => {
		assert.equal(sanitizeRedirectPath('/\t/evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('/\n/evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('/\r/evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('/e/K7M9P2\r\nLocation: https://evil.example'), '/dashboard');
		assert.equal(sanitizeRedirectPath('/e/K7M9P2\u0000'), '/dashboard');
	});
});

describe('buildAuthCallbackUrl', () => {
	it('menyertakan ?next= untuk path internal selain /dashboard', () => {
		assert.equal(
			buildAuthCallbackUrl('https://queue.vercel.app', '/e/K7M9P2'),
			'https://queue.vercel.app/auth/callback?next=%2Fe%2FK7M9P2'
		);
	});

	it('tidak menambahkan ?next= untuk target default atau input open-redirect', () => {
		assert.equal(
			buildAuthCallbackUrl('https://queue.vercel.app', '/dashboard'),
			'https://queue.vercel.app/auth/callback'
		);
		assert.equal(
			buildAuthCallbackUrl('https://queue.vercel.app', 'https://evil.example'),
			'https://queue.vercel.app/auth/callback'
		);
		assert.equal(
			buildAuthCallbackUrl('https://queue.vercel.app', '//evil.example'),
			'https://queue.vercel.app/auth/callback'
		);
	});
});

describe('getOAuthCallbackForwardPath', () => {
	it('meneruskan parameter ?code= dan seluruh query ke /auth/callback', () => {
		assert.equal(
			getOAuthCallbackForwardPath(new URL('https://queue.vercel.app/?code=abc123')),
			'/auth/callback?code=abc123'
		);
		assert.equal(
			getOAuthCallbackForwardPath(
				new URL('https://queue.vercel.app/?code=abc123&next=%2Fe%2FK7M9P2')
			),
			'/auth/callback?code=abc123&next=%2Fe%2FK7M9P2'
		);
		assert.equal(
			getOAuthCallbackForwardPath(new URL('https://queue.vercel.app/?code=')),
			'/auth/callback?code='
		);
	});

	it('meneruskan error OAuth nyasar dari penyedia ke /auth/callback', () => {
		assert.equal(
			getOAuthCallbackForwardPath(
				new URL('https://queue.vercel.app/?error=access_denied&error_code=401')
			),
			'/auth/callback?error=access_denied&error_code=401'
		);
	});

	it('mengembalikan null untuk kunjungan normal ke beranda', () => {
		assert.equal(getOAuthCallbackForwardPath(new URL('https://queue.vercel.app/')), null);
		assert.equal(getOAuthCallbackForwardPath(new URL('https://queue.vercel.app/?ref=qr')), null);
	});
});

describe('buildLoginErrorPath', () => {
	it('menyertakan kode error dan mempertahankan next internal yang aman', () => {
		assert.equal(
			buildLoginErrorPath('auth_callback_failed', '/e/K7M9P2'),
			'/login?error=auth_callback_failed&next=%2Fe%2FK7M9P2'
		);
		assert.equal(
			buildLoginErrorPath('auth_callback_failed', '/dashboard'),
			'/login?error=auth_callback_failed'
		);
		assert.equal(
			buildLoginErrorPath('auth_callback_failed', 'https://evil.example'),
			'/login?error=auth_callback_failed'
		);
	});
});
