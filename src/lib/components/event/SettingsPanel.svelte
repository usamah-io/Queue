<script lang="ts">
	import { goto, invalidate } from '$app/navigation';
	import type { SupabaseClient } from '@supabase/supabase-js';
	import { Check, Trash2, TriangleAlert } from '@lucide/svelte';
	import DeleteEventDialog, {
		type DeletableEventTarget
	} from '#lib/components/DeleteEventDialog.svelte';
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
	let deleteTarget = $state<DeletableEventTarget | null>(null);

	$effect(() => {
		eventName = event.name;
	});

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
			await Promise.all([onChanged(), invalidate('app:nav')]);
		} finally {
			savingName = false;
		}
	}

	async function handleEventDeleted() {
		await Promise.all([invalidate('app:dashboard'), invalidate('app:nav')]);
		await goto('/dashboard');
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
			atau menghapus acara.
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
					<span>Hapus Acara</span>
				</h2>
				<p style="font-size: var(--text-sm); color: var(--color-danger-ink);">
					Gunakan fitur ini setelah interview selesai agar data peserta tidak disimpan lebih lama
					dari perlu. Tindakan ini menghapus permanen acara, seluruh ruang, daftar staf, entri
					antrian, dan tautan rapat.
				</p>
			</div>

			<div>
				<button
					type="button"
					class="btn btn-danger"
					onclick={() => (deleteTarget = { id: event.id, name: event.name })}
				>
					<Trash2 size={16} aria-hidden="true" />
					<span>Hapus Acara</span>
				</button>
			</div>
		</article>
	{/if}
</div>

<DeleteEventDialog
	{supabase}
	event={deleteTarget}
	onClose={() => (deleteTarget = null)}
	onDeleted={handleEventDeleted}
/>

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
