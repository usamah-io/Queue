import type { QueueEntryRow, QueueEntryStatus } from '#lib/types/database.ts';

const ALLOWED_STAFF_TRANSITIONS: Record<QueueEntryStatus, readonly QueueEntryStatus[]> = {
	waiting: ['called', 'skipped'],
	called: ['in_progress', 'skipped'],
	in_progress: ['done'],
	done: [],
	skipped: ['waiting'],
	cancelled: []
};

/**
 * Memeriksa apakah staf acara diizinkan mengubah status entri dari `from` ke `to`.
 * Harus selalu selaras dengan aturan RPC `set_entry_status` di database.
 */
export function canStaffTransitionStatus(from: QueueEntryStatus, to: QueueEntryStatus): boolean {
	return ALLOWED_STAFF_TRANSITIONS[from].includes(to);
}

/**
 * Memeriksa apakah peserta (pemilik entri) diizinkan membatalkan antriannya sendiri.
 * Harus selalu selaras dengan RPC `cancel_my_entry` (hanya `waiting` dan `called`).
 */
export function canParticipantCancelStatus(status: QueueEntryStatus): boolean {
	return status === 'waiting' || status === 'called';
}

/**
 * Memeriksa apakah entri termasuk kandidat panggilan `call_next`.
 * Entri `cancelled` (serta `skipped`, `called`, `in_progress`, `done`) selalu diabaikan.
 */
export function isEligibleForCallNext(status: QueueEntryStatus): boolean {
	return status === 'waiting';
}

export interface ReCheckInResult {
	mode: 'new_entry' | 're_check_in' | 'existing_entry';
	number: number;
	status: QueueEntryStatus;
	checked_in_at: string;
	room_id: string | null;
	called_at: string | null;
	started_at: string | null;
	finished_at: string | null;
	hidden_by_participant_at: string | null;
}

/**
 * Fungsi murni yang memodelkan aturan penomoran & re-check-in pada RPC `check_in`:
 * - Belum ada entri -> entri baru di belakang (`maxNumber + 1`), status `waiting`, `checked_in_at = nowIso`.
 * - Sudah ada entri berstatus `cancelled` -> nomor BARU di belakang (`maxNumber + 1`),
 *   `checked_in_at = nowIso`, status `waiting`, reset room/timestamp panggilan & `hidden_by_participant_at`.
 * - Sudah ada entri dengan status lain -> kembalikan entri lama apa adanya (cegah check-in ganda).
 */
export function resolveCheckInResult(
	existingEntry: Pick<
		QueueEntryRow,
		| 'number'
		| 'status'
		| 'checked_in_at'
		| 'room_id'
		| 'called_at'
		| 'started_at'
		| 'finished_at'
		| 'hidden_by_participant_at'
	> | null,
	allEventNumbers: readonly number[],
	nowIso: string
): ReCheckInResult {
	const maxNumber = allEventNumbers.reduce((max, num) => (num > max ? num : max), 0);
	const nextNumber = maxNumber + 1;

	if (!existingEntry) {
		return {
			mode: 'new_entry',
			number: nextNumber,
			status: 'waiting',
			checked_in_at: nowIso,
			room_id: null,
			called_at: null,
			started_at: null,
			finished_at: null,
			hidden_by_participant_at: null
		};
	}

	if (existingEntry.status === 'cancelled') {
		return {
			mode: 're_check_in',
			number: nextNumber,
			status: 'waiting',
			checked_in_at: nowIso,
			room_id: null,
			called_at: null,
			started_at: null,
			finished_at: null,
			hidden_by_participant_at: null
		};
	}

	return {
		mode: 'existing_entry',
		number: existingEntry.number,
		status: existingEntry.status,
		checked_in_at: existingEntry.checked_in_at,
		room_id: existingEntry.room_id,
		called_at: existingEntry.called_at,
		started_at: existingEntry.started_at,
		finished_at: existingEntry.finished_at,
		hidden_by_participant_at: existingEntry.hidden_by_participant_at ?? null
	};
}
