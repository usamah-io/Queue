import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeSiteUrl, resolveJoinUrl } from './site-url.ts';

describe('normalizeSiteUrl & resolveJoinUrl', () => {
	it('memakai PUBLIC_SITE_URL saat valid dan menghapus trailing slash', () => {
		assert.equal(normalizeSiteUrl('https://queue.vercel.app/'), 'https://queue.vercel.app');
		assert.equal(
			resolveJoinUrl('k7m9p2', 'https://queue.vercel.app/', 'http://localhost:5173'),
			'https://queue.vercel.app/e/K7M9P2'
		);
	});

	it('fallback ke origin saat ini ketika PUBLIC_SITE_URL kosong atau tidak valid', () => {
		assert.equal(
			resolveJoinUrl('K7M9P2', undefined, 'http://localhost:5173'),
			'http://localhost:5173/e/K7M9P2'
		);
		assert.equal(
			resolveJoinUrl('K7M9P2', 'not-a-url', 'https://preview.vercel.app'),
			'https://preview.vercel.app/e/K7M9P2'
		);
		assert.equal(normalizeSiteUrl('javascript:alert(1)'), null);
	});

	it('fallback ke path relatif ketika keduanya kosong', () => {
		assert.equal(resolveJoinUrl('K7M9P2', '', ''), '/e/K7M9P2');
	});
});
