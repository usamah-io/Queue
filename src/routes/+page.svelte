<script lang="ts">
	import { ArrowRight, QrCode, ShieldCheck, Users } from '@lucide/svelte';
	import EnvNotice from '#lib/components/EnvNotice.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Queue — Antrian Interview Real-Time</title>
</svelte:head>

<section class="stack">
	<EnvNotice status={data.supabaseEnv} />

	<div class="hero-bento">
		<div class="hero-main card stack">
			<div class="row">
				<span class="chip chip-ok">Antrian Real-Time</span>
				{#if !data.supabaseEnv.configured}
					<span class="chip chip-warn">Env Belum Diisi</span>
				{/if}
			</div>

			<h1>Atur antrian interview tanpa bingung urutan kedatangan.</h1>
			<p class="muted">
				Peserta cukup pindai QR acara dan masuk dengan Google untuk mendapat nomor urut berbasis
				waktu server. Panitia dan pewawancara memanggil giliran dengan tertib dari satu tempat.
			</p>

			<div class="row">
				{#if data.user}
					<a class="btn btn-primary" href="/dashboard">
						<span>Buka Dashboard</span>
						<ArrowRight size={16} aria-hidden="true" />
					</a>
				{:else}
					<a class="btn btn-primary" href="/login">
						<span>Masuk dengan Google</span>
						<ArrowRight size={16} aria-hidden="true" />
					</a>
				{/if}
			</div>
		</div>

		<div class="hero-side">
			<div class="bento-tile tile-sky">
				<div class="tile-icon">
					<QrCode size={20} aria-hidden="true" />
				</div>
				<h3>Check-in lewat QR</h3>
				<p>Nomor urut tercatat otomatis berdasarkan waktu server, satu akun per acara.</p>
			</div>

			<div class="bento-tile tile-butter">
				<div class="tile-icon">
					<Users size={20} aria-hidden="true" />
				</div>
				<h3>Status Langsung</h3>
				<p>Pantau posisi dan ruang interview tanpa perlu menebak giliran.</p>
			</div>

			<div class="bento-tile tile-mint">
				<div class="tile-icon">
					<ShieldCheck size={20} aria-hidden="true" />
				</div>
				<h3>Privasi Terjaga</h3>
				<p>Email tidak ditampilkan ke peserta lain; link Meet hanya untuk yang dipanggil.</p>
			</div>
		</div>
	</div>
</section>

<style>
	.hero-bento {
		display: grid;
		gap: var(--space-5);
		grid-template-columns: 1fr;
	}

	.hero-main {
		border-radius: var(--radius-card-lg);
		padding: var(--space-8);
		justify-content: center;
	}

	.hero-side {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: 1fr;
	}

	.bento-tile {
		border-radius: var(--radius-card);
		padding: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.bento-tile p {
		font-size: var(--text-sm);
		opacity: 0.88;
	}

	.tile-icon {
		width: 40px;
		height: 40px;
		border-radius: 14px;
		background: var(--color-surface);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		margin-bottom: 0.2rem;
	}

	.tile-sky {
		background: var(--pastel-sky-bg);
		color: var(--pastel-sky-ink);
	}

	.tile-butter {
		background: var(--pastel-butter-bg);
		color: var(--pastel-butter-ink);
	}

	.tile-mint {
		background: var(--pastel-mint-bg);
		color: var(--pastel-mint-ink);
	}

	@media (min-width: 820px) {
		.hero-bento {
			grid-template-columns: 1.25fr 1fr;
			align-items: stretch;
		}
	}
</style>
