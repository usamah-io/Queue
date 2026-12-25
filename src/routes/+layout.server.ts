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

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
	if (!value) return null;
	return Array.isArray(value) ? (value[0] ?? null) : value;
}

export const load: LayoutServerLoad = async ({ locals, cookies, depends }) => {
	depends('supabase:auth');
	depends('app:nav');
	const { session, user } = await locals.safeGetSession();

	let managedEvents: NavManagedEvent[] = [];
	let participantCount = 0;

	if (user && locals.supabase) {
		try {
			const supabase = locals.supabase;
			locals.timing.addSupabaseCalls(2);

			const [membersRes, entriesRes] = await locals.timing.measure(
				'layout_db',
				'2 queries (1 wave)',
				() =>
					Promise.all([
						supabase
							.from('event_members')
							.select('event_id, role, events!inner(id, name, code, status, created_at)')
							.eq('user_id', user.id),
						supabase
							.from('queue_entries')
							.select('id', { count: 'exact', head: true })
							.eq('user_id', user.id)
							.in('status', ['waiting', 'called', 'in_progress'])
					])
			);

			if (!entriesRes.error && typeof entriesRes.count === 'number') {
				participantCount = entriesRes.count;
			}

			if (!membersRes.error && membersRes.data && membersRes.data.length > 0) {
				const rows = membersRes.data
					.map((row) => {
						const ev = pickSingle(row.events);
						if (!ev) return null;
						return {
							id: ev.id,
							name: ev.name,
							code: ev.code,
							status: ev.status,
							role: row.role,
							createdAt: ev.created_at
						};
					})
					.filter((item): item is NavManagedEvent & { createdAt: string } => item !== null)
					.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
					.slice(0, 8);

				managedEvents = rows.map(({ id, name, code, status, role }) => ({
					id,
					name,
					code,
					status,
					role
				}));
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
