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

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
	if (!value) return null;
	return Array.isArray(value) ? (value[0] ?? null) : value;
}

export const load: PageServerLoad = async ({ locals, params, depends }) => {
	depends('app:participant-event');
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

	const supabase = locals.supabase;
	locals.timing.addSupabaseCalls(1);

	// Gelombang 1 paralel: lookup kode acara + validasi sesi lokal (getClaims) bersamaan
	const [lookupRes, sessionRes] = await Promise.all([
		locals.timing.measure('event_lookup', 'get_event_by_code', async () =>
			supabase.rpc('get_event_by_code', { event_code: normalizedCode })
		),
		locals.safeGetSession()
	]);

	if (lookupRes.error) {
		return {
			code: normalizedCode,
			event: null as PublicEventLookup | null,
			lookupError: formatSupabaseError(lookupRes.error, 'Gagal memeriksa kode acara.'),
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

	const eventInfo: PublicEventLookup | null = lookupRes.data?.[0] ?? null;
	const user = sessionRes.user;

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

	locals.timing.addSupabaseCalls(3);

	// Gelombang 2 paralel: muat daftar antrian (+ entry_links yang tetap terisolasi RLS), ruang, dan cek staf sekaligus
	const [entriesRes, roomsRes, staffRes] = await locals.timing.measure(
		'participant_db',
		'3 queries (1 wave)',
		() =>
			Promise.all([
				supabase
					.from('queue_entries')
					.select(
						'id, event_id, user_id, number, display_name, status, room_id, checked_in_at, called_at, started_at, finished_at, entry_links(meet_link)'
					)
					.eq('event_id', eventInfo.id)
					.order('number', { ascending: true }),
				supabase
					.from('rooms')
					.select('id, name')
					.eq('event_id', eventInfo.id)
					.order('name', { ascending: true }),
				supabase
					.from('event_members')
					.select('role')
					.eq('event_id', eventInfo.id)
					.eq('user_id', user.id)
					.maybeSingle()
			])
	);

	const rawEntries = entriesRes.error ? [] : (entriesRes.data ?? []);
	const myRawEntry = rawEntries.find((entry) => entry.user_id === user.id) ?? null;

	let initialMeetLink: string | null = null;
	if (myRawEntry && (myRawEntry.status === 'called' || myRawEntry.status === 'in_progress')) {
		const myLinkObj = pickSingle(myRawEntry.entry_links);
		if (isSafeMeetingUrl(myLinkObj?.meet_link)) {
			initialMeetLink = myLinkObj.meet_link;
		}
	}

	// Buang properti entry_links sebelum dikirim ke klien agar payload bersih & tidak membocorkan link peserta lain
	const allEntries: QueueEntryRow[] = rawEntries.map((row) => ({
		id: row.id,
		event_id: row.event_id,
		user_id: row.user_id,
		number: row.number,
		display_name: row.display_name,
		status: row.status,
		room_id: row.room_id,
		checked_in_at: row.checked_in_at,
		called_at: row.called_at,
		started_at: row.started_at,
		finished_at: row.finished_at
	}));

	return {
		code: normalizedCode,
		event: eventInfo,
		lookupError: null as string | null,
		currentUserId: user.id,
		accountLabel: readAccountLabel(user.user_metadata),
		accountEmail: user.email ?? null,
		isEventStaff: Boolean(!staffRes.error && staffRes.data),
		// Hanya kirim daftar antrian bila pengguna memang sudah check-in sebagai peserta
		initialEntries: myRawEntry ? allEntries : [],
		initialMyEntryId: myRawEntry?.id ?? null,
		rooms: myRawEntry && !roomsRes.error ? (roomsRes.data ?? []) : [],
		initialMeetLink
	};
};
