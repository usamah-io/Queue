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

export const load: PageServerLoad = async ({ locals }) => {
	const { user } = await locals.safeGetSession();

	if (!user) {
		redirect(303, '/login?next=/dashboard');
	}

	let managedEvents: DashboardManagedEvent[] = [];
	let myEntries: DashboardMyEntry[] = [];
	let loadError: string | null = null;

	if (locals.supabase) {
		const [membersRes, myEntriesRes] = await Promise.all([
			locals.supabase.from('event_members').select('event_id, role').eq('user_id', user.id),
			locals.supabase
				.from('queue_entries')
				.select(
					'id, event_id, number, display_name, status, room_id, checked_in_at, called_at, finished_at'
				)
				.eq('user_id', user.id)
				.order('checked_in_at', { ascending: false })
		]);

		if (membersRes.error) {
			loadError = formatSupabaseError(membersRes.error, 'Gagal memuat daftar acara yang dikelola.');
		} else if (myEntriesRes.error) {
			loadError = formatSupabaseError(myEntriesRes.error, 'Gagal memuat daftar antrian Anda.');
		} else {
			const memberRows = membersRes.data ?? [];
			const entryRows = myEntriesRes.data ?? [];

			const roleByEvent = new Map<string, EventMemberRole>();
			const managedEventIds: string[] = [];
			for (const m of memberRows) {
				roleByEvent.set(m.event_id, m.role);
				managedEventIds.push(m.event_id);
			}

			const allEventIds = Array.from(
				new Set([...managedEventIds, ...entryRows.map((entry) => entry.event_id)])
			);

			if (allEventIds.length > 0) {
				const [eventsRes, roomsRes, countsRes] = await Promise.all([
					locals.supabase
						.from('events')
						.select('id, code, name, status, created_at')
						.in('id', allEventIds)
						.order('created_at', { ascending: false }),
					locals.supabase.from('rooms').select('id, event_id, name').in('event_id', allEventIds),
					managedEventIds.length > 0
						? locals.supabase
								.from('queue_entries')
								.select('event_id')
								.in('event_id', managedEventIds)
						: Promise.resolve({ data: [], error: null })
				]);

				if (eventsRes.error) {
					loadError = formatSupabaseError(eventsRes.error, 'Gagal memuat detail acara.');
				} else {
					const eventMap = new Map(
						(eventsRes.data ?? []).map((ev) => [ev.id, ev])
					);

					const roomNameMap = new Map<string, string>();
					const roomCountByEvent = new Map<string, number>();
					for (const room of roomsRes.data ?? []) {
						roomNameMap.set(room.id, room.name);
						roomCountByEvent.set(room.event_id, (roomCountByEvent.get(room.event_id) ?? 0) + 1);
					}

					const entryCountByEvent = new Map<string, number>();
					for (const row of countsRes.data ?? []) {
						entryCountByEvent.set(row.event_id, (entryCountByEvent.get(row.event_id) ?? 0) + 1);
					}

					managedEvents = (eventsRes.data ?? [])
						.filter((ev) => roleByEvent.has(ev.id))
						.map((ev) => ({
							id: ev.id,
							code: ev.code,
							name: ev.name,
							status: ev.status,
							role: roleByEvent.get(ev.id) ?? 'interviewer',
							createdAt: ev.created_at,
							roomCount: roomCountByEvent.get(ev.id) ?? 0,
							entryCount: entryCountByEvent.get(ev.id) ?? 0
						}));

					myEntries = entryRows.map((entry) => {
						const ev = eventMap.get(entry.event_id);
						return {
							id: entry.id,
							eventId: entry.event_id,
							eventName: ev?.name ?? 'Acara',
							eventCode: ev?.code ?? '-',
							eventStatus: ev?.status ?? 'open',
							number: entry.number,
							displayName: entry.display_name,
							status: entry.status,
							roomName: entry.room_id ? (roomNameMap.get(entry.room_id) ?? null) : null,
							checkedInAt: entry.checked_in_at,
							calledAt: entry.called_at,
							finishedAt: entry.finished_at
						};
					});
				}
			}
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
			await locals.supabase.auth.signOut();
		}

		redirect(303, '/login');
	}
};
