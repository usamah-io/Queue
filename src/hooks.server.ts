import { createServerClient } from '@supabase/ssr';
import type { Handle } from '@sveltejs/kit/hooks';
import { getSupabaseEnvStatus, getSupabasePublicCredentials } from '#lib/supabase/config.ts';
import type { Database } from '#lib/types/database.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const envStatus = getSupabaseEnvStatus();
	const credentials = getSupabasePublicCredentials();

	event.locals.supabaseEnv = envStatus;

	if (credentials) {
		event.locals.supabase = createServerClient<Database>(
			credentials.url,
			credentials.publishableKey,
			{
			cookies: {
				getAll: () => event.cookies.getAll(),
				setAll: (cookiesToSet) => {
					cookiesToSet.forEach(({ name, value, options }) => {
						event.cookies.set(name, value, { ...options, path: '/' });
					});
				}
			}
		});
	} else {
		event.locals.supabase = null;
	}

	/**
	 * Memvalidasi sesi di sisi server menggunakan auth.getUser() agar JWT diverifikasi
	 * langsung oleh Supabase Auth server (bukan hanya membaca cookie lokal via getSession()).
	 */
	event.locals.safeGetSession = async () => {
		if (!event.locals.supabase) {
			return { session: null, user: null };
		}

		const {
			data: { user },
			error
		} = await event.locals.supabase.auth.getUser();

		if (error || !user) {
			return { session: null, user: null };
		}

		const {
			data: { session }
		} = await event.locals.supabase.auth.getSession();

		return { session, user };
	};

	return resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});
};
