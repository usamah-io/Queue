<script lang="ts">
	import type { SupabaseClient } from '@supabase/supabase-js';
	import { Trash2, X } from '@lucide/svelte';
	import { formatSupabaseError } from '#lib/supabase/errors.ts';
	import type { Database } from '#lib/types/database.ts';

	export interface DeletableEventTarget {
		id: string;
		name: string;
	}

	interface Props {
		supabase: SupabaseClient<Database> | null;
		event: DeletableEventTarget | null;
		onClose: () => void;
		onDeleted: (eventId: string) => Promise<void> | void;
	}

	let { supabase, event, onClose, onDeleted }: Props = $props();

	let dialogEl = $state<HTMLDialogElement | null>(null);
	let confirmName = $state('');
	let deleting = $state(false);
	let deleteError = $state<string | null>(null);

	$effect(() => {
		if (event) {
			confirmName = '';
			deleteError = null;
			deleting = false;
			if (dialogEl && !dialogEl.open) {
				dialogEl.showModal();
			}
		} else if (dialogEl?.open) {
			dialogEl.close();
		}
	});

	const canConfirmDelete = $derived(
		Boolean(event && confirmName.trim() === event.name.trim() && !deleting)
	);

	function handleCancel() {
		if (deleting) return;
		if (dialogEl?.open) {
			dialogEl.close();
		}
		onClose();
	}

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (!supabase || !event || !canConfirmDelete) return;

		deleting = true;
		deleteError = null;

		try {
			const { error } = await supabase.rpc('delete_event_data', {
				event_id: event.id
			});

			if (error) {
				deleteError = formatSupabaseError(error, 'Gagal menghapus acara.');
				deleting = false;
				return;
			}

			const deletedId = event.id;
			if (dialogEl?.open) {
				dialogEl.close();
			}
			deleting = false;
			onClose();
			await onDeleted(deletedId);
		} catch (err) {
			deleteError = formatSupabaseError(err, 'Gagal menghubungi server saat menghapus acara.');
			deleting = false;
		}
	}
</script>

<dialog
	bind:this={dialogEl}
	class="modal"
	aria-labelledby="delete-event-modal-title"
	oncancel={(e) => {
		if (deleting) {
			e.preventDefault();
			return;
		}
		onClose();
	}}
>
	{#if event}
		<form class="stack" onsubmit={handleSubmit}>
			<div class="row-between">
				<h2 id="delete-event-modal-title">Hapus Acara</h2>
				<button
					type="button"
					class="btn btn-soft btn-icon"
					aria-label="Tutup dialog"
					disabled={deleting}
					onclick={handleCancel}
				>
					<X size={18} aria-hidden="true" />
				</button>
			</div>

			<div class="notice notice-error">
				Semua data untuk <strong>{event.name}</strong> (acara, ruang, staf, entri antrian, dan link
				rapat) akan dihapus permanen dan tidak dapat dikembalikan.
			</div>

			{#if deleteError}
				<div class="notice notice-error" role="alert">{deleteError}</div>
			{/if}

			<div class="field">
				<label class="field-label" for="confirm-delete-event-name">
					Ketik nama acara <strong>{event.name}</strong> untuk konfirmasi
				</label>
				<input
					id="confirm-delete-event-name"
					type="text"
					class="input"
					placeholder={event.name}
					autocomplete="off"
					disabled={deleting}
					bind:value={confirmName}
				/>
			</div>

			<div class="row" style="justify-content: flex-end;">
				<button
					type="button"
					class="btn btn-secondary"
					disabled={deleting}
					onclick={handleCancel}
				>
					Batal
				</button>
				<button type="submit" class="btn btn-danger" disabled={!canConfirmDelete}>
					<Trash2 size={16} aria-hidden="true" />
					<span>{deleting ? 'Menghapus...' : 'Hapus Permanen'}</span>
				</button>
			</div>
		</form>
	{/if}
</dialog>
