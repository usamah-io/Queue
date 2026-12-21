<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import type { SupabaseClient } from '@supabase/supabase-js';
	import { Check, Trash2, TriangleAlert, X } from '@lucide/svelte';
	import { formatSupabaseError } from '#lib/supabase/errors.ts';
	import type { Database, EventRow } from '#lib/types/database.ts';

	interface Props {
		supabase: SupabaseClient<Database> | null;
		event: EventRow;
		isAdmin: boolean;
		onChanged: () => Promise<void>;
	}

	let { supabase, event, isAdmin, onChanged }: Props = $props();

	let eventName = $state('');
	let savingName = $state(false);
	let feedbackError = $state<string | null>(null);
	let feedbackOk = $state<string | null>(null);

	let deleteDialog = $state<HTMLDialogElement | null>(null);
	let confirmCode = $state('');
	let deleting = $state(false);
	let deleteError = $state<string | null>(null);

	$effect(() => {
		eventName = event.name;
	});

	const canConfirmDelete = $derived(
		confirmCode.trim().toUpperCase() === event.code.toUpperCase() && !deleting
	);

	async function handleRename(e: SubmitEvent) {
		e.preventDefault();
		if (!supabase || !isAdmin) return;

		const trimmed = eventName.trim();
		if (!trimmed) {
			feedbackError = 'Nama acara tidak boleh kosong.';
			return;
		}
		if (trimmed.length > 120) {
			feedbackError = 'Nama acara maksimal 120 karakter.';
			return;
		}

		savingName = true;
		feedbackError = null;
		feedbackOk = null;

		try {
			const { error } = await supabase
				.from('events')
				.update({ name: trimmed })
				.eq('id', event.id);

			if (error) {
				feedbackError = formatSupabaseError(error, 'Gagal memperbarui nama acara.');
				return;
			}

			feedbackOk = 'Nama acara berhasil diperbarui.';
			await onChanged();
		} finally {
			savingName = false;
		}
	}

	function openDeleteDialog() {
		confirmCode = '';
		deleteError = null;
		deleteDialog?.showModal();
	}

	function closeDeleteDialog() {
		if (deleting) return;
		deleteDialog?.close();
	}

	async function handleDeleteEvent(e: SubmitEvent) {
		e.preventDefault();
		if (!supabase || !isAdmin || !canConfirmDelete) return;

		deleting = true;
		deleteError = null;

		try {
			const { error } = await supabase.rpc('delete_event_data', {
				event_id: event.id
			});

			if (error) {
				deleteError = formatSupabaseError(error, 'Gagal menghapus data acara.');
				deleting = false;
				return;
			}

			deleteDialog?.close();
			await invalidateAll();
			await goto('/dashboard');
		} catch (err) {
			deleteError = formatSupabaseError(err, 'Gagal menghubungi server saat menghapus acara.');
			deleting = false;
		}
	}
</script>

<div class="stack">
	{#if feedbackError}
		<div class="notice notice-error" role="alert">{feedbackError}</div>
	{/if}
	{#if feedbackOk}
		<div class="notice notice-ok" role="status">{feedbackOk}</div>
	{/if}

	{#if !isAdmin}
		<div class="notice notice-warn" role="status">
			Anda masuk sebagai <strong>Pewawancara</strong>. Hanya admin acara yang dapat mengubah nama
			atau menghapus data acara.
		</div>
	{:else}
		<article class="card stack-sm">
			<div class="stack-xs">
				<h2>Ubah Nama Acara</h2>
				<p class="muted" style="font-size: var(--text-sm);">
					Kode QR <code>{event.code}</code> tetap sama meski nama acara diubah.
				</p>
			</div>

			<form class="rename-form" onsubmit={handleRename}>
				<div class="field">
					<label class="field-label" for="settings-event-name">Nama Acara</label>
					<input
						id="settings-event-name"
						type="text"
						class="input"
						maxlength={120}
						required
						disabled={savingName}
						bind:value={eventName}
					/>
				</div>

				<div class="row">
					<button
						type="submit"
						class="btn btn-primary"
						disabled={savingName || !eventName.trim() || eventName.trim() === event.name}
					>
						<Check size={16} aria-hidden="true" />
						<span>{savingName ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
					</button>
				</div>
			</form>
		</article>

		<article class="danger-card stack-sm">
			<div class="stack-xs">
				<h2 class="row" style="gap: 0.5rem; color: var(--color-danger-ink);">
					<TriangleAlert size={20} aria-hidden="true" />
					<span>Hapus Data Acara</span>
				</h2>
				<p style="font-size: var(--text-sm); color: var(--color-danger-ink);">
					Gunakan fitur ini setelah interview selesai agar data peserta tidak disimpan lebih lama
					dari perlu. Tindakan ini menghapus permanen acara, seluruh ruang, daftar staf, entri
					antrian, dan tautan Google Meet.
				</p>
			</div>

			<div>
				<button type="button" class="btn btn-danger" onclick={openDeleteDialog}>
					<Trash2 size={16} aria-hidden="true" />
					<span>Hapus Data Acara</span>
				</button>
			</div>
		</article>
	{/if}
</div>

<dialog
	bind:this={deleteDialog}
	class="modal"
	aria-labelledby="delete-modal-title"
	oncancel={(e) => {
		if (deleting) e.preventDefault();
	}}
>
	<form class="stack" onsubmit={handleDeleteEvent}>
		<div class="row-between">
			<h2 id="delete-modal-title">Konfirmasi Hapus Acara</h2>
			<button
				type="button"
				class="btn btn-soft btn-icon"
				aria-label="Tutup dialog"
				disabled={deleting}
				onclick={closeDeleteDialog}
			>
				<X size={18} aria-hidden="true" />
			</button>
		</div>

		<div class="notice notice-error">
			Semua data untuk <strong>{event.name}</strong> (entri antrian, ruang, staf, dan link Meet) akan
			dihapus permanen dan tidak dapat dikembalikan.
		</div>

		{#if deleteError}
			<div class="notice notice-error" role="alert">{deleteError}</div>
		{/if}

		<div class="field">
			<label class="field-label" for="confirm-delete-code">
				Ketik kode acara <code>{event.code}</code> untuk konfirmasi
			</label>
			<input
				id="confirm-delete-code"
				type="text"
				class="input"
				placeholder={event.code}
				autocomplete="off"
				disabled={deleting}
				bind:value={confirmCode}
			/>
		</div>

		<div class="row" style="justify-content: flex-end;">
			<button
				type="button"
				class="btn btn-secondary"
				disabled={deleting}
				onclick={closeDeleteDialog}
			>
				Batal
			</button>
			<button type="submit" class="btn btn-danger" disabled={!canConfirmDelete}>
				<Trash2 size={16} aria-hidden="true" />
				<span>{deleting ? 'Menghapus...' : 'Hapus Permanen'}</span>
			</button>
		</div>
	</form>
</dialog>

<style>
	.rename-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		max-width: 520px;
	}

	.danger-card {
		background: var(--color-danger-bg);
		border: 1px solid var(--color-danger-border);
		border-radius: var(--radius-card);
		padding: var(--space-6);
	}
</style>
