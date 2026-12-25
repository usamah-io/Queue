import type { QueueEntryRow } from '#lib/types/database.ts';

export type StatsEntryInput = Pick<
	QueueEntryRow,
	'status' | 'checked_in_at' | 'called_at' | 'started_at' | 'finished_at'
>;

export interface EventImpactStats {
	avgWaitMs: number | null;
	waitSampleCount: number;
	avgInterviewMs: number | null;
	interviewSampleCount: number;
	doneCount: number;
	skippedCount: number;
	cancelledCount: number;
}

function parseTimestamp(iso: string | null | undefined): number | null {
	if (!iso) return null;
	const ms = Date.parse(iso);
	return Number.isFinite(ms) ? ms : null;
}

/**
 * Menghitung selisih waktu dari `startIso` sampai `nowMs` (dalam milidetik).
 * Mengembalikan null bila timestamp tidak valid; minimal 0 agar tidak negatif karena selisih jam.
 */
export function calculateElapsedMs(startIso: string | null | undefined, nowMs: number): number | null {
	const startMs = parseTimestamp(startIso);
	if (startMs === null || !Number.isFinite(nowMs)) {
		return null;
	}
	return Math.max(0, nowMs - startMs);
}

/**
 * Menghitung selisih durasi valid antara dua timestamp ISO (`end - start`).
 * Mengembalikan null jika salah satu kosong/tidak valid atau `end < start`.
 */
export function calculateDurationBetween(
	startIso: string | null | undefined,
	endIso: string | null | undefined
): number | null {
	const startMs = parseTimestamp(startIso);
	const endMs = parseTimestamp(endIso);
	if (startMs === null || endMs === null || endMs < startMs) {
		return null;
	}
	return endMs - startMs;
}

/**
 * Modul murni statistik dampak acara untuk Tab Ringkasan:
 * - Rata-rata waktu tunggu (`called_at - checked_in_at`) — mengecualikan entri `cancelled`
 * - Rata-rata durasi interview (`finished_at - started_at`) — mengecualikan entri `cancelled`
 * - Jumlah selesai (`done`), dilewati (`skipped`), dan dibatalkan (`cancelled`)
 */
export function calculateImpactStats(entries: readonly StatsEntryInput[]): EventImpactStats {
	let waitTotalMs = 0;
	let waitSampleCount = 0;
	let interviewTotalMs = 0;
	let interviewSampleCount = 0;
	let doneCount = 0;
	let skippedCount = 0;
	let cancelledCount = 0;

	for (const entry of entries) {
		if (entry.status === 'cancelled') {
			cancelledCount += 1;
			continue;
		}

		if (entry.status === 'done') {
			doneCount += 1;
		} else if (entry.status === 'skipped') {
			skippedCount += 1;
		}

		const waitMs = calculateDurationBetween(entry.checked_in_at, entry.called_at);
		if (waitMs !== null) {
			waitTotalMs += waitMs;
			waitSampleCount += 1;
		}

		const interviewMs = calculateDurationBetween(entry.started_at, entry.finished_at);
		if (interviewMs !== null) {
			interviewTotalMs += interviewMs;
			interviewSampleCount += 1;
		}
	}

	return {
		avgWaitMs: waitSampleCount > 0 ? Math.round(waitTotalMs / waitSampleCount) : null,
		waitSampleCount,
		avgInterviewMs:
			interviewSampleCount > 0 ? Math.round(interviewTotalMs / interviewSampleCount) : null,
		interviewSampleCount,
		doneCount,
		skippedCount,
		cancelledCount
	};
}

/**
 * Memformat durasi milidetik menjadi teks ringkas berbahasa Indonesia.
 * Contoh: 45000 -> "45 dtk", 195000 -> "3 mnt 15 dtk", 3900000 -> "1 jam 5 mnt".
 */
export function formatDurationCompact(ms: number | null | undefined): string {
	if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
		return '—';
	}

	const totalSeconds = Math.floor(ms / 1000);
	if (totalSeconds < 60) {
		return `${totalSeconds} dtk`;
	}

	const totalMinutes = Math.floor(totalSeconds / 60);
	const remainingSeconds = totalSeconds % 60;

	if (totalMinutes < 60) {
		return remainingSeconds > 0
			? `${totalMinutes} mnt ${remainingSeconds} dtk`
			: `${totalMinutes} mnt`;
	}

	const hours = Math.floor(totalMinutes / 60);
	const remainingMinutes = totalMinutes % 60;
	return remainingMinutes > 0 ? `${hours} jam ${remainingMinutes} mnt` : `${hours} jam`;
}
