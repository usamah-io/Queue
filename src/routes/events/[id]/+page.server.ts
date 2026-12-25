import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { summarizeQueueEntries, type QueueSummary } from '#lib/queue/helpers.ts';
import { formatSupabaseError, isMissingMigrationError } from '#lib/supabase/errors.ts';
import type { StaffMemberItem } from '#lib/components/event/StaffPanel.svelte';
import type { EventMemberRole, StaffRoomRow } from '#lib/types/database.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type EventQueueSummary = QueueSummary;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
	if (!value) return null;
	return Array.isArray(value) ? (value[0] ?? null) : value;
}

export const load: PageServerLoad = async ({ locals, params, url, depends }) => {
	depends('app:event');
	const { user } = await locals.safeGetSession();

	if (!user) {
		redirect(303, `/login?next=/events/${params.id}`);
	}

	if (!UUID_REGEX.test(params.id)) {
		error(404, 'Acara tidak ditemukan.');
	}

	if (!locals.supabase) {
		error(503, 'Konfigurasi Supabase belum lengkap.');
	}

	const supabase = locals.supabase;
	locals.timing.addSupabaseCalls(4);

	// 1 gelombang paralel tunggal: cek keanggotaan staf, detail acara, ruang, staf+profil, dan antrian+link rapat sekaligus
	const [eventRes, staffRoomsRes, membersRes, entriesRes] = await locals.timing.measure(
		'event_db',
		'4 queries (1 wave)',
		() =>
			Promise.all([
				supabase
					.from('events')
					.select('id, code, name, status, created_by, created_at')
					.eq('id', params.id)
					.maybeSingle(),
				supabase.rpc('get_event_rooms_for_staff', { event_id: params.id }),
				supabase
					.from('event_members')
					.select('event_id, user_id, role, created_at, profiles(full_name, display_name)')
					.eq('event_id', params.id)
					.order('created_at', { ascending: true }),
				supabase
					.from('queue_entries')
					.select(
						'id, event_id, user_id, number, display_name, status, room_id, checked_in_at, called_at, started_at, finished_at, entry_links(meet_link)'
					)
					.eq('event_id', params.id)
					.order('number', { ascending: true })
			])
	);

	if (membersRes.error) {
		error(500, formatSupabaseError(membersRes.error, 'Gagal memeriksa akses acara.'));
	}

	const memberRows = membersRes.data ?? [];
	const membership = memberRows.find((m) => m.user_id === user.id) ?? null;

	if (!membership) {
		error(403, 'Halaman ini hanya dapat diakses oleh admin atau pewawancara acara.');
	}

	if (eventRes.error) {
		error(500, formatSupabaseError(eventRes.error, 'Gagal memuat detail acara.'));
	}

	if (!eventRes.data) {
		error(404, 'Acara tidak ditemukan atau sudah dihapus.');
	}

	// Fallback aman bila migrasi 0004 (get_event_rooms_for_staff) belum dijalankan di Supabase
	let rooms: StaffRoomRow[] = [];
	if (!staffRoomsRes.error && staffRoomsRes.data) {
		rooms = staffRoomsRes.data;
	} else if (staffRoomsRes.error && isMissingMigrationError(staffRoomsRes.error)) {
		locals.timing.addSupabaseCalls(1);
		const fallbackRoomsRes = await locals.timing.measure(
			'event_rooms_fallback',
			'fallback without 0004',
			async () =>
				supabase
					.from('rooms')
					.select('id, event_id, name, created_at')
					.eq('event_id', params.id)
					.order('name', { ascending: true })
		);

		if (!fallbackRoomsRes.error && fallbackRoomsRes.data) {
			rooms = fallbackRoomsRes.data.map((r) => ({
				id: r.id,
				event_id: r.event_id,
				name: r.name,
				default_meet_link: null,
				created_at: r.created_at
			}));
		}
	}

	const members: StaffMemberItem[] = memberRows
		.map((m) => {
			const profile = pickSingle(m.profiles);
			return {
				userId: m.user_id,
				role: m.role,
				fullName: profile?.full_name ?? '',
				displayName: profile?.display_name ?? 'Staf',
				createdAt: m.created_at
			};
		})
		.sort((a, b) => {
			if (a.role === b.role) return a.createdAt.localeCompare(b.createdAt);
			return a.role === 'admin' ? -1 : 1;
		});

	const entryLinks: Record<string, string> = {};
	const entries = (entriesRes.data ?? []).map((row) => {
		const linkObj = pickSingle(row.entry_links);
		if (linkObj?.meet_link) {
			entryLinks[row.id] = linkObj.meet_link;
		}
		return {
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
		};
	});

	const summary: EventQueueSummary = summarizeQueueEntries(entries);
	const currentUserRole: EventMemberRole = membership.role;

	return {
		event: eventRes.data,
		fallbackOrigin: url.origin,
		currentUserId: user.id,
		currentUserRole,
		isAdmin: currentUserRole === 'admin',
		rooms,
		members,
		entries,
		entryLinks,
		summary
	};
};
