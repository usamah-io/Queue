<script lang="ts">
	import { Download } from '@lucide/svelte';

	interface BeforeInstallPromptEvent extends Event {
		readonly platforms: string[];
		readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
		prompt(): Promise<void>;
	}

	interface Props {
		fullWidth?: boolean;
		compactOnMobile?: boolean;
	}

	let { fullWidth = false, compactOnMobile = false }: Props = $props();

	let deferredPrompt = $state<BeforeInstallPromptEvent | null>(null);
	let installing = $state(false);
	let installed = $state(false);

	$effect(() => {
		if (typeof window === 'undefined') return;

		const isStandalone =
			window.matchMedia('(display-mode: standalone)').matches ||
			('standalone' in navigator && Boolean((navigator as { standalone?: boolean }).standalone));

		if (isStandalone) {
			installed = true;
			return;
		}

		const handleBeforeInstallPrompt = (event: Event) => {
			event.preventDefault();
			deferredPrompt = event as BeforeInstallPromptEvent;
		};

		const handleAppInstalled = () => {
			installed = true;
			deferredPrompt = null;
			installing = false;
		};

		window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
		window.addEventListener('appinstalled', handleAppInstalled);

		return () => {
			window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
			window.removeEventListener('appinstalled', handleAppInstalled);
		};
	});

	async function handleInstall() {
		if (!deferredPrompt || installing) return;

		installing = true;
		try {
			await deferredPrompt.prompt();
			const choice = await deferredPrompt.userChoice;
			if (choice.outcome === 'accepted') {
				installed = true;
			}
		} finally {
			deferredPrompt = null;
			installing = false;
		}
	}
</script>

{#if deferredPrompt && !installed}
	<button
		type="button"
		class="btn btn-brand install-btn"
		class:full-width={fullWidth}
		class:compact-mobile={compactOnMobile}
		title={installing ? 'Memasang aplikasi...' : 'Pasang Aplikasi'}
		disabled={installing}
		onclick={handleInstall}
	>
		<Download size={17} aria-hidden="true" />
		<span class="install-label">{installing ? 'Memasang...' : 'Pasang Aplikasi'}</span>
	</button>
{/if}

<style>
	.install-btn {
		white-space: nowrap;
		flex-shrink: 0;
	}

	.full-width {
		width: 100%;
	}

	@media (max-width: 639px) {
		.compact-mobile {
			width: var(--touch-min);
			min-width: var(--touch-min);
			height: var(--touch-min);
			padding: 0;
		}

		.compact-mobile .install-label {
			position: absolute;
			width: 1px;
			height: 1px;
			padding: 0;
			margin: -1px;
			overflow: hidden;
			clip: rect(0, 0, 0, 0);
			white-space: nowrap;
			border: 0;
		}
	}
</style>
