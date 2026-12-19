import { defineEnvVars } from '@sveltejs/kit/env';

const optionalEnvString = (value: string | undefined): string | undefined => {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
};

export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: {
		public: true,
		schema: optionalEnvString,
		description: 'URL proyek Supabase (contoh: https://<project-ref>.supabase.co)'
	},
	PUBLIC_SUPABASE_PUBLISHABLE_KEY: {
		public: true,
		schema: optionalEnvString,
		description: 'Publishable key Supabase format baru (sb_publishable_...)'
	},
	SUPABASE_SECRET_KEY: {
		public: false,
		schema: optionalEnvString,
		description: 'Secret key Supabase format baru (sb_secret_...), khusus server'
	}
});
