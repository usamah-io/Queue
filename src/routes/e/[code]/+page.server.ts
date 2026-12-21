import type { PageServerLoad } from './$types';
import { isSafeMeetingUrl } from '#lib/queue/meeting-link.ts';
import { formatSupabaseError } from '#lib/supabase/errors.ts';
import type { PublicEventLookup, QueueEntryRow } from '#lib/types/database.ts';

export interface ParticipantRoomItem {
	id: string;
	name: string;
}

function readAccountLabel(metadata: Record<string, unknown> | undefined): string {
	const fullName = metadata?.full_name;
	if (typeof fullName === 'string' && fullName.trim()) {
		return fullName.trim();
	}
	const name = metadata?.name;
	if (typeof name === 'string' && name.trim()) {
		return name.trim();
	}
	return 'Akun Google Anda';
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const normalizedCode = params.code.trim().toUpperCase();

	if (!locals.supabase) {
		return {
			code: normalizedCode,
			event: null as PublicEventLookup | null,
			lookupError: null as string | null,
			currentUserId: null as string | null,
			accountLabel: null as string | null,
			accountEmail: null as string | null,
			isEventStaff: false,
			initialEntries: [] as QueueEntryRow[],
			initialMyEntryId: null as string | null,
			rooms: [] as ParticipantRoomItem[],
			initialMeetLink: null as string | null
		};
	}

	const { data: lookupRows, error: lookupErr } = await locals.supabase.rpc('get_event_by_code', {
		event_code: normalizedCode
	});

	if (lookupErr) {
		return {
			code: normalizedCode,
			event: null as PublicEventLookup | null,
			lookupError: formatSupabaseError(lookupErr, 'Gagal memeriksa kode acara.'),
			currentUserId: null as string | null,
			accountLabel: null as string | null,
			accountEmail: null as string | null,
			isEventStaff: false,
			initialEntries: [] as QueueEntryRow[],
			initialMyEntryId: null as string | null,
			rooms: [] as ParticipantRoomItem[],
			initialMeetLink: null as string | null
		};
	}

	const eventInfo: PublicEventLookup | null = lookupRows?.[0] ?? null;
	const { user } = await locals.safeGetSession();

	if (!eventInfo || !user) {
		return {
			code: normalizedCode,
			event: eventInfo,
			lookupError: null as string | null,
			currentUserId: user?.id ?? null,
			accountLabel: user ? readAccountLabel(user.user_metadata) : null,
			accountEmail: user?.email ?? null,
			isEventStaff: false,
			initialEntries: [] as QueueEntryRow[],
			initialMyEntryId: null as string | null,
			rooms: [] as ParticipantRoomItem[],
			initialMeetLink: null as string | null
		};
	}

	const [entriesRes, roomsRes, staffRes] = await Promise.all([
		locals.supabase
			.from('queue_entries')
			.select(
				'id, event_id, user_id, number, display_name, status, room_id, checked_in_at, called_at, started_at, finished_at'
			)
			.eq('event_id', eventInfo.id)
			.order('number', { ascending: true }),
		locals.supabase
			.from('rooms')
			.select('id, name')
			.eq('event_id', eventInfo.id)
			.order('name', { ascending: true }),
		locals.supabase
			.from('event_members')
			.select('role')
			.eq('event_id', eventInfo.id)
			.eq('user_id', user.id)
			.maybeSingle()
	]);

	const allEntries = entriesRes.error ? [] : (entriesRes.data ?? []);
	const myEntry = allEntries.find((entry) => entry.user_id === user.id) ?? null;

	let initialMeetLink: string | null = null;
	if (myEntry && (myEntry.status === 'called' || myEntry.status === 'in_progress')) {
		const { data: linkRow } = await locals.supabase
			.from('entry_links')
			.select('entry_id, meet_link')
			.eq('entry_id', myEntry.id)
			.maybeSingle();

		if (isSafeMeetingUrl(linkRow?.meet_link)) {
			initialMeetLink = linkRow.meet_link;
		}
	}

	return {
		code: normalizedCode,
		event: eventInfo,
		lookupError: null as string | null,
		currentUserId: user.id,
		accountLabel: readAccountLabel(user.user_metadata),
		accountEmail: user.email ?? null,
		isEventStaff: Boolean(!staffRes.error && staffRes.data),
		// Hanya kirim daftar antrian bila pengguna memang sudah check-in sebagai peserta
		initialEntries: myEntry ? allEntries : [],
		initialMyEntryId: myEntry?.id ?? null,
		rooms: myEntry && !roomsRes.error ? (roomsRes.data ?? []) : [],
		initialMeetLink
	};
};
