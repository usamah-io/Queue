import type { QueueEntryStatus } from '#lib/types/database.ts';

/**
 * Jumlah hari entri selesai (`done`) atau dilewati (`skipped`) tetap ditampilkan
 * di daftar "Antrian Saya" sebelum disembunyikan otomatis.
 * Data di database tetap utuh (tidak dihapus).
 */
export const COMPLETED_ENTRY_RETENTION_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const HIDDEN_STORAGE_PREFIX = 'queue:hidden-my-entries:';

export interface FilterableMyQueueEntry {
	id: string;
	status: QueueEntryStatus;
	checkedInAt: string;
	calledAt?: string | null;
	finishedAt?: string | null;
}

export interface FilterMyEntriesOptions {
	nowMs: number;
	hiddenIds?: ReadonlySet<string> | readonly string[];
	retentionDays?: number;
}

export interface FilterMyEntriesResult<T extends FilterableMyQueueEntry> {
	visibleEntries: T[];
	hiddenByRetentionCount: number;
	hiddenManuallyCount: number;
}

export interface SimpleStorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export function isHistoryQueueStatus(status: QueueEntryStatus): boolean {
	return status === 'done' || status === 'skipped' || status === 'cancelled';
}

export function canManuallyHideQueueEntry(status: QueueEntryStatus): boolean {
	return status === 'done' || status === 'cancelled';
}

function parseIsoMs(iso: string | null | undefined): number | null {
	if (!iso) return null;
	const parsed = Date.parse(iso);
	return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Menentukan timestamp acuan retensi 7 hari untuk entri `done` / `skipped`.
 * Prioritas: `finishedAt` (selalu terisi pada `done`), lalu fallback `calledAt` / `checkedInAt`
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
 * - Entri aktif (`waiting`, `called`, `in_progress`) SELALU tampil.
 * - Entri `done`/`skipped` disembunyikan bila ada di daftar `hiddenIds` pengguna
 *   atau sudah melewati `retentionDays` (default 7 hari) sejak `finishedAt` (atau fallback).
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
	let hiddenByRetentionCount = 0;
	let hiddenManuallyCount = 0;

	for (const entry of entries) {
		if (!isHistoryQueueStatus(entry.status)) {
			visibleEntries.push(entry);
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
	}

	return {
		visibleEntries,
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
