<script lang="ts">
	import { ArrowRight, QrCode, ShieldCheck, Users } from '@lucide/svelte';
	import EnvNotice from '#lib/components/EnvNotice.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Queue — Antrian Interview Real-Time</title>
</svelte:head>

<section class="landing">
	<EnvNotice status={data.supabaseEnv} />

	<div class="hero-bento">
		<div class="hero-main card">
			{#if !data.supabaseEnv.configured}
				<div class="row">
					<span class="chip chip-warn">Env Belum Diisi</span>
				</div>
			{/if}

			<h1 class="hero-title">Atur antrian interview tanpa bingung urutan kedatangan.</h1>
			<p class="hero-desc muted">
				Peserta cukup pindai QR acara dan masuk dengan Google untuk mendapat nomor urut berbasis
				waktu server. Panitia dan pewawancara memanggil giliran dengan tertib dari satu tempat.
			</p>

			<div class="hero-actions">
				{#if data.user}
					<a class="btn btn-primary hero-cta" href="/dashboard">
						<span>Buka Dashboard</span>
						<ArrowRight size={16} aria-hidden="true" />
					</a>
				{:else}
					<a class="btn btn-primary hero-cta" href="/login">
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
				<div class="tile-body">
					<h3>Check-in lewat QR</h3>
					<p>Nomor urut tercatat otomatis berdasarkan waktu server, satu akun per acara.</p>
				</div>
			</div>

			<div class="bento-tile tile-butter">
				<div class="tile-icon">
					<Users size={20} aria-hidden="true" />
				</div>
				<div class="tile-body">
					<h3>Status Langsung</h3>
					<p>Pantau posisi dan ruang interview tanpa perlu menebak giliran.</p>
				</div>
			</div>

			<div class="bento-tile tile-mint">
				<div class="tile-icon">
					<ShieldCheck size={20} aria-hidden="true" />
				</div>
				<div class="tile-body">
					<h3>Privasi Terjaga</h3>
					<p>Email tidak ditampilkan ke peserta lain; link Meet hanya untuk yang dipanggil.</p>
				</div>
			</div>
		</div>
	</div>
</section>

<style>
	.landing {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		padding-bottom: env(safe-area-inset-bottom, 0px);
	}

	.hero-bento {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: minmax(0, 1fr);
	}

	.hero-main {
		border-radius: var(--radius-card);
		padding: var(--space-5);
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: var(--space-4);
	}

	.hero-title {
		font-size: clamp(1.32rem, 5.4vw, 1.62rem);
		line-height: 1.24;
	}

	.hero-desc {
		font-size: 0.92rem;
		line-height: 1.56;
	}

	.hero-actions {
		display: flex;
		margin-top: 0.2rem;
	}

	.hero-cta {
		width: 100%;
		min-height: 48px;
	}

	.hero-side {
		display: grid;
		gap: var(--space-3);
		grid-template-columns: minmax(0, 1fr);
	}

	.bento-tile {
		border-radius: var(--radius-panel);
		padding: 0.95rem 1rem;
		display: flex;
		flex-direction: row;
		align-items: flex-start;
		gap: 0.85rem;
	}

	.tile-body {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		min-width: 0;
	}

	.bento-tile h3 {
		font-size: 0.98rem;
		line-height: 1.3;
	}

	.bento-tile p {
		font-size: 0.84rem;
		line-height: 1.48;
		opacity: 0.88;
	}

	.tile-icon {
		width: 40px;
		height: 40px;
		border-radius: 13px;
		background: var(--color-surface);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		margin-top: 0.1rem;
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
		.landing {
			gap: var(--space-5);
			padding-bottom: 0;
		}

		.hero-bento {
			grid-template-columns: 1.25fr 1fr;
			align-items: stretch;
			gap: var(--space-5);
		}

		.hero-main {
			border-radius: var(--radius-card-lg);
			padding: var(--space-8);
			gap: var(--space-5);
		}

		.hero-title {
			font-size: var(--text-2xl);
			line-height: 1.22;
		}

		.hero-desc {
			font-size: var(--text-base);
			line-height: 1.55;
		}

		.hero-actions {
			margin-top: 0;
		}

		.hero-cta {
			width: auto;
			min-height: var(--touch-min);
		}

		.hero-side {
			gap: var(--space-4);
		}

		.bento-tile {
			border-radius: var(--radius-card);
			padding: var(--space-5);
			flex-direction: column;
			align-items: stretch;
			gap: 0.45rem;
		}

		.tile-body {
			gap: 0.45rem;
		}

		.bento-tile h3 {
			font-size: var(--text-lg);
			line-height: 1.22;
		}

		.bento-tile p {
			font-size: var(--text-sm);
			line-height: 1.55;
		}

		.tile-icon {
			border-radius: 14px;
			margin-top: 0;
			margin-bottom: 0.2rem;
		}
	}
</style>
