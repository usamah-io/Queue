import { createBrowserClient, createServerClient, isBrowser } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LayoutLoad } from './$types';
import { getSupabasePublicCredentials } from '#lib/supabase/config.ts';
import { getBrowserCookieOptions } from '#lib/supabase/cookies.ts';
import type { Database } from '#lib/types/database.ts';

export const load: LayoutLoad = async ({ data, depends, fetch }) => {
	depends('supabase:auth');

	const credentials = getSupabasePublicCredentials();
	let supabase: SupabaseClient<Database> | null = null;

	if (credentials) {
		supabase = isBrowser()
			? createBrowserClient<Database>(credentials.url, credentials.publishableKey, {
					global: { fetch },
					cookieOptions: getBrowserCookieOptions(window.location.protocol)
				})
			: createServerClient<Database>(credentials.url, credentials.publishableKey, {
					global: { fetch },
					cookies: {
						getAll() {
							return data.cookies;
						}
					}
				});
	}

	return {
		...data,
		supabase
	};
};
