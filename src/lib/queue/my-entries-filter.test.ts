import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	COMPLETED_ENTRY_RETENTION_DAYS,
	canClearQueueHistoryEntry,
	canManuallyHideQueueEntry,
	filterMyQueueEntries,
	getClearableHistoryEntryIds,
	getHiddenEntriesStorageKey,
	isActiveQueueStatus,
	readHiddenEntryIds,
	saveHiddenEntryIds,
	type FilterableMyQueueEntry,
	type SimpleStorageLike
} from './my-entries-filter.ts';

const NOW = Date.parse('2026-12-25T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function isoAgo(msAgo: number): string {
	return new Date(NOW - msAgo).toISOString();
}

describe('filterMyQueueEntries', () => {
	it('memiliki konstanta retensi default 1 hari (24 jam)', () => {
		assert.equal(COMPLETED_ENTRY_RETENTION_DAYS, 1);
	});

	it('mengenali hanya waiting, called, dan in_progress sebagai status aktif', () => {
		assert.equal(isActiveQueueStatus('waiting'), true);
		assert.equal(isActiveQueueStatus('called'), true);
		assert.equal(isActiveQueueStatus('in_progress'), true);
		assert.equal(isActiveQueueStatus('done'), false);
		assert.equal(isActiveQueueStatus('skipped'), false);
		assert.equal(isActiveQueueStatus('cancelled'), false);
	});

	it('selalu menampilkan entri aktif (waiting, called, in_progress) meski lama, ada hiddenByParticipantAt, atau ada di hiddenIds', () => {
		const entries: FilterableMyQueueEntry[] = [
			{
				id: 'w1',
				status: 'waiting',
				checkedInAt: isoAgo(30 * DAY_MS),
				hiddenByParticipantAt: isoAgo(HOUR_MS)
			},
			{
				id: 'c1',
				status: 'called',
				checkedInAt: isoAgo(20 * DAY_MS),
				calledAt: isoAgo(19 * DAY_MS),
				hiddenByParticipantAt: isoAgo(HOUR_MS)
			},
			{
				id: 'p1',
				status: 'in_progress',
				checkedInAt: isoAgo(15 * DAY_MS),
				hiddenByParticipantAt: isoAgo(HOUR_MS)
			}
		];

		const res = filterMyQueueEntries(entries, {
			nowMs: NOW,
			hiddenIds: ['w1', 'c1', 'p1']
		});

		assert.deepEqual(
			res.visibleEntries.map((e) => e.id),
			['w1', 'c1', 'p1']
		);
		assert.equal(res.clearableVisibleCount, 0);
		assert.equal(res.hiddenInDatabaseCount, 0);
		assert.equal(res.hiddenByRetentionCount, 0);
		assert.equal(res.hiddenManuallyCount, 0);
	});

	it('menampilkan entri done dalam 24 jam sejak finishedAt dan menyembunyikan yang lewat 24 jam', () => {
		const entries: FilterableMyQueueEntry[] = [
			{
				id: 'done-recent',
				status: 'done',
				checkedInAt: isoAgo(3 * DAY_MS),
				finishedAt: isoAgo(6 * HOUR_MS)
			},
			{
				id: 'done-exact-24h',
				status: 'done',
				checkedInAt: isoAgo(2 * DAY_MS),
				finishedAt: isoAgo(DAY_MS)
			},
			{
				id: 'done-expired',
				status: 'done',
				checkedInAt: isoAgo(2 * DAY_MS),
				finishedAt: isoAgo(DAY_MS + 1000)
			}
		];

		const res = filterMyQueueEntries(entries, { nowMs: NOW });

		assert.deepEqual(
			res.visibleEntries.map((e) => e.id),
			['done-recent', 'done-exact-24h']
		);
		assert.equal(res.clearableVisibleCount, 2);
		assert.equal(res.hiddenByRetentionCount, 1);
	});

	it('menyaring entri skipped memakai finishedAt atau fallback calledAt/checkedInAt dan syarat clearable sesuai status acara', () => {
		const entries: FilterableMyQueueEntry[] = [
			{
				id: 'skip-open-recent',
				status: 'skipped',
				eventStatus: 'open',
				checkedInAt: isoAgo(4 * HOUR_MS),
				calledAt: isoAgo(3 * HOUR_MS),
				finishedAt: null
			},
			{
				id: 'skip-closed-recent',
				status: 'skipped',
				eventStatus: 'closed',
				checkedInAt: isoAgo(5 * HOUR_MS),
				calledAt: isoAgo(4 * HOUR_MS),
				finishedAt: null
			},
			{
				id: 'skip-expired',
				status: 'skipped',
				eventStatus: 'open',
				checkedInAt: isoAgo(2 * DAY_MS),
				calledAt: isoAgo(2 * DAY_MS),
				finishedAt: null
			}
		];

		const res = filterMyQueueEntries(entries, { nowMs: NOW });

		assert.deepEqual(
			res.visibleEntries.map((e) => e.id),
			['skip-open-recent', 'skip-closed-recent']
		);
		// Hanya skip pada acara closed yang boleh dibersihkan manual
		assert.equal(res.clearableVisibleCount, 1);
		assert.equal(res.hiddenByRetentionCount, 1);
	});

	it('menyembunyikan entri riwayat secara permanen bila hiddenByParticipantAt terisi dan menampilkan lagi bila di-reset null (re-check-in)', () => {
		const archivedEntry: FilterableMyQueueEntry = {
			id: 'cancel-1',
			status: 'cancelled',
			checkedInAt: isoAgo(2 * HOUR_MS),
			finishedAt: isoAgo(HOUR_MS),
			hiddenByParticipantAt: isoAgo(30 * 60 * 1000)
		};

		const doneVisible: FilterableMyQueueEntry = {
			id: 'done-1',
			status: 'done',
			checkedInAt: isoAgo(3 * HOUR_MS),
			finishedAt: isoAgo(HOUR_MS),
			hiddenByParticipantAt: null
		};

		const beforeReCheckIn = filterMyQueueEntries([archivedEntry, doneVisible], { nowMs: NOW });
		assert.deepEqual(
			beforeReCheckIn.visibleEntries.map((e) => e.id),
			['done-1']
		);
		assert.equal(beforeReCheckIn.hiddenInDatabaseCount, 1);
		assert.equal(beforeReCheckIn.clearableVisibleCount, 1);

		// Simulasi setelah peserta check-in ulang dari cancelled -> waiting & hiddenByParticipantAt di-reset null
		const reactivatedEntry: FilterableMyQueueEntry = {
			...archivedEntry,
			status: 'waiting',
			checkedInAt: isoAgo(1000),
			finishedAt: null,
			hiddenByParticipantAt: null
		};
		const afterReCheckIn = filterMyQueueEntries([reactivatedEntry, doneVisible], { nowMs: NOW });
		assert.deepEqual(
			afterReCheckIn.visibleEntries.map((e) => e.id),
			['cancel-1', 'done-1']
		);
		assert.equal(afterReCheckIn.hiddenInDatabaseCount, 0);
		assert.equal(afterReCheckIn.clearableVisibleCount, 1);
	});

	it('menghitung kelayakan pembersihan (canClearQueueHistoryEntry & getClearableHistoryEntryIds) dengan akurat', () => {
		assert.equal(canClearQueueHistoryEntry('done', 'open'), true);
		assert.equal(canClearQueueHistoryEntry('cancelled', 'open'), true);
		assert.equal(canClearQueueHistoryEntry('skipped', 'closed'), true);
		assert.equal(canClearQueueHistoryEntry('skipped', 'open'), false);
		assert.equal(canClearQueueHistoryEntry('waiting', 'open'), false);
		assert.equal(canClearQueueHistoryEntry('called', 'open'), false);
		assert.equal(canClearQueueHistoryEntry('in_progress', 'open'), false);
		assert.equal(canManuallyHideQueueEntry('done'), true);
		assert.equal(canManuallyHideQueueEntry('cancelled'), true);

		const entries: FilterableMyQueueEntry[] = [
			{ id: 'w', status: 'waiting', eventStatus: 'open', checkedInAt: isoAgo(HOUR_MS) },
			{ id: 'd', status: 'done', eventStatus: 'open', checkedInAt: isoAgo(HOUR_MS), finishedAt: isoAgo(HOUR_MS) },
			{ id: 'c', status: 'cancelled', eventStatus: 'open', checkedInAt: isoAgo(HOUR_MS), finishedAt: isoAgo(HOUR_MS) },
			{ id: 'so', status: 'skipped', eventStatus: 'open', checkedInAt: isoAgo(HOUR_MS) },
			{ id: 'sc', status: 'skipped', eventStatus: 'closed', checkedInAt: isoAgo(HOUR_MS) },
			{
				id: 'already-cleared',
				status: 'done',
				eventStatus: 'open',
				checkedInAt: isoAgo(HOUR_MS),
				finishedAt: isoAgo(HOUR_MS),
				hiddenByParticipantAt: isoAgo(1000)
			}
		];

		assert.deepEqual(getClearableHistoryEntryIds(entries), ['d', 'c', 'sc']);
	});

	it('tetap mendukung hiddenIds lokal dan isolasi penyimpanan per ID pengguna', () => {
		const entries: FilterableMyQueueEntry[] = [
			{ id: 'done-1', status: 'done', checkedInAt: isoAgo(HOUR_MS), finishedAt: isoAgo(HOUR_MS) },
			{ id: 'done-2', status: 'done', checkedInAt: isoAgo(HOUR_MS), finishedAt: isoAgo(HOUR_MS) }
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
