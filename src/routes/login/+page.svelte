<script lang="ts">
	import EnvNotice from '#lib/components/EnvNotice.svelte';
	import { buildAuthCallbackUrl } from '#lib/auth/redirect.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let loading = $state(false);
	let clientError = $state<string | null>(null);

	const activeError = $derived(clientError ?? data.errorMessage);
	const googleDisabled = $derived(data.googleProviderEnabled === false);
	const canLogin = $derived(
		data.supabaseEnv.configured && Boolean(data.supabase) && !googleDisabled && !loading
	);

	async function handleGoogleLogin() {
		if (!data.supabase) {
			clientError = 'Klien Supabase belum siap karena variabel lingkungan belum diisi.';
			return;
		}

		if (googleDisabled) {
			clientError = 'Provider Google belum diaktifkan di Supabase Dashboard.';
			return;
		}

		loading = true;
		clientError = null;

		try {
			const redirectTo = buildAuthCallbackUrl(window.location.origin, data.next);

			const { error } = await data.supabase.auth.signInWithOAuth({
				provider: 'google',
				options: {
					redirectTo
				}
			});

			if (error) {
				clientError = `Gagal memulai login Google: ${error.message}`;
				loading = false;
			}
		} catch (err) {
			clientError =
				err instanceof Error
					? `Terjadi kesalahan saat menghubungi Supabase: ${err.message}`
					: 'Terjadi kesalahan yang tidak diketahui saat memulai login Google.';
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>Masuk — Queue</title>
</svelte:head>

<section class="card card-centered login-card stack">
	<div class="stack" style="gap: 0.45rem;">
		<h1>Masuk ke Queue</h1>
		<p class="muted">
			Gunakan akun Google Anda untuk mengakses dashboard. Sesi dikelola aman melalui cookie server
			Supabase.
		</p>
	</div>

	<EnvNotice status={data.supabaseEnv} />

	{#if data.supabaseEnv.configured && googleDisabled}
		<aside class="notice notice-warn" role="alert">
			<div class="notice-title">Provider Google belum diaktifkan di Supabase</div>
			<p class="notice-body">
				Koneksi ke proyek Supabase sudah benar, tetapi provider <strong>Google</strong> masih nonaktif
				di pengaturan Auth Supabase Anda.
			</p>
			<ol class="notice-list">
				<li>
					Buat OAuth Client ID (<em>Web application</em>) di Google Cloud Console dengan
					<strong>Authorized redirect URI</strong>:
					{#if data.supabaseCallbackUrl}
						<code>{data.supabaseCallbackUrl}</code>
					{/if}
				</li>
				<li>
					Buka <strong>Supabase Dashboard &rarr; Authentication &rarr; Sign In / Providers &rarr; Google</strong>,
					aktifkan provider, masukkan <strong>Client ID</strong> dan <strong>Client Secret</strong>,
					lalu klik <strong>Save</strong>.
				</li>
				<li>
					Pastikan <code>http://localhost:5173/auth/callback</code> terdaftar di
					<strong>Authentication &rarr; URL Configuration &rarr; Redirect URLs</strong>, lalu muat
					ulang halaman ini.
				</li>
			</ol>
		</aside>
	{/if}

	{#if activeError}
		<div class="notice notice-error" role="alert">
			<div class="notice-title">Proses masuk belum berhasil</div>
			<p>{activeError}</p>
		</div>
	{/if}

	<button type="button" class="btn btn-google" disabled={!canLogin} onclick={handleGoogleLogin}>
		<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
			<path
				fill="#4285F4"
				d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
			/>
			<path
				fill="#34A853"
				d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.14-4.06 1.14-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
			/>
			<path
				fill="#FBBC05"
				d="M5.29 14.28A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.28v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l4-3.1Z"
			/>
			<path
				fill="#EA4335"
				d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l4 3.1c.94-2.84 3.59-4.95 6.71-4.95Z"
			/>
		</svg>
		<span>
			{#if loading}
				Mengarahkan ke Google...
			{:else if activeError}
				Coba masuk lagi
			{:else}
				Masuk dengan Google
			{/if}
		</span>
	</button>

	<p class="muted" style="font-size: 0.84rem;">
		Hanya nama dan email akun Google yang digunakan untuk mengidentifikasi sesi Anda.
	</p>
</section>

<style>
	@media (max-width: 639px) {
		.login-card {
			margin: var(--space-3) auto;
			padding: var(--space-5);
		}
	}
</style>
