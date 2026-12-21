<script lang="ts">
	import { LoaderCircle, Radio, RefreshCw } from '@lucide/svelte';
	import type { QueueConnectionMode } from '#lib/realtime/queue-subscription.ts';

	interface Props {
		mode: QueueConnectionMode;
	}

	let { mode }: Props = $props();
</script>

<span
	class="conn-badge"
	class:conn-live={mode === 'live'}
	class:conn-polling={mode === 'polling'}
	class:conn-connecting={mode === 'connecting'}
	role="status"
	aria-live="polite"
>
	{#if mode === 'live'}
		<Radio size={14} aria-hidden="true" />
		<span>Langsung</span>
	{:else if mode === 'polling'}
		<RefreshCw size={14} aria-hidden="true" />
		<span>Menyegarkan berkala</span>
	{:else}
		<LoaderCircle size={14} aria-hidden="true" />
		<span>Menghubungkan...</span>
	{/if}
</span>

<style>
	.conn-badge {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0.3rem 0.72rem;
		border-radius: var(--radius-pill);
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: 1.2;
		border: 1px solid var(--color-border);
		white-space: nowrap;
	}

	.conn-live {
		background: var(--color-ok-bg);
		border-color: var(--color-ok-border);
		color: var(--color-ok-ink);
	}

	.conn-polling {
		background: var(--color-warn-bg);
		border-color: var(--color-warn-border);
		color: var(--color-warn-ink);
	}

	.conn-connecting {
		background: var(--color-surface-warm);
		border-color: var(--color-border);
		color: var(--color-ink-muted);
	}
</style>
