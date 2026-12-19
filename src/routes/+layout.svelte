<script lang="ts">
	import '../app.css';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import favicon from '#lib/assets/favicon.svg';
	import InstallAppButton from '#lib/components/InstallAppButton.svelte';
	import type { LayoutProps } from './$types';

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

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<div class="app-shell">
	<header class="topbar">
		<div class="topbar-inner">
			<a class="brand" href="/">
				<span class="brand-mark" aria-hidden="true">Q</span>
				<span>Queue</span>
			</a>

			<nav class="nav-actions" aria-label="Navigasi utama">
				<a class="nav-link" href="/" aria-current={page.url.pathname === '/' ? 'page' : undefined}>
					Beranda
				</a>
				{#if data.user}
					<a
						class="nav-link"
						href="/dashboard"
						aria-current={page.url.pathname === '/dashboard' ? 'page' : undefined}
					>
						Dashboard
					</a>
				{:else}
					<a
						class="nav-link"
						href="/login"
						aria-current={page.url.pathname === '/login' ? 'page' : undefined}
					>
						Masuk
					</a>
				{/if}
				<InstallAppButton />
			</nav>
		</div>
	</header>

	<main class="main-container">
		{@render children()}
	</main>

	<footer class="footer">
		Queue — Fondasi Aplikasi Antrian Interview Real-Time
	</footer>
</div>
