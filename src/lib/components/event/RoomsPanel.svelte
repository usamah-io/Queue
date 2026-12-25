<script lang="ts">
	import type { SupabaseClient } from '@supabase/supabase-js';
	import { Check, Copy, DoorClosed, Link2, Pencil, Plus, Trash2, X } from '@lucide/svelte';
	import { getMeetingProviderLabel, validateMeetingLink } from '#lib/queue/meeting-link.ts';
	import { formatSupabaseError } from '#lib/supabase/errors.ts';
	import type { Database, StaffRoomRow, TablesInsert, TablesUpdate } from '#lib/types/database.ts';

	interface Props {
		supabase: SupabaseClient<Database> | null;
		eventId: string;
		isAdmin: boolean;
		rooms: StaffRoomRow[];
		onChanged: () => Promise<void>;
	}

	let { supabase, eventId, isAdmin, rooms, onChanged }: Props = $props();

	let newRoomName = $state('');
	let newRoomLink = $state('');
	let adding = $state(false);

	let editingId = $state<string | null>(null);
	let editingName = $state('');
	let editingLink = $state('');
	let savingEdit = $state(false);

	let confirmingDeleteId = $state<string | null>(null);
	let deletingId = $state<string | null>(null);
	let copiedRoomId = $state<string | null>(null);
	let feedbackError = $state<string | null>(null);
	let feedbackOk = $state<string | null>(null);

	function clearFeedback() {
		feedbackError = null;
		feedbackOk = null;
	}

	async function copyLink(roomId: string, url: string) {
		if (typeof navigator === 'undefined' || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(url);
			copiedRoomId = roomId;
			window.setTimeout(() => {
				if (copiedRoomId === roomId) copiedRoomId = null;
			}, 1800);
		} catch {
			// Abaikan bila clipboard tidak tersedia
		}
	}

	async function handleAddRoom(event: SubmitEvent) {
		event.preventDefault();
		if (!supabase || !isAdmin) return;

		const trimmedName = newRoomName.trim();
		if (!trimmedName) {
			feedbackError = 'Nama ruang wajib diisi.';
			return;
		}

		const trimmedLink = newRoomLink.trim();
		let validatedLink: string | null = null;
		if (trimmedLink) {
			const check = validateMeetingLink(trimmedLink);
			if (!check.valid) {
				feedbackError = check.error;
				return;
			}
			validatedLink = check.url;
		}

		adding = true;
		clearFeedback();

		try {
			const payload: TablesInsert<'rooms'> = {
				event_id: eventId,
				name: trimmedName
			};
			if (validatedLink !== null) {
				payload.default_meet_link = validatedLink;
			}

			const { error } = await supabase.from('rooms').insert(payload);

			if (error) {
				feedbackError = formatSupabaseError(error, 'Gagal menambahkan ruang.');
				return;
			}

			newRoomName = '';
			newRoomLink = '';
			feedbackOk = `Ruang "${trimmedName}" berhasil ditambahkan.`;
			await onChanged();
		} finally {
			adding = false;
		}
	}

	function startEdit(room: StaffRoomRow) {
		clearFeedback();
		confirmingDeleteId = null;
		editingId = room.id;
		editingName = room.name;
		editingLink = room.default_meet_link ?? '';
	}

	function cancelEdit() {
		editingId = null;
		editingName = '';
		editingLink = '';
	}

	async function handleSaveEdit(room: StaffRoomRow) {
		if (!supabase || !isAdmin) return;

		const trimmedName = editingName.trim();
		if (!trimmedName) {
			feedbackError = 'Nama ruang tidak boleh kosong.';
			return;
		}

		const trimmedLink = editingLink.trim();
		let nextLink: string | null = null;
		if (trimmedLink) {
			const check = validateMeetingLink(trimmedLink);
			if (!check.valid) {
				feedbackError = check.error;
				return;
			}
			nextLink = check.url;
		}

		savingEdit = true;
		clearFeedback();

		try {
			const linkChanged = (room.default_meet_link ?? null) !== nextLink;
			const updatePayload: TablesUpdate<'rooms'> = { name: trimmedName };
			if (linkChanged) {
				updatePayload.default_meet_link = nextLink;
			}

			const { error } = await supabase.from('rooms').update(updatePayload).eq('id', room.id);

			if (error) {
				feedbackError = formatSupabaseError(error, 'Gagal memperbarui ruang.');
				return;
			}

			editingId = null;
			editingName = '';
			editingLink = '';
			feedbackOk = 'Data ruang berhasil diperbarui.';
			await onChanged();
		} finally {
			savingEdit = false;
		}
	}

	async function handleDeleteRoom(room: StaffRoomRow) {
		if (!supabase || !isAdmin) return;

		deletingId = room.id;
		clearFeedback();

		try {
			const { error } = await supabase.from('rooms').delete().eq('id', room.id);

			if (error) {
				feedbackError = formatSupabaseError(error, 'Gagal menghapus ruang.');
				return;
			}

			confirmingDeleteId = null;
			feedbackOk = `Ruang "${room.name}" dihapus.`;
			await onChanged();
		} finally {
			deletingId = null;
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

	{#if isAdmin}
		<article class="card stack-sm">
			<div class="stack-xs">
				<h2>Tambah Ruang Interview</h2>
				<p class="muted" style="font-size: var(--text-sm);">
					Ruang dipakai saat staf memanggil giliran peserta. Anda dapat mengisi link rapat default
					(Google Meet atau Zoom) agar otomatis diberikan saat peserta dipanggil ke ruang ini.
				</p>
			</div>

			<form class="add-room-form" onsubmit={handleAddRoom}>
				<div class="field">
					<label class="field-label" for="new-room-name">Nama Ruang</label>
					<input
						id="new-room-name"
						type="text"
						class="input"
						placeholder="Contoh: Ruang Interview 1"
						maxlength={80}
						required
						disabled={adding}
						bind:value={newRoomName}
					/>
				</div>

				<div class="field">
					<label class="field-label" for="new-room-link">Link Rapat Default (Opsional)</label>
					<input
						id="new-room-link"
						type="text"
						inputmode="url"
						autocapitalize="off"
						autocomplete="off"
						spellcheck="false"
						class="input"
						placeholder="meet.google.com/... atau https://us02web.zoom.us/j/..."
						maxlength={500}
						disabled={adding}
						bind:value={newRoomLink}
					/>
				</div>

				<div class="add-room-submit">
					<button type="submit" class="btn btn-primary" disabled={adding || !newRoomName.trim()}>
						<Plus size={16} aria-hidden="true" />
						<span>{adding ? 'Menambah...' : 'Tambah Ruang'}</span>
					</button>
				</div>
			</form>
		</article>
	{:else}
		<div class="notice notice-warn" role="status">
			Anda masuk sebagai <strong>Pewawancara</strong>. Hanya admin acara yang dapat menambah,
			mengubah, atau menghapus ruang.
		</div>
	{/if}

	<article class="card stack-sm">
		<div class="row-between">
			<h2>Daftar Ruang</h2>
			<span class="chip">{rooms.length} ruang</span>
		</div>

		{#if rooms.length === 0}
			<div class="empty-inline">
				<DoorClosed size={22} aria-hidden="true" />
				<p class="muted">Belum ada ruang interview untuk acara ini.</p>
			</div>
		{:else}
			<ul class="room-list">
				{#each rooms as room (room.id)}
					<li class="room-item">
						{#if editingId === room.id}
							<form
								class="edit-room-form"
								onsubmit={(e) => {
									e.preventDefault();
									handleSaveEdit(room);
								}}
							>
								<div class="field" style="flex: 1; min-width: 200px;">
									<label class="field-label" for="edit-room-{room.id}">Nama Ruang</label>
									<input
										id="edit-room-{room.id}"
										type="text"
										class="input"
										maxlength={80}
										required
										disabled={savingEdit}
										bind:value={editingName}
									/>
								</div>

								<div class="field" style="flex: 1.4; min-width: min(240px, 100%);">
									<label class="field-label" for="edit-room-link-{room.id}">
										Link Rapat Default (Opsional)
									</label>
									<input
										id="edit-room-link-{room.id}"
										type="text"
										inputmode="url"
										autocapitalize="off"
										autocomplete="off"
										spellcheck="false"
										class="input"
										placeholder="meet.google.com/... (kosongkan untuk hapus)"
										maxlength={500}
										disabled={savingEdit}
										bind:value={editingLink}
									/>
								</div>

								<div class="row" style="align-self: flex-end;">
									<button
										type="submit"
										class="btn btn-primary"
										disabled={savingEdit || !editingName.trim()}
									>
										<Check size={16} aria-hidden="true" />
										<span>{savingEdit ? 'Menyimpan...' : 'Simpan'}</span>
									</button>
									<button
										type="button"
										class="btn btn-secondary"
										disabled={savingEdit}
										onclick={cancelEdit}
									>
										<X size={16} aria-hidden="true" />
										<span>Batal</span>
									</button>
								</div>
							</form>
						{:else}
							<div class="room-info">
								<span class="room-icon" aria-hidden="true">
									<DoorClosed size={18} />
								</span>
								<div class="room-text-block">
									<span class="room-name" title={room.name}>{room.name}</span>
									{#if room.default_meet_link}
										<div class="room-link-row">
											<span class="chip">
												<Link2 size={12} aria-hidden="true" />
												<span>{getMeetingProviderLabel(room.default_meet_link)}</span>
											</span>
											<code class="room-link-url" title={room.default_meet_link}>
												{room.default_meet_link}
											</code>
										</div>
									{:else}
										<span class="room-no-link">Tanpa link rapat default</span>
									{/if}
								</div>
							</div>

							<div class="row">
								{#if room.default_meet_link}
									<button
										type="button"
										class="btn btn-soft"
										onclick={() => copyLink(room.id, room.default_meet_link ?? '')}
									>
										{#if copiedRoomId === room.id}
											<Check size={15} aria-hidden="true" />
											<span>Tersalin</span>
										{:else}
											<Copy size={15} aria-hidden="true" />
											<span>Salin Link</span>
										{/if}
									</button>
								{/if}

								{#if isAdmin}
									{#if confirmingDeleteId === room.id}
										<button
											type="button"
											class="btn btn-danger"
											disabled={deletingId === room.id}
											onclick={() => handleDeleteRoom(room)}
										>
											{deletingId === room.id ? 'Menghapus...' : 'Konfirmasi Hapus'}
										</button>
										<button
											type="button"
											class="btn btn-secondary"
											disabled={deletingId === room.id}
											onclick={() => (confirmingDeleteId = null)}
										>
											Batal
										</button>
									{:else}
										<button
											type="button"
											class="btn btn-soft"
											onclick={() => startEdit(room)}
										>
											<Pencil size={15} aria-hidden="true" />
											<span>Ubah</span>
										</button>
										<button
											type="button"
											class="btn btn-danger-soft"
											onclick={() => {
												clearFeedback();
												editingId = null;
												confirmingDeleteId = room.id;
											}}
										>
											<Trash2 size={15} aria-hidden="true" />
											<span>Hapus</span>
										</button>
									{/if}
								{/if}
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</article>
</div>

<style>
	.add-room-form {
		display: grid;
		gap: var(--space-3);
		grid-template-columns: minmax(0, 1fr);
	}

	@media (min-width: 720px) {
		.add-room-form {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) auto;
			align-items: end;
		}
	}

	.add-room-submit {
		display: flex;
		align-items: flex-end;
	}

	.empty-inline {
		padding: var(--space-6) var(--space-4);
		border-radius: var(--radius-panel);
		background: var(--color-canvas);
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 0.45rem;
		color: var(--color-ink-muted);
	}

	.room-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.room-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
		padding: var(--space-4);
		border-radius: var(--radius-panel);
		background: var(--color-canvas);
		border: 1px solid var(--color-border);
	}

	.room-info {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		flex: 1 1 240px;
		min-width: 0;
	}

	.room-icon {
		width: 38px;
		height: 38px;
		border-radius: 12px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--color-ink);
		flex-shrink: 0;
	}

	.room-text-block {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		min-width: 0;
		flex: 1;
	}

	.room-name {
		font-weight: 700;
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.room-link-row {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
		min-width: 0;
	}

	.room-link-url {
		font-size: var(--text-xs);
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.room-no-link {
		font-size: var(--text-xs);
		color: var(--color-ink-subtle);
	}

	.edit-room-form {
		width: 100%;
		display: flex;
		align-items: flex-end;
		gap: var(--space-3);
		flex-wrap: wrap;
	}
</style>
