import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';

export interface SupabaseEnvStatus {
	configured: boolean;
	missingPublicEnv: string[];
	invalidPublicEnv: string[];
	warnings: string[];
}

export interface SupabasePublicCredentials {
	url: string;
	publishableKey: string;
}

function isValidHttpUrl(value: string): boolean {
	try {
		const parsed = new URL(value);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:';
	} catch {
		return false;
	}
}

export function getSupabaseEnvStatus(): SupabaseEnvStatus {
	const missingPublicEnv: string[] = [];
	const invalidPublicEnv: string[] = [];
	const warnings: string[] = [];

	const url = PUBLIC_SUPABASE_URL?.trim();
	const publishableKey = PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

	if (!url) {
		missingPublicEnv.push('PUBLIC_SUPABASE_URL');
	} else if (!isValidHttpUrl(url)) {
		invalidPublicEnv.push('PUBLIC_SUPABASE_URL (harus berupa URL http/https yang valid)');
	}

	if (!publishableKey) {
		missingPublicEnv.push('PUBLIC_SUPABASE_PUBLISHABLE_KEY');
	} else if (publishableKey.startsWith('sb_secret_')) {
		invalidPublicEnv.push(
			'PUBLIC_SUPABASE_PUBLISHABLE_KEY (jangan gunakan sb_secret_ di variabel publik)'
		);
	} else if (!publishableKey.startsWith('sb_publishable_')) {
		warnings.push(
			'PUBLIC_SUPABASE_PUBLISHABLE_KEY disarankan menggunakan format publishable key baru (diawali sb_publishable_).'
		);
	}

	return {
		configured: missingPublicEnv.length === 0 && invalidPublicEnv.length === 0,
		missingPublicEnv,
		invalidPublicEnv,
		warnings
	};
}

export function getSupabasePublicCredentials(): SupabasePublicCredentials | null {
	const status = getSupabaseEnvStatus();
	if (!status.configured || !PUBLIC_SUPABASE_URL || !PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
		return null;
	}

	return {
		url: PUBLIC_SUPABASE_URL.trim(),
		publishableKey: PUBLIC_SUPABASE_PUBLISHABLE_KEY.trim()
	};
}
