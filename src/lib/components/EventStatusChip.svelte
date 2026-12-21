<script lang="ts">
	import { DoorOpen, Lock } from '@lucide/svelte';
	import type { EventStatus } from '#lib/types/database.ts';

	interface Props {
		status: EventStatus;
	}

	let { status }: Props = $props();
</script>

<span class="event-chip event-{status}">
	{#if status === 'open'}
		<DoorOpen size={14} aria-hidden="true" />
		<span>Dibuka</span>
	{:else}
		<Lock size={14} aria-hidden="true" />
		<span>Ditutup</span>
	{/if}
</span>

<style>
	.event-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0.3rem 0.72rem;
		border-radius: var(--radius-pill);
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: 1.2;
		border: 1px solid transparent;
		white-space: nowrap;
	}

	.event-open {
		background: var(--event-open-bg);
		color: var(--event-open-ink);
		border-color: var(--event-open-border);
	}

	.event-closed {
		background: var(--event-closed-bg);
		color: var(--event-closed-ink);
		border-color: var(--event-closed-border);
	}
</style>
