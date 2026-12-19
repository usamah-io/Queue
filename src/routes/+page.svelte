<script lang="ts">
	import EnvNotice from '#lib/components/EnvNotice.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Queue — Antrian Interview Real-Time</title>
</svelte:head>

<section class="stack">
	<EnvNotice status={data.supabaseEnv} />

	<div class="card stack">
		<div class="row">
			<span class="badge">Tahap Fondasi</span>
			{#if data.supabaseEnv.configured}
				<span class="badge badge-ok">Env Supabase Terisi</span>
			{:else}
				<span class="badge badge-warn">Env Supabase Belum Diisi</span>
			{/if}
		</div>

		<h1>Queue — Antrian Interview Real-Time</h1>
		<p class="muted">
			Fondasi aplikasi web untuk pengelolaan antrian interview open recruitment. Fitur antrian
			(QR acara, check-in nomor urut, pemanggilan giliran, dan tautan Google Meet) akan dibangun
			pada tahap berikutnya di atas fondasi autentikasi dan PWA ini.
		</p>

		<div class="row">
			{#if data.user}
				<a class="btn btn-primary" href="/dashboard">Buka Dashboard</a>
			{:else}
				<a class="btn btn-primary" href="/login">Masuk dengan Google</a>
			{/if}
			<a class="btn btn-secondary" href="/api/health" target="_blank" rel="noreferrer">
				Cek /api/health
			</a>
		</div>
	</div>

	<div class="card stack">
		<h2>Status Fondasi</h2>
		<div class="status-grid">
			<div class="status-item">
				<span class="status-label">Autentikasi</span>
				<span class="status-value">
					{#if data.user}
						Masuk sebagai {data.user.email ?? 'Pengguna'}
					{:else if data.supabaseEnv.configured}
						Siap login Google (belum masuk)
					{:else}
						Menunggu env Supabase
					{/if}
				</span>
			</div>
			<div class="status-item">
				<span class="status-label">Supabase Secret (Server)</span>
				<span class="status-value">
					{data.hasSecretKey ? 'Terisi (khusus server)' : 'Belum diisi (opsional untuk login)'}
				</span>
			</div>
			<div class="status-item">
				<span class="status-label">Endpoint Kesehatan</span>
				<span class="status-value"><code>GET /api/health</code></span>
			</div>
		</div>
	</div>
</section>
