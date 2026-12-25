import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	calculateDurationBetween,
	calculateElapsedMs,
	calculateImpactStats,
	formatDurationCompact,
	type StatsEntryInput
} from './stats.ts';

describe('calculateImpactStats', () => {
	it('menangani data kosong dengan aman (rata-rata null, hitungan 0)', () => {
		const result = calculateImpactStats([]);
		assert.deepEqual(result, {
			avgWaitMs: null,
			waitSampleCount: 0,
			avgInterviewMs: null,
			interviewSampleCount: 0,
			doneCount: 0,
			skippedCount: 0,
			cancelledCount: 0
		});
	});

	it('menghitung rata-rata waktu tunggu, durasi interview, selesai, dan dilewati dengan akurat', () => {
		const entries: StatsEntryInput[] = [
			{
				// Tunggu 2 mnt (120_000ms), Interview 10 mnt (600_000ms)
				status: 'done',
				checked_in_at: '2026-12-21T09:00:00.000Z',
				called_at: '2026-12-21T09:02:00.000Z',
				started_at: '2026-12-21T09:03:00.000Z',
				finished_at: '2026-12-21T09:13:00.000Z'
			},
			{
				// Tunggu 4 mnt (240_000ms), Interview 6 mnt (360_000ms)
				status: 'done',
				checked_in_at: '2026-12-21T09:00:00.000Z',
				called_at: '2026-12-21T09:04:00.000Z',
				started_at: '2026-12-21T09:05:00.000Z',
				finished_at: '2026-12-21T09:11:00.000Z'
			},
			{
				// Masih waiting: tidak masuk sampel tunggu/interview
				status: 'waiting',
				checked_in_at: '2026-12-21T09:05:00.000Z',
				called_at: null,
				started_at: null,
				finished_at: null
			},
			{
				// Skipped setelah dipanggil (tunggu 6 mnt = 360_000ms)
				status: 'skipped',
				checked_in_at: '2026-12-21T09:00:00.000Z',
				called_at: '2026-12-21T09:06:00.000Z',
				started_at: null,
				finished_at: null
			},
			{
				// Cancelled setelah dipanggil (tunggu 30 mnt) -> WAJIB dikecualikan dari rata-rata!
				status: 'cancelled',
				checked_in_at: '2026-12-21T09:00:00.000Z',
				called_at: '2026-12-21T09:30:00.000Z',
				started_at: null,
				finished_at: '2026-12-21T09:31:00.000Z'
			}
		];

		const stats = calculateImpactStats(entries);
		assert.equal(stats.waitSampleCount, 3);
		assert.equal(stats.avgWaitMs, 240_000); // (120k + 240k + 360k) / 3 = 240k (cancelled dikecualikan)
		assert.equal(stats.interviewSampleCount, 2);
		assert.equal(stats.avgInterviewMs, 480_000); // (600k + 360k) / 2 = 480k (8 mnt)
		assert.equal(stats.doneCount, 2);
		assert.equal(stats.skippedCount, 1);
		assert.equal(stats.cancelledCount, 1);
	});

	it('mengabaikan timestamp yang rusak atau terbalik (end < start)', () => {
		const entries: StatsEntryInput[] = [
			{
				status: 'done',
				checked_in_at: '2026-12-21T09:10:00.000Z',
				called_at: '2026-12-21T09:05:00.000Z', // terbalik -> diabaikan
				started_at: 'invalid-date',
				finished_at: '2026-12-21T09:20:00.000Z'
			}
		];

		const stats = calculateImpactStats(entries);
		assert.equal(stats.avgWaitMs, null);
		assert.equal(stats.waitSampleCount, 0);
		assert.equal(stats.avgInterviewMs, null);
		assert.equal(stats.interviewSampleCount, 0);
		assert.equal(stats.doneCount, 1);
	});
});

describe('formatDurationCompact & elapsed helpers', () => {
	it('memformat durasi ke teks Indonesia yang ringkas', () => {
		assert.equal(formatDurationCompact(null), '—');
		assert.equal(formatDurationCompact(-100), '—');
		assert.equal(formatDurationCompact(0), '0 dtk');
		assert.equal(formatDurationCompact(45_000), '45 dtk');
		assert.equal(formatDurationCompact(60_000), '1 mnt');
		assert.equal(formatDurationCompact(195_000), '3 mnt 15 dtk');
		assert.equal(formatDurationCompact(3_600_000), '1 jam');
		assert.equal(formatDurationCompact(4_500_000), '1 jam 15 mnt');
	});

	it('calculateElapsedMs tidak pernah negatif dan calculateDurationBetween memeriksa urutan', () => {
		const start = '2026-12-21T09:00:00.000Z';
		const earlier = Date.parse('2026-12-21T08:59:55.000Z');
		const later = Date.parse('2026-12-21T09:02:30.000Z');

		assert.equal(calculateElapsedMs(start, earlier), 0);
		assert.equal(calculateElapsedMs(start, later), 150_000);
		assert.equal(calculateElapsedMs(null, later), null);
		assert.equal(calculateDurationBetween(start, '2026-12-21T09:01:00.000Z'), 60_000);
		assert.equal(calculateDurationBetween(start, '2026-12-21T08:59:00.000Z'), null);
	});
});
