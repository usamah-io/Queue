import type { LayoutServerLoad } from './$types';
import { isSupabaseSecretConfigured } from '#lib/server/supabase-admin.ts';

export const load: LayoutServerLoad = async ({ locals, cookies }) => {
	const { session, user } = await locals.safeGetSession();

	return {
		session,
		user,
		cookies: cookies.getAll().filter(({ name }) => name.startsWith('sb-')),
		supabaseEnv: locals.supabaseEnv,
		hasSecretKey: isSupabaseSecretConfigured()
	};
};
