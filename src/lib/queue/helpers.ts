import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import type { QueueEntryRow, QueueEntryStatus } from '#lib/types/database.ts';
import { isSafeMeetingUrl } from './meeting-link.ts';

export interface QueueSummary {
	total: number;
	waiting: number;
	called: number;
	in_progress: number;
	done: number;
	skipped: number;
	cancelled: number;
}

export function sortQueueEntries(entries: readonly QueueEntryRow[]): QueueEntryRow[] {
	return [...entries].sort((a, b) => {
		if (a.number !== b.number) {
			return a.number - b.number;
		}
		return a.id.localeCompare(b.id);
	});
}

export function upsertQueueEntry(
	entries: readonly QueueEntryRow[],
	nextRow: QueueEntryRow
): QueueEntryRow[] {
	const index = entries.findIndex((entry) => entry.id === nextRow.id);
	if (index === -1) {
		return sortQueueEntries([...entries, nextRow]);
	}

	const updated = [...entries];
	updated[index] = nextRow;
	return sortQueueEntries(updated);
}

export function removeQueueEntryById(
	entries: readonly QueueEntryRow[],
	entryId: string
): QueueEntryRow[] {
	return entries.filter((entry) => entry.id !== entryId);
}

function isQueueEntryRecord(value: unknown): value is QueueEntryRow {
	if (!value || typeof value !== 'object') {
		return false;
	}
	const row = value as Partial<QueueEntryRow>;
	return (
		typeof row.id === 'string' &&
		typeof row.event_id === 'string' &&
		typeof row.user_id === 'string' &&
		typeof row.number === 'number' &&
		typeof row.display_name === 'string' &&
		typeof row.status === 'string'
	);
}

/**
 * Menggabungkan payload event INSERT / UPDATE / DELETE dari Supabase Realtime
 * ke daftar entri antrian acara yang sedang ditampilkan.
 */
export function applyQueueRealtimePayload(
	entries: readonly QueueEntryRow[],
	eventId: string,
	payload: RealtimePostgresChangesPayload<QueueEntryRow>
): QueueEntryRow[] {
	if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
		if (!isQueueEntryRecord(payload.new) || payload.new.event_id !== eventId) {
			return [...entries];
		}
		return upsertQueueEntry(entries, payload.new);
	}

	if (payload.eventType === 'DELETE') {
		const deletedId = payload.old?.id;
		if (typeof deletedId === 'string' && deletedId) {
			return removeQueueEntryById(entries, deletedId);
		}
	}

	return [...entries];
}

/**
 * Menghitung jumlah peserta berstatus `waiting` dengan nomor urut lebih kecil
 * dari `myNumber` ("N orang di depan Anda").
 */
export function countWaitingAhead(entries: readonly QueueEntryRow[], myNumber: number): number {
	let count = 0;
	for (const entry of entries) {
		if (entry.status === 'waiting' && entry.number < myNumber) {
			count += 1;
		}
	}
	return count;
}

/**
 * Merangkum jumlah entri per status antrian.
 */
export function summarizeQueueEntries(entries: readonly QueueEntryRow[]): QueueSummary {
	const summary: QueueSummary = {
		total: 0,
		waiting: 0,
		called: 0,
		in_progress: 0,
		done: 0,
		skipped: 0,
		cancelled: 0
	};

	for (const entry of entries) {
		summary.total += 1;
		const status: QueueEntryStatus = entry.status;
		summary[status] += 1;
	}

	return summary;
}

/**
 * Validasi tambahan di sisi klien sebelum merender tautan rapat online (Google Meet / Zoom).
 * Melengkapi constraint CHECK dan validasi RPC `assign_meet_link` di database.
 */
export function isSafeGoogleMeetUrl(link: string | null | undefined): link is string {
	return isSafeMeetingUrl(link);
}
