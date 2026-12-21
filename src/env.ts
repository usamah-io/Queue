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
	PUBLIC_SITE_URL: {
		public: true,
		schema: optionalEnvString,
		description:
			'URL publik aplikasi untuk tautan dan QR check-in (contoh: https://queue.vercel.app); opsional, fallback ke origin saat ini'
	},
	SUPABASE_SECRET_KEY: {
		public: false,
		schema: optionalEnvString,
		description: 'Secret key Supabase format baru (sb_secret_...), khusus server'
	}
});
