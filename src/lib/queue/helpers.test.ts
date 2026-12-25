import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { QueueEntryRow } from '#lib/types/database.ts';
import {
	countWaitingAhead,
	isSafeGoogleMeetUrl,
	summarizeQueueEntries,
	upsertQueueEntry
} from './helpers.ts';

function makeEntry(overrides: Partial<QueueEntryRow>): QueueEntryRow {
	return {
		id: 'entry-1',
		event_id: 'event-1',
		user_id: 'user-1',
		number: 1,
		display_name: 'Budi S.',
		status: 'waiting',
		room_id: null,
		checked_in_at: '2026-12-20T09:00:00Z',
		called_at: null,
		started_at: null,
		finished_at: null,
		...overrides
	};
}

describe('queue helpers', () => {
	it('countWaitingAhead hanya menghitung entri waiting dengan nomor lebih kecil', () => {
		const entries: QueueEntryRow[] = [
			makeEntry({ id: 'e1', number: 1, status: 'done' }),
			makeEntry({ id: 'e2', number: 2, status: 'called' }),
			makeEntry({ id: 'e3', number: 3, status: 'waiting' }),
			makeEntry({ id: 'e4', number: 4, status: 'skipped' }),
			makeEntry({ id: 'e4b', number: 4, status: 'cancelled' }),
			makeEntry({ id: 'e5', number: 5, status: 'waiting' }),
			makeEntry({ id: 'e6', number: 6, status: 'waiting' }),
			makeEntry({ id: 'e7', number: 7, status: 'waiting' })
		];

		assert.equal(countWaitingAhead(entries, 6), 2);
		assert.equal(countWaitingAhead(entries, 3), 0);
	});

	it('upsertQueueEntry menyisipkan & memperbarui sambil menjaga urutan nomor', () => {
		const initial = [
			makeEntry({ id: 'e3', number: 3, status: 'waiting' }),
			makeEntry({ id: 'e1', number: 1, status: 'waiting' })
		];

		const inserted = upsertQueueEntry(initial, makeEntry({ id: 'e2', number: 2, status: 'called' }));
		assert.deepEqual(
			inserted.map((e) => e.number),
			[1, 2, 3]
		);

		const updated = upsertQueueEntry(
			inserted,
			makeEntry({ id: 'e2', number: 2, status: 'in_progress' })
		);
		assert.equal(updated.find((e) => e.id === 'e2')?.status, 'in_progress');
	});

	it('summarizeQueueEntries menghitung tiap status dengan tepat', () => {
		const summary = summarizeQueueEntries([
			makeEntry({ id: '1', number: 1, status: 'waiting' }),
			makeEntry({ id: '2', number: 2, status: 'waiting' }),
			makeEntry({ id: '3', number: 3, status: 'called' }),
			makeEntry({ id: '4', number: 4, status: 'in_progress' }),
			makeEntry({ id: '5', number: 5, status: 'done' }),
			makeEntry({ id: '6', number: 6, status: 'skipped' }),
			makeEntry({ id: '7', number: 7, status: 'cancelled' })
		]);

		assert.deepEqual(summary, {
			total: 7,
			waiting: 2,
			called: 1,
			in_progress: 1,
			done: 1,
			skipped: 1,
			cancelled: 1
		});
	});

	it('isSafeGoogleMeetUrl hanya menerima tautan https://meet.google.com/ yang valid', () => {
		assert.equal(isSafeGoogleMeetUrl('https://meet.google.com/abc-defg-hij'), true);
		assert.equal(isSafeGoogleMeetUrl('https://meet.google.com/abc-defg-hij?authuser=0'), true);
		assert.equal(isSafeGoogleMeetUrl('http://meet.google.com/abc-defg-hij'), false);
		assert.equal(isSafeGoogleMeetUrl('https://evil.example/meet.google.com/abc'), false);
		assert.equal(isSafeGoogleMeetUrl('javascript:alert(1)'), false);
		assert.equal(isSafeGoogleMeetUrl('https://meet.google.com/'), false);
	});
});
