import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { summarizeQueueEntries, type QueueSummary } from '#lib/queue/helpers.ts';
import { formatSupabaseError, isMissingMigrationError } from '#lib/supabase/errors.ts';
import type { StaffMemberItem } from '#lib/components/event/StaffPanel.svelte';
import type { EventMemberRole, StaffRoomRow } from '#lib/types/database.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type EventQueueSummary = QueueSummary;

export const load: PageServerLoad = async ({ locals, params, url }) => {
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

	// Pastikan pengguna adalah staf acara (admin atau interviewer)
	const { data: membership, error: memberErr } = await locals.supabase
		.from('event_members')
		.select('event_id, role')
		.eq('event_id', params.id)
		.eq('user_id', user.id)
		.maybeSingle();

	if (memberErr) {
		error(500, formatSupabaseError(memberErr, 'Gagal memeriksa akses acara.'));
	}

	if (!membership) {
		error(403, 'Halaman ini hanya dapat diakses oleh admin atau pewawancara acara.');
	}

	const [eventRes, staffRoomsRes, membersRes, entriesRes] = await Promise.all([
		locals.supabase
			.from('events')
			.select('id, code, name, status, created_by, created_at')
			.eq('id', params.id)
			.maybeSingle(),
		locals.supabase.rpc('get_event_rooms_for_staff', { event_id: params.id }),
		locals.supabase
			.from('event_members')
			.select('event_id, user_id, role, created_at')
			.eq('event_id', params.id)
			.order('created_at', { ascending: true }),
		locals.supabase
			.from('queue_entries')
			.select(
				'id, event_id, user_id, number, display_name, status, room_id, checked_in_at, called_at, started_at, finished_at'
			)
			.eq('event_id', params.id)
			.order('number', { ascending: true })
	]);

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
		const fallbackRoomsRes = await locals.supabase
			.from('rooms')
			.select('id, event_id, name, created_at')
			.eq('event_id', params.id)
			.order('name', { ascending: true });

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

	const memberRows = membersRes.data ?? [];
	const memberUserIds = memberRows.map((m) => m.user_id);

	let profileMap = new Map<string, { full_name: string; display_name: string }>();
	if (memberUserIds.length > 0) {
		const profilesRes = await locals.supabase
			.from('profiles')
			.select('id, full_name, display_name')
			.in('id', memberUserIds);

		if (!profilesRes.error && profilesRes.data) {
			profileMap = new Map(
				profilesRes.data.map((p) => [
					p.id,
					{ full_name: p.full_name, display_name: p.display_name }
				])
			);
		}
	}

	const members: StaffMemberItem[] = memberRows
		.map((m) => {
			const profile = profileMap.get(m.user_id);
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

	const entries = entriesRes.data ?? [];
	const entryIds = entries.map((entry) => entry.id);

	// Muat tautan rapat per entri (khusus staf acara, tetap tunduk pada RLS entry_links)
	const entryLinks: Record<string, string> = {};
	if (entryIds.length > 0) {
		const linksRes = await locals.supabase
			.from('entry_links')
			.select('entry_id, meet_link')
			.in('entry_id', entryIds);

		if (!linksRes.error && linksRes.data) {
			for (const row of linksRes.data) {
				entryLinks[row.entry_id] = row.meet_link;
			}
		}
	}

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
