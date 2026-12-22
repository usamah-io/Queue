import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getOAuthCallbackForwardPath } from '#lib/auth/redirect.ts';

export const load: PageServerLoad = async ({ url }) => {
	const forwardPath = getOAuthCallbackForwardPath(url);
	if (forwardPath) {
		redirect(303, forwardPath);
	}
};
