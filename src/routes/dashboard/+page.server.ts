import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { formatSupabaseError } from '#lib/supabase/errors.ts';
import type { EventMemberRole, EventStatus, QueueEntryStatus } from '#lib/types/database.ts';

export interface DashboardManagedEvent {
	id: string;
	code: string;
	name: string;
	status: EventStatus;
	role: EventMemberRole;
	createdAt: string;
	roomCount: number;
	entryCount: number;
}

export interface DashboardMyEntry {
	id: string;
	eventId: string;
	eventName: string;
	eventCode: string;
	eventStatus: EventStatus;
	number: number;
	displayName: string;
	status: QueueEntryStatus;
	roomName: string | null;
	checkedInAt: string;
	calledAt: string | null;
	finishedAt: string | null;
	hiddenByParticipantAt: string | null;
}

function readDisplayName(metadata: Record<string, unknown> | undefined): string {
	const fullName = metadata?.full_name;
	if (typeof fullName === 'string' && fullName.trim()) {
		return fullName.trim();
	}

	const name = metadata?.name;
	if (typeof name === 'string' && name.trim()) {
		return name.trim();
	}

	return 'Pengguna';
}

function readSafeAvatarUrl(metadata: Record<string, unknown> | undefined): string | null {
	const candidate = metadata?.avatar_url ?? metadata?.picture;
	if (typeof candidate !== 'string') {
		return null;
	}

	try {
		const parsed = new URL(candidate);
		return parsed.protocol === 'https:' ? parsed.toString() : null;
	} catch {
		return null;
	}
}

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
	if (!value) return null;
	return Array.isArray(value) ? (value[0] ?? null) : value;
}

function isMissingHiddenColumnError(err: { code?: string; message?: string } | null): boolean {
	if (!err) return false;
	const code = err.code ?? '';
	const message = (err.message ?? '').toLowerCase();
	return (
		(code === '42703' || code === 'PGRST204') && message.includes('hidden_by_participant_at')
	);
}

export const load: PageServerLoad = async ({ locals, depends }) => {
	depends('app:dashboard');
	const { user } = await locals.safeGetSession();

	if (!user) {
		redirect(303, '/login?next=/dashboard');
	}

	let managedEvents: DashboardManagedEvent[] = [];
	let myEntries: DashboardMyEntry[] = [];
	let loadError: string | null = null;

	if (locals.supabase) {
		const supabase = locals.supabase;
		locals.timing.addSupabaseCalls(2);

		// 1 gelombang paralel tunggal dengan PostgREST embedded join (tanpa waterfall 3 tahap).
		// Catatan: gunakan `rooms(id)` alih-alih `rooms(count)` karena migrasi 0004 membatasi
		// hak SELECT `public.rooms` per kolom (tanpa `default_meet_link`) sehingga `COUNT(*)` ditolak 42501.
		const [membersRes, myEntriesRes] = await locals.timing.measure(
			'dashboard_db',
			'2 queries (1 wave)',
			() =>
				Promise.all([
					supabase
						.from('event_members')
						.select(
							'event_id, role, events!inner(id, code, name, status, created_at, rooms(id), queue_entries(status))'
						)
						.eq('user_id', user.id),
					supabase
						.from('queue_entries')
						.select(
							'id, event_id, number, display_name, status, room_id, checked_in_at, called_at, finished_at, hidden_by_participant_at, events!inner(code, name, status), rooms(name)'
						)
						.eq('user_id', user.id)
						.or('hidden_by_participant_at.is.null,status.in.(waiting,called,in_progress)')
						.order('checked_in_at', { ascending: false })
				])
		);

		// Fallback aman bila migrasi 0006 (hidden_by_participant_at) belum dijalankan di Supabase
		let resolvedMyEntriesData: Array<{
			id: string;
			event_id: string;
			number: number;
			display_name: string;
			status: QueueEntryStatus;
			room_id: string | null;
			checked_in_at: string;
			called_at: string | null;
			finished_at: string | null;
			hidden_by_participant_at?: string | null;
			events: { code: string; name: string; status: EventStatus } | { code: string; name: string; status: EventStatus }[] | null;
			rooms: { name: string } | { name: string }[] | null;
		}> | null = myEntriesRes.data;
		let resolvedMyEntriesError = myEntriesRes.error;

		if (isMissingHiddenColumnError(myEntriesRes.error)) {
			locals.timing.addSupabaseCalls(1);
			const fallbackMyEntriesRes = await locals.timing.measure(
				'dashboard_my_entries_fallback',
				'fallback without 0006',
				async () =>
					supabase
						.from('queue_entries')
						.select(
							'id, event_id, number, display_name, status, room_id, checked_in_at, called_at, finished_at, events!inner(code, name, status), rooms(name)'
						)
						.eq('user_id', user.id)
						.order('checked_in_at', { ascending: false })
			);
			resolvedMyEntriesData = fallbackMyEntriesRes.data;
			resolvedMyEntriesError = fallbackMyEntriesRes.error;
		}

		if (membersRes.error) {
			loadError = formatSupabaseError(membersRes.error, 'Gagal memuat daftar acara yang dikelola.');
		} else if (resolvedMyEntriesError) {
			loadError = formatSupabaseError(
				resolvedMyEntriesError,
				'Gagal memuat daftar antrian Anda.'
			);
		} else {
			managedEvents = (membersRes.data ?? [])
				.map((member) => {
					const ev = pickSingle(member.events);
					if (!ev) return null;

					const roomCount = Array.isArray(ev.rooms) ? ev.rooms.length : 0;

					const entryStatuses = Array.isArray(ev.queue_entries) ? ev.queue_entries : [];
					const entryCount = entryStatuses.filter((row) => row.status !== 'cancelled').length;

					return {
						id: ev.id,
						code: ev.code,
						name: ev.name,
						status: ev.status,
						role: member.role,
						createdAt: ev.created_at,
						roomCount,
						entryCount
					};
				})
				.filter((item): item is DashboardManagedEvent => item !== null)
				.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

			myEntries = (resolvedMyEntriesData ?? []).map((entry) => {
				const ev = pickSingle(entry.events);
				const room = pickSingle(entry.rooms);
				return {
					id: entry.id,
					eventId: entry.event_id,
					eventName: ev?.name ?? 'Acara',
					eventCode: ev?.code ?? '-',
					eventStatus: ev?.status ?? 'open',
					number: entry.number,
					displayName: entry.display_name,
					status: entry.status,
					roomName: room?.name ?? null,
					checkedInAt: entry.checked_in_at,
					calledAt: entry.called_at,
					finishedAt: entry.finished_at,
					hiddenByParticipantAt: entry.hidden_by_participant_at ?? null
				};
			});
		}
	}

	return {
		currentUserId: user.id,
		profile: {
			name: readDisplayName(user.user_metadata),
			email: user.email ?? '-',
			avatarUrl: readSafeAvatarUrl(user.user_metadata)
		},
		managedEvents,
		myEntries,
		loadError
	};
};

export const actions: Actions = {
	signout: async ({ locals }) => {
		if (locals.supabase) {
			// Gunakan scope 'local' agar keluar di satu perangkat tidak mencabut sesi PWA di perangkat lain
			await locals.supabase.auth.signOut({ scope: 'local' });
		}

		redirect(303, '/login');
	}
};
