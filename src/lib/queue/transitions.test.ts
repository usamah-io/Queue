import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	canParticipantCancelStatus,
	canStaffTransitionStatus,
	isEligibleForCallNext,
	resolveCheckInResult
} from './transitions.ts';

describe('aturan transisi status antrian (termasuk cancelled)', () => {
	it('mengizinkan hanya transisi staf yang sah dan menolak transisi dari/ke cancelled', () => {
		assert.equal(canStaffTransitionStatus('waiting', 'called'), true);
		assert.equal(canStaffTransitionStatus('waiting', 'skipped'), true);
		assert.equal(canStaffTransitionStatus('called', 'in_progress'), true);
		assert.equal(canStaffTransitionStatus('called', 'skipped'), true);
		assert.equal(canStaffTransitionStatus('in_progress', 'done'), true);
		assert.equal(canStaffTransitionStatus('skipped', 'waiting'), true);

		// Staf tidak boleh membatalkan atau mengaktifkan entri cancelled lewat set_entry_status
		assert.equal(canStaffTransitionStatus('waiting', 'cancelled'), false);
		assert.equal(canStaffTransitionStatus('called', 'cancelled'), false);
		assert.equal(canStaffTransitionStatus('cancelled', 'waiting'), false);
		assert.equal(canStaffTransitionStatus('cancelled', 'called'), false);
		assert.equal(canStaffTransitionStatus('done', 'waiting'), false);
		assert.equal(canStaffTransitionStatus('in_progress', 'skipped'), false);
	});

	it('mengizinkan peserta membatalkan hanya saat status waiting atau called', () => {
		assert.equal(canParticipantCancelStatus('waiting'), true);
		assert.equal(canParticipantCancelStatus('called'), true);
		assert.equal(canParticipantCancelStatus('in_progress'), false);
		assert.equal(canParticipantCancelStatus('done'), false);
		assert.equal(canParticipantCancelStatus('skipped'), false);
		assert.equal(canParticipantCancelStatus('cancelled'), false);
	});

	it('call_next hanya memilih waiting dan mengabaikan cancelled', () => {
		assert.equal(isEligibleForCallNext('waiting'), true);
		assert.equal(isEligibleForCallNext('cancelled'), false);
		assert.equal(isEligibleForCallNext('called'), false);
		assert.equal(isEligibleForCallNext('skipped'), false);
		assert.equal(isEligibleForCallNext('in_progress'), false);
		assert.equal(isEligibleForCallNext('done'), false);
	});
});

describe('resolveCheckInResult (logika nomor ulang setelah batal)', () => {
	const nowIso = '2026-12-25T09:00:00.000Z';

	it('memberi nomor max+1 untuk peserta baru', () => {
		const res = resolveCheckInResult(null, [1, 2, 3], nowIso);
		assert.equal(res.mode, 'new_entry');
		assert.equal(res.number, 4);
		assert.equal(res.status, 'waiting');
		assert.equal(res.checked_in_at, nowIso);
	});

	it('memberi nomor BARU di belakang (max+1), checked_in_at baru, dan reset hidden_by_participant_at saat check-in lagi setelah cancelled', () => {
		const cancelledEntry = {
			number: 2,
			status: 'cancelled' as const,
			checked_in_at: '2026-12-25T08:00:00.000Z',
			room_id: 'room-1',
			called_at: '2026-12-25T08:15:00.000Z',
			started_at: null,
			finished_at: '2026-12-25T08:16:00.000Z',
			hidden_by_participant_at: '2026-12-25T08:20:00.000Z'
		};

		const res = resolveCheckInResult(cancelledEntry, [1, 2, 3, 4], nowIso);
		assert.equal(res.mode, 're_check_in');
		assert.equal(res.number, 5);
		assert.equal(res.status, 'waiting');
		assert.equal(res.checked_in_at, nowIso);
		assert.equal(res.room_id, null);
		assert.equal(res.called_at, null);
		assert.equal(res.started_at, null);
		assert.equal(res.finished_at, null);
		assert.equal(res.hidden_by_participant_at, null);
	});

	it('tetap memberi nomor baru (max+1) walau peserta yang batal adalah satu-satunya entri di acara', () => {
		const onlyCancelled = {
			number: 1,
			status: 'cancelled' as const,
			checked_in_at: '2026-12-25T08:00:00.000Z',
			room_id: null,
			called_at: null,
			started_at: null,
			finished_at: '2026-12-25T08:05:00.000Z'
		};

		const res = resolveCheckInResult(onlyCancelled, [1], nowIso);
		assert.equal(res.mode, 're_check_in');
		assert.equal(res.number, 2);
	});

	it('mengembalikan entri lama tanpa mengubah nomor untuk status non-cancelled (mencegah check-in ganda)', () => {
		for (const status of ['waiting', 'called', 'in_progress', 'done', 'skipped'] as const) {
			const existing = {
				number: 3,
				status,
				checked_in_at: '2026-12-25T08:10:00.000Z',
				room_id: 'room-a',
				called_at: '2026-12-25T08:20:00.000Z',
				started_at: null,
				finished_at: null
			};

			const res = resolveCheckInResult(existing, [1, 2, 3, 4], nowIso);
			assert.equal(res.mode, 'existing_entry');
			assert.equal(res.number, 3);
			assert.equal(res.status, status);
			assert.equal(res.checked_in_at, existing.checked_in_at);
		}
	});
});
