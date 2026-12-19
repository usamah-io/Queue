import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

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

	return {
		profile: {
			name: readDisplayName(user.user_metadata),
			email: user.email ?? '-',
			avatarUrl: readSafeAvatarUrl(user.user_metadata)
		}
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
