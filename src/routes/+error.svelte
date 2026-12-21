<script lang="ts">
	import { page } from '$app/state';
	import { ArrowLeft, TriangleAlert } from '@lucide/svelte';
</script>

<svelte:head>
	<title>{page.status} — Queue</title>
</svelte:head>

<section class="card card-centered stack" style="text-align: center; align-items: center;">
	<div class="error-badge" aria-hidden="true">
		<TriangleAlert size={26} />
	</div>

	<div class="stack-xs">
		<h1>
			{#if page.status === 403}
				Akses ditolak
			{:else if page.status === 404}
				Halaman tidak ditemukan
			{:else}
				Terjadi kesalahan ({page.status})
			{/if}
		</h1>
		<p class="muted">
			{page.error?.message || 'Halaman yang Anda cari tidak tersedia atau tidak dapat diakses.'}
		</p>
	</div>

	<a class="btn btn-primary" href="/dashboard">
		<ArrowLeft size={16} aria-hidden="true" />
		<span>Kembali ke Dashboard</span>
	</a>
</section>

<style>
	.error-badge {
		width: 56px;
		height: 56px;
		border-radius: 18px;
		background: var(--color-danger-bg);
		color: var(--color-danger-ink);
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
</style>
