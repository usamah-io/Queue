import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createServerTiming } from './timing.ts';

describe('createServerTiming', () => {
	it('mencatat durasi, jumlah panggilan Supabase, dan membentuk header Server-Timing yang valid', async () => {
		const timing = createServerTiming();
		timing.record('auth', 1.24, 'getClaims');
		timing.addSupabaseCalls(2);
		const value = await timing.measure('db_dashboard', '2 queries (1 wave)', async () => 'ok');

		assert.equal(value, 'ok');
		assert.equal(timing.getSupabaseCalls(), 2);

		const header = timing.formatHeader(45.67);
		assert.match(header, /auth;dur=1\.2;desc="getClaims"/);
		assert.match(header, /db_dashboard;dur=\d+\.\d;desc="2 queries \(1 wave\)"/);
		assert.match(header, /sb_calls;desc="2 calls"/);
		assert.match(header, /total;dur=45\.7/);
	});

	it('membersihkan karakter tidak valid pada nama metrik dan deskripsi', () => {
		const timing = createServerTiming();
		timing.record('db/events', 12, 'query "quoted"; bad');
		const header = timing.formatHeader();
		assert.equal(header, 'db_events;dur=12.0;desc="query  quoted   bad"');
	});
});
