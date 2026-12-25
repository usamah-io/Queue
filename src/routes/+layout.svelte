<script lang="ts">
	import '@fontsource-variable/plus-jakarta-sans';
	import '../app.css';
	import { invalidate } from '$app/navigation';
	import { setLucideProps } from '@lucide/svelte/context';
	import AppShell from '#lib/components/AppShell.svelte';
	import type { LayoutProps } from './$types';

	setLucideProps({ strokeWidth: 1.75 });

	let { data, children }: LayoutProps = $props();

	// Gunakan $derived agar $effect hanya bereaksi ketika instance klien Supabase benar-benar berganti,
	// bukan setiap kali objek wrapper `data` diganti saat invalidasi atau navigasi.
	const supabaseClient = $derived(data.supabase);

	let lastInvalidatedExpiry: number | null = null;
	let lastInvalidatedSignedOut = false;

	$effect(() => {
		const supabase = supabaseClient;
		if (!supabase) return;

		const {
			data: { subscription }
		} = supabase.auth.onAuthStateChange((event, newSession) => {
			const serverExpiresAt = data.session?.expires_at ?? null;
			const nextExpiresAt = newSession?.expires_at ?? null;

			if (event === 'SIGNED_OUT') {
				lastInvalidatedExpiry = null;
				if ((data.session || data.user) && !lastInvalidatedSignedOut) {
					lastInvalidatedSignedOut = true;
					void invalidate('supabase:auth');
				}
				return;
			}

			lastInvalidatedSignedOut = false;

			// Abaikan INITIAL_SESSION agar tidak pernah memicu loop invalidate('supabase:auth')
			// saat cookie klien dan sesi server belum persis sinkron pada saat mount/re-subscribe.
			if (event === 'INITIAL_SESSION') {
				if (newSession && !data.user && nextExpiresAt !== lastInvalidatedExpiry) {
					lastInvalidatedExpiry = nextExpiresAt;
					void invalidate('supabase:auth');
				}
				return;
			}

			if (
				(event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') &&
				nextExpiresAt !== serverExpiresAt &&
				nextExpiresAt !== lastInvalidatedExpiry
			) {
				lastInvalidatedExpiry = nextExpiresAt;
				void invalidate('supabase:auth');
			}
		});

		return () => {
			subscription.unsubscribe();
		};
	});
</script>

<AppShell
	userSummary={data.userSummary}
	managedEvents={data.nav.managedEvents}
	participantCount={data.nav.participantCount}
>
	{@render children()}
</AppShell>
