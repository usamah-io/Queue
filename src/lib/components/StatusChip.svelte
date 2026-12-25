<script lang="ts">
	import { BellRing, CircleCheck, CircleX, Clock, Play, SkipForward } from '@lucide/svelte';
	import type { QueueEntryStatus } from '#lib/types/database.ts';

	interface Props {
		status: QueueEntryStatus;
	}

	let { status }: Props = $props();

	const STATUS_LABELS: Record<QueueEntryStatus, string> = {
		waiting: 'Menunggu',
		called: 'Dipanggil',
		in_progress: 'Sedang',
		done: 'Selesai',
		skipped: 'Dilewati',
		cancelled: 'Dibatalkan'
	};

	const label = $derived(STATUS_LABELS[status]);
</script>

<span class="status-chip status-{status}">
	{#if status === 'waiting'}
		<Clock size={14} aria-hidden="true" />
	{:else if status === 'called'}
		<BellRing size={14} aria-hidden="true" />
	{:else if status === 'in_progress'}
		<Play size={14} aria-hidden="true" />
	{:else if status === 'done'}
		<CircleCheck size={14} aria-hidden="true" />
	{:else if status === 'cancelled'}
		<CircleX size={14} aria-hidden="true" />
	{:else}
		<SkipForward size={14} aria-hidden="true" />
	{/if}
	<span>{label}</span>
</span>

<style>
	.status-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0.32rem 0.72rem;
		border-radius: var(--radius-pill);
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: 1.2;
		border: 1px solid transparent;
		white-space: nowrap;
	}

	.status-waiting {
		background: var(--status-waiting-bg);
		color: var(--status-waiting-ink);
		border-color: var(--status-waiting-border);
	}

	.status-called {
		background: var(--status-called-bg);
		color: var(--status-called-ink);
		border-color: var(--status-called-border);
	}

	.status-in_progress {
		background: var(--status-in-progress-bg);
		color: var(--status-in-progress-ink);
		border-color: var(--status-in-progress-border);
	}

	.status-done {
		background: var(--status-done-bg);
		color: var(--status-done-ink);
		border-color: var(--status-done-border);
	}

	.status-skipped {
		background: var(--status-skipped-bg);
		color: var(--status-skipped-ink);
		border-color: var(--status-skipped-border);
	}

	.status-cancelled {
		background: var(--status-cancelled-bg);
		color: var(--status-cancelled-ink);
		border-color: var(--status-cancelled-border);
	}
</style>
