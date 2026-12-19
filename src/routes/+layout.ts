import { createBrowserClient, createServerClient, isBrowser } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LayoutLoad } from './$types';
import { getSupabasePublicCredentials } from '#lib/supabase/config.ts';

export const load: LayoutLoad = async ({ data, depends, fetch }) => {
	depends('supabase:auth');

	const credentials = getSupabasePublicCredentials();
	let supabase: SupabaseClient | null = null;

	if (credentials) {
		supabase = isBrowser()
			? createBrowserClient(credentials.url, credentials.publishableKey, {
					global: { fetch }
				})
			: createServerClient(credentials.url, credentials.publishableKey, {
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
