<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let signingOut = $state(false);

	const initial = $derived(data.profile.name.trim().charAt(0).toUpperCase() || 'Q');
</script>

<svelte:head>
	<title>Dashboard — Queue</title>
</svelte:head>

<section class="stack">
	<div class="card stack">
		<div class="row" style="justify-content: space-between;">
			<div class="profile-header">
				{#if data.profile.avatarUrl}
					<img
						class="avatar"
						src={data.profile.avatarUrl}
						alt={data.profile.name}
						referrerpolicy="no-referrer"
					/>
				{:else}
					<div class="avatar" aria-hidden="true">{initial}</div>
				{/if}

				<div>
					<h1>Halo, {data.profile.name}</h1>
					<p class="muted">Sesi Anda tervalidasi melalui server Supabase.</p>
				</div>
			</div>

			<form
				method="POST"
				action="?/signout"
				use:enhance={() => {
					signingOut = true;
					return async ({ update }) => {
						await update();
						signingOut = false;
					};
				}}
			>
				<button type="submit" class="btn btn-danger" disabled={signingOut}>
					{signingOut ? 'Keluar...' : 'Keluar'}
				</button>
			</form>
		</div>

		<div class="profile-meta">
			<div class="meta-box">
				<div class="meta-label">Nama</div>
				<div class="meta-value">{data.profile.name}</div>
			</div>
			<div class="meta-box">
				<div class="meta-label">Email</div>
				<div class="meta-value">{data.profile.email}</div>
			</div>
		</div>
	</div>

	<div class="card stack" style="gap: 0.65rem;">
		<h2>Tahap Fondasi Selesai</h2>
		<p class="muted">
			Halaman ini dilindungi oleh pemeriksaan sesi sisi server (<code>getUser()</code>). Fitur
			antrian interview, check-in QR, dan ruang wawancara belum dibangun pada tahap ini.
		</p>
	</div>
</section>
