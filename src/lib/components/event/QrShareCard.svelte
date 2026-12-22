<script lang="ts">
	import QRCode from 'qrcode';
	import { PUBLIC_SITE_URL } from '$app/env/public';
	import { Check, Copy, Download, Maximize2, QrCode, X } from '@lucide/svelte';
	import { resolveJoinUrl } from '#lib/site-url.ts';

	interface Props {
		eventName: string;
		eventCode: string;
		fallbackOrigin?: string;
	}

	let { eventName, eventCode, fallbackOrigin = '' }: Props = $props();

	let browserOrigin = $state('');
	let qrDataUrl = $state<string | null>(null);
	let qrError = $state<string | null>(null);
	let copiedKind = $state<'code' | 'link' | null>(null);
	let downloading = $state(false);
	let fullscreenDialog = $state<HTMLDialogElement | null>(null);

	const effectiveOrigin = $derived(browserOrigin || fallbackOrigin);
	const joinUrl = $derived(resolveJoinUrl(eventCode, PUBLIC_SITE_URL, effectiveOrigin));

	$effect(() => {
		if (typeof window !== 'undefined') {
			browserOrigin = window.location.origin;
		}
	});

	$effect(() => {
		if (typeof window === 'undefined') return;
		const targetUrl = joinUrl;
		let cancelled = false;

		QRCode.toDataURL(targetUrl, {
			width: 560,
			margin: 2,
			errorCorrectionLevel: 'M',
			color: {
				dark: '#1C1917',
				light: '#FFFFFF'
			}
		})
			.then((url) => {
				if (!cancelled) {
					qrDataUrl = url;
					qrError = null;
				}
			})
			.catch(() => {
				if (!cancelled) {
					qrError = 'Gagal membuat gambar QR di browser.';
				}
			});

		return () => {
			cancelled = true;
		};
	});

	async function copyText(text: string, kind: 'code' | 'link') {
		if (typeof navigator === 'undefined' || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(text);
			copiedKind = kind;
			window.setTimeout(() => {
				if (copiedKind === kind) copiedKind = null;
			}, 1800);
		} catch {
			// Abaikan jika browser menolak akses clipboard.
		}
	}

	async function downloadQrPng() {
		if (downloading) return;
		downloading = true;

		try {
			const highResUrl = await QRCode.toDataURL(joinUrl, {
				width: 1024,
				margin: 3,
				errorCorrectionLevel: 'H',
				color: {
					dark: '#1C1917',
					light: '#FFFFFF'
				}
			});

			const link = document.createElement('a');
			link.href = highResUrl;
			link.download = `queue-qr-${eventCode.toLowerCase()}.png`;
			document.body.appendChild(link);
			link.click();
			link.remove();
		} catch {
			qrError = 'Gagal mengunduh file QR PNG.';
		} finally {
			downloading = false;
		}
	}

	function openFullscreen() {
		fullscreenDialog?.showModal();
	}

	function closeFullscreen() {
		fullscreenDialog?.close();
	}
</script>

<article class="card qr-card stack">
	<div class="row-between">
		<div class="stack-xs">
			<h2 class="row" style="gap: 0.5rem;">
				<QrCode size={20} aria-hidden="true" />
				<span>QR Check-in Peserta</span>
			</h2>
			<p class="muted" style="font-size: var(--text-sm);">
				Tampilkan QR ini di lokasi wawancara agar peserta bisa mengambil nomor urut.
			</p>
		</div>
	</div>

	<div class="qr-layout">
		<div class="qr-frame">
			{#if qrError}
				<p class="muted" style="font-size: var(--text-sm); text-align: center;">{qrError}</p>
			{:else if qrDataUrl}
				<img src={qrDataUrl} alt="Kode QR untuk {eventName}" class="qr-image" />
			{:else}
				<div class="skeleton qr-skeleton" aria-label="Membuat kode QR"></div>
			{/if}
		</div>

		<div class="qr-details stack-sm">
			<div class="detail-box">
				<span class="detail-label">Kode Acara</span>
				<div class="detail-row">
					<span class="code-big">{eventCode}</span>
					<button
						type="button"
						class="btn btn-soft"
						onclick={() => copyText(eventCode, 'code')}
					>
						{#if copiedKind === 'code'}
							<Check size={16} aria-hidden="true" />
							<span>Tersalin</span>
						{:else}
							<Copy size={16} aria-hidden="true" />
							<span>Salin</span>
						{/if}
					</button>
				</div>
			</div>

			<div class="detail-box">
				<span class="detail-label">Tautan Check-in</span>
				<div class="detail-row">
					<code class="join-link-text">{joinUrl}</code>
					<button
						type="button"
						class="btn btn-soft"
						onclick={() => copyText(joinUrl, 'link')}
					>
						{#if copiedKind === 'link'}
							<Check size={16} aria-hidden="true" />
							<span>Tersalin</span>
						{:else}
							<Copy size={16} aria-hidden="true" />
							<span>Salin</span>
						{/if}
					</button>
				</div>
			</div>

			<div class="row">
				<button
					type="button"
					class="btn btn-primary"
					disabled={!qrDataUrl || downloading}
					onclick={downloadQrPng}
				>
					<Download size={16} aria-hidden="true" />
					<span>{downloading ? 'Menyiapkan...' : 'Unduh QR PNG'}</span>
				</button>

				<button
					type="button"
					class="btn btn-secondary"
					disabled={!qrDataUrl}
					onclick={openFullscreen}
				>
					<Maximize2 size={16} aria-hidden="true" />
					<span>Layar Penuh</span>
				</button>
			</div>
		</div>
	</div>
</article>

<!-- Tampilan QR Layar Penuh untuk Proyektor / Monitor Lokasi -->
<dialog bind:this={fullscreenDialog} class="qr-fullscreen" aria-label="Tampilan QR layar penuh">
	<div class="qr-fullscreen-inner">
		<div class="qr-fullscreen-top">
			<span class="chip">Mode Layar Penuh</span>
			<button
				type="button"
				class="btn btn-secondary"
				onclick={closeFullscreen}
			>
				<X size={18} aria-hidden="true" />
				<span>Tutup</span>
			</button>
		</div>

		<div class="qr-fullscreen-center">
			<h1>{eventName}</h1>
			<p class="muted">Pindai QR di bawah untuk masuk dan mengambil nomor antrian</p>

			{#if qrDataUrl}
				<div class="qr-fullscreen-box">
					<img src={qrDataUrl} alt="Kode QR layar penuh {eventName}" class="qr-fullscreen-img" />
				</div>
			{/if}

			<div class="qr-fullscreen-code">{eventCode}</div>
			<code class="qr-fullscreen-url">{joinUrl}</code>
		</div>
	</div>
</dialog>

<style>
	.qr-layout {
		display: grid;
		gap: var(--space-5);
		grid-template-columns: minmax(0, 1fr);
		align-items: center;
	}

	@media (min-width: 680px) {
		.qr-layout {
			grid-template-columns: 220px minmax(0, 1fr);
		}
	}

	.qr-frame {
		background: var(--color-surface-warm);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-panel);
		padding: var(--space-3);
		display: grid;
		place-items: center;
		aspect-ratio: 1;
		max-width: 240px;
		width: 100%;
		margin: 0 auto;
	}

	.qr-image {
		width: 100%;
		height: 100%;
		display: block;
		border-radius: 14px;
		background: #ffffff;
	}

	.qr-skeleton {
		width: 100%;
		height: 100%;
		border-radius: 14px;
	}

	.qr-details {
		min-width: 0;
		max-width: 100%;
	}

	.detail-box {
		background: var(--color-canvas);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-panel);
		padding: var(--space-3) var(--space-4);
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		min-width: 0;
		max-width: 100%;
	}

	.detail-label {
		font-size: var(--text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-ink-subtle);
	}

	.detail-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.code-big {
		font-family: var(--font-mono);
		font-size: 1.45rem;
		font-weight: 800;
		letter-spacing: 0.1em;
		color: var(--color-ink);
	}

	.join-link-text {
		font-size: var(--text-sm);
		background: transparent;
		padding: 0;
		word-break: break-all;
	}

	/* Dialog layar penuh */
	dialog.qr-fullscreen {
		width: 100vw;
		height: 100dvh;
		max-width: 100vw;
		max-height: 100dvh;
		margin: 0;
		padding: 0;
		border: 0;
		background: var(--color-canvas);
		color: var(--color-ink);
	}

	dialog.qr-fullscreen::backdrop {
		background: var(--color-canvas);
	}

	.qr-fullscreen-inner {
		min-height: 100dvh;
		padding: var(--space-6);
		display: flex;
		flex-direction: column;
	}

	.qr-fullscreen-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.qr-fullscreen-center {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--space-4);
		padding: var(--space-4) 0;
	}

	.qr-fullscreen-box {
		background: #ffffff;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-card-lg);
		padding: var(--space-5);
		box-shadow: var(--shadow-card);
		width: min(380px, 78vw);
	}

	.qr-fullscreen-img {
		width: 100%;
		height: auto;
		display: block;
	}

	.qr-fullscreen-code {
		font-family: var(--font-mono);
		font-size: clamp(2rem, 5vw, 3rem);
		font-weight: 800;
		letter-spacing: 0.14em;
	}

	.qr-fullscreen-url {
		font-size: var(--text-base);
		padding: 0.45rem 0.9rem;
	}
</style>
