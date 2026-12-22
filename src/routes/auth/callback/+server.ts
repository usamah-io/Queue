import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { buildLoginErrorPath, sanitizeRedirectPath } from '#lib/auth/redirect.ts';

export const GET: RequestHandler = async ({ url, locals }) => {
	const next = sanitizeRedirectPath(url.searchParams.get('next'), '/dashboard');

	if (!locals.supabase) {
		redirect(303, buildLoginErrorPath('env_not_configured', next));
	}

	const oauthError = url.searchParams.get('error');
	if (oauthError) {
		redirect(303, buildLoginErrorPath('oauth_denied', next));
	}

	const code = url.searchParams.get('code')?.trim();
	if (!code) {
		redirect(303, buildLoginErrorPath('missing_code', next));
	}

	let exchangeFailed = false;
	try {
		const { error } = await locals.supabase.auth.exchangeCodeForSession(code);
		if (error) {
			exchangeFailed = true;
		}
	} catch {
		exchangeFailed = true;
	}

	if (exchangeFailed) {
		redirect(303, buildLoginErrorPath('auth_callback_failed', next));
	}

	redirect(303, next);
};
