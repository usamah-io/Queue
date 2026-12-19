import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { sanitizeRedirectPath } from '#lib/auth/redirect.ts';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.supabase) {
		redirect(303, '/login?error=env_not_configured');
	}

	const oauthError = url.searchParams.get('error');
	if (oauthError) {
		redirect(303, '/login?error=oauth_denied');
	}

	const code = url.searchParams.get('code');
	if (!code) {
		redirect(303, '/login?error=missing_code');
	}

	const next = sanitizeRedirectPath(url.searchParams.get('next'), '/dashboard');
	const { error } = await locals.supabase.auth.exchangeCodeForSession(code);

	if (error) {
		redirect(303, '/login?error=auth_callback_failed');
	}

	redirect(303, next);
};
