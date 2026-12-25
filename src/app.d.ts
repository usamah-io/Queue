import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import type { ServerTimingRecorder } from '#lib/server/timing.ts';
import type { SupabaseEnvStatus } from '#lib/supabase/config.ts';
import type { Database } from '#lib/types/database.ts';

declare global {
	namespace App {
		interface Locals {
			supabase: SupabaseClient<Database> | null;
			supabaseEnv: SupabaseEnvStatus;
			timing: ServerTimingRecorder;
			safeGetSession: () => Promise<{ session: Session | null; user: User | null }>;
		}
		interface PageData {
			session: Session | null;
			user: User | null;
			supabaseEnv: SupabaseEnvStatus;
			hasSecretKey: boolean;
		}
	}
}

export {};
