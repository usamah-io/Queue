import type { EventStatus, QueueEntryStatus } from '#lib/types/database.ts';

/**
 * Jumlah hari entri riwayat (`done`, `cancelled`, `skipped`) tetap ditampilkan
 * di daftar "Antrian Saya" bila peserta tidak menekan "Bersihkan".
 * Default: 1 hari (24 jam). Data di database tetap utuh (tidak dihapus).
 */
export const COMPLETED_ENTRY_RETENTION_DAYS = 1;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const HIDDEN_STORAGE_PREFIX = 'queue:hidden-my-entries:';

export interface FilterableMyQueueEntry {
	id: string;
	status: QueueEntryStatus;
	eventStatus?: EventStatus;
	checkedInAt: string;
	calledAt?: string | null;
	finishedAt?: string | null;
	hiddenByParticipantAt?: string | null;
}

export interface FilterMyEntriesOptions {
	nowMs: number;
	hiddenIds?: ReadonlySet<string> | readonly string[];
	retentionDays?: number;
}

export interface FilterMyEntriesResult<T extends FilterableMyQueueEntry> {
	visibleEntries: T[];
	clearableVisibleCount: number;
	hiddenInDatabaseCount: number;
	hiddenByRetentionCount: number;
	hiddenManuallyCount: number;
}

export interface SimpleStorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export function isActiveQueueStatus(status: QueueEntryStatus): boolean {
	return status === 'waiting' || status === 'called' || status === 'in_progress';
}

export function isHistoryQueueStatus(status: QueueEntryStatus): boolean {
	return status === 'done' || status === 'skipped' || status === 'cancelled';
}

/**
 * Menentukan apakah entri boleh dibersihkan secara permanen oleh peserta dari
 * daftar "Antrian Saya" (selaras dengan RPC `hide_my_queue_entry` & `clear_my_queue_history`):
 * - `done` dan `cancelled`: selalu boleh dibersihkan.
 * - `skipped`: hanya boleh dibersihkan bila acara terkait sudah ditutup (`closed`).
 * - `waiting`, `called`, `in_progress`: tidak boleh dibersihkan (antrian aktif).
 */
export function canClearQueueHistoryEntry(
	status: QueueEntryStatus,
	eventStatus?: EventStatus
): boolean {
	if (status === 'done' || status === 'cancelled') {
		return true;
	}
	if (status === 'skipped' && eventStatus === 'closed') {
		return true;
	}
	return false;
}

/**
 * Alias kompatibel untuk pemeriksaan pembersihan entri manual.
 */
export function canManuallyHideQueueEntry(
	status: QueueEntryStatus,
	eventStatus?: EventStatus
): boolean {
	return canClearQueueHistoryEntry(status, eventStatus);
}

/**
 * Mengambil daftar ID entri yang memenuhi syarat untuk aksi "Bersihkan Riwayat".
 */
export function getClearableHistoryEntryIds<T extends FilterableMyQueueEntry>(
	entries: readonly T[]
): string[] {
	return entries
		.filter((entry) => !entry.hiddenByParticipantAt && canClearQueueHistoryEntry(entry.status, entry.eventStatus))
		.map((entry) => entry.id);
}

function parseIsoMs(iso: string | null | undefined): number | null {
	if (!iso) return null;
	const parsed = Date.parse(iso);
	return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Menentukan timestamp acuan retensi otomatis untuk entri riwayat (`done` / `cancelled` / `skipped`).
 * Prioritas: `finishedAt` (terisi pada `done` dan `cancelled`), lalu fallback `calledAt` / `checkedInAt`
 * (karena pada status `skipped`, fungsi database mengosongkan `finished_at`).
 */
export function resolveHistoryTimestampMs(entry: FilterableMyQueueEntry): number | null {
	return (
		parseIsoMs(entry.finishedAt) ??
		parseIsoMs(entry.calledAt) ??
		parseIsoMs(entry.checkedInAt)
	);
}

/**
 * Fungsi murni penyaring riwayat "Antrian Saya":
 * - Entri aktif (`waiting`, `called`, `in_progress`) SELALU tampil (tidak pernah disembunyikan).
 * - Entri riwayat (`done`, `cancelled`, `skipped`) disembunyikan bila:
 *   1. Sudah ditandai `hiddenByParticipantAt` di database (permanen lintas perangkat), atau
 *   2. Ada di daftar `hiddenIds` lokal (fallback kompatibilitas), atau
 *   3. Sudah melewati `retentionDays` (default 1 hari / 24 jam) sejak `finishedAt` (atau fallback).
 */
export function filterMyQueueEntries<T extends FilterableMyQueueEntry>(
	entries: readonly T[],
	options: FilterMyEntriesOptions
): FilterMyEntriesResult<T> {
	const {
		nowMs,
		hiddenIds,
		retentionDays = COMPLETED_ENTRY_RETENTION_DAYS
	} = options;

	const hiddenSet =
		hiddenIds instanceof Set ? hiddenIds : new Set<string>(hiddenIds ?? []);
	const retentionMs = Math.max(0, retentionDays) * MS_PER_DAY;

	const visibleEntries: T[] = [];
	let clearableVisibleCount = 0;
	let hiddenInDatabaseCount = 0;
	let hiddenByRetentionCount = 0;
	let hiddenManuallyCount = 0;

	for (const entry of entries) {
		if (!isHistoryQueueStatus(entry.status)) {
			visibleEntries.push(entry);
			continue;
		}

		if (entry.hiddenByParticipantAt && entry.hiddenByParticipantAt.trim().length > 0) {
			hiddenInDatabaseCount += 1;
			continue;
		}

		if (hiddenSet.has(entry.id)) {
			hiddenManuallyCount += 1;
			continue;
		}

		const referenceMs = resolveHistoryTimestampMs(entry);
		if (referenceMs !== null && Number.isFinite(nowMs) && nowMs - referenceMs > retentionMs) {
			hiddenByRetentionCount += 1;
			continue;
		}

		visibleEntries.push(entry);
		if (canClearQueueHistoryEntry(entry.status, entry.eventStatus)) {
			clearableVisibleCount += 1;
		}
	}

	return {
		visibleEntries,
		clearableVisibleCount,
		hiddenInDatabaseCount,
		hiddenByRetentionCount,
		hiddenManuallyCount
	};
}

export function getHiddenEntriesStorageKey(userId: string): string {
	return `${HIDDEN_STORAGE_PREFIX}${userId}`;
}

export function readHiddenEntryIds(
	storage: SimpleStorageLike | null | undefined,
	userId: string
): string[] {
	if (!storage || !userId) return [];
	try {
		const raw = storage.getItem(getHiddenEntriesStorageKey(userId));
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
	} catch {
		return [];
	}
}

export function saveHiddenEntryIds(
	storage: SimpleStorageLike | null | undefined,
	userId: string,
	ids: readonly string[]
): void {
	if (!storage || !userId) return;
	try {
		const unique = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.length > 0)));
		storage.setItem(getHiddenEntriesStorageKey(userId), JSON.stringify(unique));
	} catch {
		// Abaikan kegagalan storage
	}
}
