<script lang="ts">
	import { CircleCheck, Info, TriangleAlert, X } from '@lucide/svelte';

	export type ToastVariant = 'ok' | 'info' | 'warn' | 'error';

	interface Props {
		open: boolean;
		message: string;
		title?: string;
		variant?: ToastVariant;
		durationMs?: number;
		onClose: () => void;
	}

	let {
		open,
		message,
		title,
		variant = 'ok',
		durationMs = 6000,
		onClose
	}: Props = $props();

	$effect(() => {
		if (!open || durationMs <= 0) return;

		const timer = setTimeout(() => {
			onClose();
		}, durationMs);

		return () => {
			clearTimeout(timer);
		};
	});
</script>

{#if open}
	<div class="toast-region">
		<div
			class="toast toast-{variant}"
			role={variant === 'error' ? 'alert' : 'status'}
			aria-live={variant === 'error' ? 'assertive' : 'polite'}
			aria-atomic="true"
		>
			<span class="toast-icon" aria-hidden="true">
				{#if variant === 'ok'}
					<CircleCheck size={20} />
				{:else if variant === 'warn' || variant === 'error'}
					<TriangleAlert size={20} />
				{:else}
					<Info size={20} />
				{/if}
			</span>

			<div class="toast-body">
				{#if title}
					<strong class="toast-title">{title}</strong>
				{/if}
				<p class="toast-message">{message}</p>
			</div>

			<button
				type="button"
				class="toast-close"
				aria-label="Tutup notifikasi"
				onclick={onClose}
			>
				<X size={18} aria-hidden="true" />
			</button>
		</div>
	</div>
{/if}

<style>
	.toast-region {
		position: fixed;
		left: 1rem;
		right: 1rem;
		bottom: calc(var(--bottom-bar-height) + 0.9rem);
		z-index: 60;
		display: flex;
		justify-content: center;
		pointer-events: none;
	}

	@media (min-width: 900px) {
		.toast-region {
			left: auto;
			right: 1.5rem;
			bottom: 1.5rem;
			justify-content: flex-end;
		}
	}

	.toast {
		pointer-events: auto;
		width: min(420px, 100%);
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.75rem 0.75rem 0.75rem 1rem;
		border-radius: var(--radius-panel);
		border: 1px solid var(--color-border);
		box-shadow: var(--shadow-modal);
	}

	.toast-ok {
		background: var(--color-ok-bg);
		border-color: var(--color-ok-border);
		color: var(--color-ok-ink);
	}

	.toast-info {
		background: var(--status-called-bg);
		border-color: var(--status-called-border);
		color: var(--status-called-ink);
	}

	.toast-warn {
		background: var(--color-warn-bg);
		border-color: var(--color-warn-border);
		color: var(--color-warn-ink);
	}

	.toast-error {
		background: var(--color-danger-bg);
		border-color: var(--color-danger-border);
		color: var(--color-danger-ink);
	}

	.toast-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding-top: 0.25rem;
		flex-shrink: 0;
	}

	.toast-body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding-block: 0.2rem;
	}

	.toast-title {
		font-size: var(--text-sm);
		font-weight: 700;
		line-height: 1.3;
	}

	.toast-message {
		font-size: var(--text-sm);
		line-height: 1.4;
		overflow-wrap: anywhere;
	}

	.toast-close {
		width: var(--touch-min);
		height: var(--touch-min);
		min-width: var(--touch-min);
		min-height: var(--touch-min);
		border-radius: var(--radius-pill);
		border: 0;
		background: transparent;
		color: inherit;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		flex-shrink: 0;
		transition: background-color 140ms ease;
	}

	.toast-close:hover {
		background: rgba(28, 25, 23, 0.08);
	}

	.toast-close:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}
</style>
