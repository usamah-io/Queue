import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	COMPLETED_ENTRY_RETENTION_DAYS,
	canManuallyHideQueueEntry,
	filterMyQueueEntries,
	getHiddenEntriesStorageKey,
	readHiddenEntryIds,
	saveHiddenEntryIds,
	type FilterableMyQueueEntry,
	type SimpleStorageLike
} from './my-entries-filter.ts';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function isoAgo(msAgo: number): string {
	return new Date(NOW - msAgo).toISOString();
}

describe('filterMyQueueEntries', () => {
	it('memiliki konstanta retensi default 7 hari', () => {
		assert.equal(COMPLETED_ENTRY_RETENTION_DAYS, 7);
	});

	it('selalu menampilkan entri aktif (waiting, called, in_progress) meski lama atau ada di hiddenIds', () => {
		const entries: FilterableMyQueueEntry[] = [
			{ id: 'w1', status: 'waiting', checkedInAt: isoAgo(30 * DAY_MS) },
			{ id: 'c1', status: 'called', checkedInAt: isoAgo(20 * DAY_MS), calledAt: isoAgo(19 * DAY_MS) },
			{ id: 'p1', status: 'in_progress', checkedInAt: isoAgo(15 * DAY_MS) }
		];

		const res = filterMyQueueEntries(entries, {
			nowMs: NOW,
			hiddenIds: ['w1', 'c1', 'p1']
		});

		assert.deepEqual(
			res.visibleEntries.map((e) => e.id),
			['w1', 'c1', 'p1']
		);
		assert.equal(res.hiddenByRetentionCount, 0);
		assert.equal(res.hiddenManuallyCount, 0);
	});

	it('menampilkan entri done dalam 7 hari sejak finishedAt dan menyembunyikan yang lewat 7 hari', () => {
		const entries: FilterableMyQueueEntry[] = [
			{
				id: 'done-recent',
				status: 'done',
				checkedInAt: isoAgo(10 * DAY_MS),
				finishedAt: isoAgo(3 * DAY_MS)
			},
			{
				id: 'done-exact-7d',
				status: 'done',
				checkedInAt: isoAgo(8 * DAY_MS),
				finishedAt: isoAgo(7 * DAY_MS)
			},
			{
				id: 'done-expired',
				status: 'done',
				checkedInAt: isoAgo(9 * DAY_MS),
				finishedAt: isoAgo(7 * DAY_MS + 1000)
			}
		];

		const res = filterMyQueueEntries(entries, { nowMs: NOW });

		assert.deepEqual(
			res.visibleEntries.map((e) => e.id),
			['done-recent', 'done-exact-7d']
		);
		assert.equal(res.hiddenByRetentionCount, 1);
	});

	it('menyaring entri skipped memakai finishedAt atau fallback calledAt/checkedInAt', () => {
		const entries: FilterableMyQueueEntry[] = [
			{
				id: 'skip-recent',
				status: 'skipped',
				checkedInAt: isoAgo(2 * DAY_MS),
				calledAt: isoAgo(2 * DAY_MS),
				finishedAt: null
			},
			{
				id: 'skip-expired',
				status: 'skipped',
				checkedInAt: isoAgo(8 * DAY_MS),
				calledAt: isoAgo(8 * DAY_MS),
				finishedAt: null
			}
		];

		const res = filterMyQueueEntries(entries, { nowMs: NOW });

		assert.deepEqual(
			res.visibleEntries.map((e) => e.id),
			['skip-recent']
		);
		assert.equal(res.hiddenByRetentionCount, 1);
	});

	it('menyembunyikan entri selesai yang ditandai di hiddenIds per pengguna', () => {
		const entries: FilterableMyQueueEntry[] = [
			{ id: 'done-1', status: 'done', checkedInAt: isoAgo(DAY_MS), finishedAt: isoAgo(DAY_MS) },
			{ id: 'done-2', status: 'done', checkedInAt: isoAgo(DAY_MS), finishedAt: isoAgo(DAY_MS) }
		];

		const res = filterMyQueueEntries(entries, {
			nowMs: NOW,
			hiddenIds: new Set(['done-1'])
		});

		assert.deepEqual(
			res.visibleEntries.map((e) => e.id),
			['done-2']
		);
		assert.equal(res.hiddenManuallyCount, 1);
		assert.equal(canManuallyHideQueueEntry('done'), true);
		assert.equal(canManuallyHideQueueEntry('cancelled'), true);
		assert.equal(canManuallyHideQueueEntry('waiting'), false);
	});

	it('menyaring entri cancelled seperti riwayat 7 hari dan dapat disembunyikan manual', () => {
		const entries: FilterableMyQueueEntry[] = [
			{
				id: 'cancel-recent',
				status: 'cancelled',
				checkedInAt: isoAgo(DAY_MS),
				finishedAt: isoAgo(DAY_MS)
			},
			{
				id: 'cancel-expired',
				status: 'cancelled',
				checkedInAt: isoAgo(9 * DAY_MS),
				finishedAt: isoAgo(8 * DAY_MS)
			}
		];

		const res = filterMyQueueEntries(entries, { nowMs: NOW });
		assert.deepEqual(
			res.visibleEntries.map((e) => e.id),
			['cancel-recent']
		);
		assert.equal(res.hiddenByRetentionCount, 1);
	});

	it('menyimpan dan membaca daftar ID tersembunyi terisolasi per ID pengguna', () => {
		const store = new Map<string, string>();
		const mockStorage: SimpleStorageLike = {
			getItem: (key) => store.get(key) ?? null,
			setItem: (key, value) => {
				store.set(key, value);
			}
		};

		saveHiddenEntryIds(mockStorage, 'user-a', ['e1', 'e2', 'e1']);
		saveHiddenEntryIds(mockStorage, 'user-b', ['e9']);

		assert.notEqual(getHiddenEntriesStorageKey('user-a'), getHiddenEntriesStorageKey('user-b'));
		assert.deepEqual(readHiddenEntryIds(mockStorage, 'user-a'), ['e1', 'e2']);
		assert.deepEqual(readHiddenEntryIds(mockStorage, 'user-b'), ['e9']);
		assert.deepEqual(readHiddenEntryIds(mockStorage, 'user-c'), []);
	});
});
