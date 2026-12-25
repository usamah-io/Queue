import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getOAuthCallbackForwardPath } from '#lib/auth/redirect.ts';

export const load: PageServerLoad = async ({ url, locals }) => {
	const forwardPath = getOAuthCallbackForwardPath(url);
	if (forwardPath) {
		redirect(303, forwardPath);
	}

	const { user } = await locals.safeGetSession();
	if (user) {
		redirect(303, '/dashboard');
	}
};
