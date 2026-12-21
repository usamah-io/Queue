<script lang="ts">
	import { Download } from '@lucide/svelte';

	interface BeforeInstallPromptEvent extends Event {
		readonly platforms: string[];
		readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
		prompt(): Promise<void>;
	}

	interface Props {
		fullWidth?: boolean;
	}

	let { fullWidth = false }: Props = $props();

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
		class="btn btn-brand"
		class:full-width={fullWidth}
		disabled={installing}
		onclick={handleInstall}
	>
		<Download size={16} aria-hidden="true" />
		<span>{installing ? 'Memasang...' : 'Pasang Aplikasi'}</span>
	</button>
{/if}

<style>
	.full-width {
		width: 100%;
	}
</style>
