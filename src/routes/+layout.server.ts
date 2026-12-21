import type { LayoutServerLoad } from './$types';
import { isSupabaseSecretConfigured } from '#lib/server/supabase-admin.ts';
import type { EventMemberRole, EventStatus } from '#lib/types/database.ts';

export interface NavManagedEvent {
	id: string;
	name: string;
	code: string;
	status: EventStatus;
	role: EventMemberRole;
}

export interface NavUserSummary {
	name: string;
	email: string;
	avatarUrl: string | null;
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

export const load: LayoutServerLoad = async ({ locals, cookies }) => {
	const { session, user } = await locals.safeGetSession();

	let managedEvents: NavManagedEvent[] = [];
	let participantCount = 0;

	if (user && locals.supabase) {
		try {
			const [membersRes, entriesRes] = await Promise.all([
				locals.supabase
					.from('event_members')
					.select('event_id, role')
					.eq('user_id', user.id),
				locals.supabase
					.from('queue_entries')
					.select('id', { count: 'exact', head: true })
					.eq('user_id', user.id)
			]);

			if (!entriesRes.error && typeof entriesRes.count === 'number') {
				participantCount = entriesRes.count;
			}

			if (!membersRes.error && membersRes.data && membersRes.data.length > 0) {
				const roleByEvent = new Map<string, EventMemberRole>();
				const eventIds: string[] = [];
				for (const row of membersRes.data) {
					roleByEvent.set(row.event_id, row.role);
					eventIds.push(row.event_id);
				}

				const eventsRes = await locals.supabase
					.from('events')
					.select('id, name, code, status, created_at')
					.in('id', eventIds)
					.order('created_at', { ascending: false })
					.limit(8);

				if (!eventsRes.error && eventsRes.data) {
					managedEvents = eventsRes.data.map((ev) => ({
						id: ev.id,
						name: ev.name,
						code: ev.code,
						status: ev.status,
						role: roleByEvent.get(ev.id) ?? 'interviewer'
					}));
				}
			}
		} catch {
			// Jangan gagalkan render bila migrasi SQL belum dijalankan di proyek Supabase.
			managedEvents = [];
			participantCount = 0;
		}
	}

	const userSummary: NavUserSummary | null = user
		? {
				name: readDisplayName(user.user_metadata),
				email: user.email ?? '-',
				avatarUrl: readSafeAvatarUrl(user.user_metadata)
			}
		: null;

	return {
		session,
		user,
		userSummary,
		nav: {
			managedEvents,
			participantCount
		},
		cookies: cookies.getAll().filter(({ name }) => name.startsWith('sb-')),
		supabaseEnv: locals.supabaseEnv,
		hasSecretKey: isSupabaseSecretConfigured()
	};
};
