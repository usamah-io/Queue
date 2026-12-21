import { SUPABASE_SECRET_KEY } from '$app/env/private';
import { PUBLIC_SUPABASE_URL } from '$app/env/public';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '#lib/types/database.ts';

/**
 * Mengecek apakah SUPABASE_SECRET_KEY sudah terisi dan memakai format baru.
 * Modul ini berada di src/lib/server/ dan mengimpor $app/env/private sehingga
 * tidak dapat masuk ke bundle klien (diblokir oleh SvelteKit saat build).
 */
export function isSupabaseSecretConfigured(): boolean {
	const url = PUBLIC_SUPABASE_URL?.trim();
	const secretKey = SUPABASE_SECRET_KEY?.trim();

	if (!url || !secretKey) {
		return false;
	}

	try {
		const parsed = new URL(url);
		return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && secretKey.length > 0;
	} catch {
		return false;
	}
}

/**
 * Membuat klien Supabase khusus server dengan secret key (sb_secret_...).
 * Mengembalikan null bila env belum lengkap agar aplikasi tidak crash.
 */
export function createSupabaseAdminClient(): SupabaseClient<Database> | null {
	if (!isSupabaseSecretConfigured() || !PUBLIC_SUPABASE_URL || !SUPABASE_SECRET_KEY) {
		return null;
	}

	return createClient<Database>(PUBLIC_SUPABASE_URL.trim(), SUPABASE_SECRET_KEY.trim(), {
		auth: {
			persistSession: false,
			autoRefreshToken: false
		}
	});
}
