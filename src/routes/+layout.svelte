<script lang="ts">
	import '@fontsource-variable/plus-jakarta-sans';
	import '../app.css';
	import { invalidate } from '$app/navigation';
	import { setLucideProps } from '@lucide/svelte/context';
	import AppShell from '#lib/components/AppShell.svelte';
	import type { LayoutProps } from './$types';

	setLucideProps({ strokeWidth: 1.75 });

	let { data, children }: LayoutProps = $props();

	$effect(() => {
		const supabase = data.supabase;
		if (!supabase) return;

		const initialExpiresAt = data.session?.expires_at;
		const {
			data: { subscription }
		} = supabase.auth.onAuthStateChange((event, newSession) => {
			if (
				event === 'SIGNED_IN' ||
				event === 'SIGNED_OUT' ||
				event === 'TOKEN_REFRESHED' ||
				newSession?.expires_at !== initialExpiresAt
			) {
				invalidate('supabase:auth');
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
