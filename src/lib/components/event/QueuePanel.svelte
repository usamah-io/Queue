<script lang="ts">
	import type { SupabaseClient } from '@supabase/supabase-js';
	import {
		BellRing,
		Check,
		CircleCheck,
		Clock,
		Copy,
		DoorClosed,
		ExternalLink,
		Link2,
		Pencil,
		Play,
		RotateCcw,
		SkipForward,
		Timer,
		Users,
		Volume2,
		VolumeX,
		X
	} from '@lucide/svelte';
	import ConnectionBadge from '#lib/components/ConnectionBadge.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import { summarizeQueueEntries } from '#lib/queue/helpers.ts';
	import {
		getMeetingProviderLabel,
		isSafeMeetingUrl,
		validateMeetingLink
	} from '#lib/queue/meeting-link.ts';
	import {
		calculateDurationBetween,
		calculateElapsedMs,
		formatDurationCompact
	} from '#lib/queue/stats.ts';
	import type { QueueConnectionMode } from '#lib/realtime/queue-subscription.ts';
	import { formatSupabaseError } from '#lib/supabase/errors.ts';
	import type {
		Database,
		QueueEntryRow,
		QueueEntryStatus,
		StaffRoomRow
	} from '#lib/types/database.ts';
	import {
		getSoundMuted,
		hasUserInteracted,
		registerUserInteractionListeners,
		setSoundMuted,
		unlockAudio
	} from '#lib/utils/notification-sound.ts';

	type FilterKey = 'all' | QueueEntryStatus;

	interface PendingConfirmation {
		entry: QueueEntryRow;
		targetStatus: 'done' | 'skipped';
	}

	interface Props {
		supabase: SupabaseClient<Database> | null;
		eventId: string;
		rooms: StaffRoomRow[];
		entries: QueueEntryRow[];
		entryLinks: Record<string, string>;
		connectionMode: QueueConnectionMode;
		onEntryUpdated: (entry: QueueEntryRow) => void;
		onEntryLinkUpdated: (entryId: string, link: string) => void;
		onRefreshEntryLink: (entryId: string) => Promise<void>;
		onRefreshSnapshot: () => Promise<void>;
	}

	let {
		supabase,
		eventId,
		rooms,
		entries,
		entryLinks,
		connectionMode,
		onEntryUpdated,
		onEntryLinkUpdated,
		onRefreshEntryLink,
		onRefreshSnapshot
	}: Props = $props();

	let selectedRoomId = $state('');
	let loadedStorageForEventId = $state<string | null>(null);
	let activeFilter = $state<FilterKey>('all');

	let callingNext = $state(false);
	let busyEntryId = $state<string | null>(null);
	let actionError = $state<string | null>(null);
	let feedbackMessage = $state<string | null>(null);

	// State dialog konfirmasi untuk Selesai & Lewati
	let confirmDialog = $state<HTMLDialogElement | null>(null);
	let pendingConfirm = $state<PendingConfirmation | null>(null);

	// State link rapat per entri
	let editingLinkEntryId = $state<string | null>(null);
	let linkDraft = $state('');
	let savingLinkEntryId = $state<string | null>(null);
	let linkErrorByEntry = $state<Record<string, string>>({});
	let copiedEntryId = $state<string | null>(null);

	// Preferensi suara notifikasi staf (peserta baru check-in)
	let staffSoundMuted = $state(false);
	let staffSoundUnlocked = $state(false);

	$effect(() => {
		staffSoundMuted = getSoundMuted('staff');
		staffSoundUnlocked = hasUserInteracted();
		return registerUserInteractionListeners(() => {
			staffSoundUnlocked = true;
		});
	});

	async function handleEnableStaffSound() {
		staffSoundMuted = false;
		setSoundMuted('staff', false);
		await unlockAudio(true);
		staffSoundUnlocked = true;
	}

	async function handleToggleStaffMute() {
		const nextMuted = !staffSoundMuted;
		staffSoundMuted = nextMuted;
		setSoundMuted('staff', nextMuted);
		if (!nextMuted) {
			await unlockAudio(true);
			staffSoundUnlocked = true;
		}
	}

	// Detak 1 detik untuk lama menunggu & lama interview langsung
	let nowMs = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => {
			nowMs = Date.now();
		}, 1000);
		return () => clearInterval(timer);
	});

	const roomStorageKey = $derived(`queue:staff-room:${eventId}`);
	const roomMap = $derived(new Map(rooms.map((room) => [room.id, room])));
	const summary = $derived(summarizeQueueEntries(entries));
	const waitingEntries = $derived(entries.filter((entry) => entry.status === 'waiting'));
	const nextWaiting = $derived(waitingEntries[0] ?? null);

	const filteredEntries = $derived(
		activeFilter === 'all' ? entries : entries.filter((entry) => entry.status === activeFilter)
	);

	const selectedRoom = $derived(selectedRoomId ? (roomMap.get(selectedRoomId) ?? null) : null);

	const FILTER_TABS: Array<{ key: FilterKey; label: string }> = [
		{ key: 'all', label: 'Semua' },
		{ key: 'waiting', label: 'Menunggu' },
		{ key: 'called', label: 'Dipanggil' },
		{ key: 'in_progress', label: 'Sedang' },
		{ key: 'skipped', label: 'Dilewati' },
		{ key: 'done', label: 'Selesai' },
		{ key: 'cancelled', label: 'Dibatalkan' }
	];

	function filterCount(key: FilterKey): number {
		return key === 'all' ? summary.total : summary[key];
	}

	// Pulihkan pilihan ruang terakhir staf per acara dari localStorage
	$effect(() => {
		const currentEventId = eventId;
		if (typeof window === 'undefined' || loadedStorageForEventId === currentEventId) {
			return;
		}
		loadedStorageForEventId = currentEventId;
		try {
			const saved = window.localStorage.getItem(roomStorageKey);
			if (saved && rooms.some((room) => room.id === saved)) {
				selectedRoomId = saved;
			} else {
				selectedRoomId = '';
			}
		} catch {
			selectedRoomId = '';
		}
	});

	// Bersihkan pilihan ruang jika ruang tersebut dihapus admin di tab Ruang
	$effect(() => {
		if (selectedRoomId && !rooms.some((room) => room.id === selectedRoomId)) {
			selectedRoomId = '';
		}
	});

	function handleRoomChange(event: Event) {
		const value = (event.currentTarget as HTMLSelectElement).value;
		selectedRoomId = value;
		if (typeof window !== 'undefined') {
			try {
				if (value) {
					window.localStorage.setItem(roomStorageKey, value);
				} else {
					window.localStorage.removeItem(roomStorageKey);
				}
			} catch {
				// Abaikan bila storage tidak tersedia (mis. mode privat ketat)
			}
		}
	}

	function waitDurationText(entry: QueueEntryRow): string | null {
		if (entry.status === 'cancelled') {
			return null;
		}
		if (entry.status === 'waiting') {
			const elapsed = calculateElapsedMs(entry.checked_in_at, nowMs);
			return elapsed !== null ? `Menunggu ${formatDurationCompact(elapsed)}` : null;
		}
		const waited = calculateDurationBetween(entry.checked_in_at, entry.called_at);
		return waited !== null ? `Tunggu ${formatDurationCompact(waited)}` : null;
	}

	function interviewDurationText(entry: QueueEntryRow): string | null {
		if (entry.status === 'in_progress') {
			const elapsed = calculateElapsedMs(entry.started_at, nowMs);
			return elapsed !== null ? `Interview ${formatDurationCompact(elapsed)}` : null;
		}
		if (entry.status === 'done') {
			const dur = calculateDurationBetween(entry.started_at, entry.finished_at);
			return dur !== null ? `Durasi ${formatDurationCompact(dur)}` : null;
		}
		return null;
	}

	async function handleCallNext() {
		if (!supabase || callingNext) return;

		if (waitingEntries.length === 0) {
			actionError = null;
			feedbackMessage = 'Tidak ada yang menunggu.';
			return;
		}

		callingNext = true;
		actionError = null;
		feedbackMessage = null;

		try {
			const { data, error } = await supabase.rpc('call_next', {
				event_id: eventId,
				room_id: selectedRoomId || null
			});

			if (error) {
				actionError = formatSupabaseError(error, 'Gagal memanggil peserta berikutnya.');
				await onRefreshSnapshot();
				return;
			}

			const calledEntry = data?.[0] ?? null;
			if (!calledEntry) {
				feedbackMessage = 'Tidak ada yang menunggu.';
				return;
			}

			onEntryUpdated(calledEntry);
			await onRefreshEntryLink(calledEntry.id);

			const roomObj = calledEntry.room_id ? roomMap.get(calledEntry.room_id) : null;
			feedbackMessage = roomObj
				? `Memanggil #${calledEntry.number} (${calledEntry.display_name}) ke ${roomObj.name}.`
				: `Memanggil #${calledEntry.number} (${calledEntry.display_name}).`;
		} catch (err) {
			actionError = formatSupabaseError(err, 'Gagal menghubungi server untuk memanggil antrian.');
		} finally {
			callingNext = false;
		}
	}

	function requestConfirmation(entry: QueueEntryRow, targetStatus: 'done' | 'skipped') {
		pendingConfirm = { entry, targetStatus };
		confirmDialog?.showModal();
	}

	function closeConfirmation() {
		if (busyEntryId) return;
		confirmDialog?.close();
		pendingConfirm = null;
	}

	async function executeStatusTransition(entry: QueueEntryRow, newStatus: QueueEntryStatus) {
		if (!supabase || busyEntryId) return;

		busyEntryId = entry.id;
		actionError = null;
		feedbackMessage = null;

		try {
			const args =
				newStatus === 'called' && selectedRoomId
					? { entry_id: entry.id, new_status: newStatus, room_id: selectedRoomId }
					: { entry_id: entry.id, new_status: newStatus };

			const { data, error } = await supabase.rpc('set_entry_status', args);

			if (error) {
				actionError = formatSupabaseError(error, 'Gagal memperbarui status peserta.');
				// Segarkan daftar dari server agar status terbaru langsung tampil bila terjadi konflik/desinkronisasi
				await onRefreshSnapshot();
				return;
			}

			if (data) {
				onEntryUpdated(data);
				if (newStatus === 'called') {
					await onRefreshEntryLink(data.id);
					const roomObj = data.room_id ? roomMap.get(data.room_id) : null;
					feedbackMessage = roomObj
						? `Memanggil #${data.number} (${data.display_name}) ke ${roomObj.name}.`
						: `Memanggil #${data.number} (${data.display_name}).`;
				} else if (newStatus === 'in_progress') {
					feedbackMessage = `Wawancara #${data.number} (${data.display_name}) dimulai.`;
				} else if (newStatus === 'waiting') {
					feedbackMessage = `#${data.number} (${data.display_name}) dikembalikan ke antrian dengan nomor asli.`;
				} else if (newStatus === 'done') {
					feedbackMessage = `Wawancara #${data.number} (${data.display_name}) ditandai selesai.`;
				} else if (newStatus === 'skipped') {
					feedbackMessage = `#${data.number} (${data.display_name}) ditandai dilewati.`;
				}
			}
		} catch (err) {
			actionError = formatSupabaseError(err, 'Gagal menghubungi server untuk mengubah status.');
		} finally {
			busyEntryId = null;
		}
	}

	async function handleConfirmSubmit() {
		if (!pendingConfirm) return;
		const { entry, targetStatus } = pendingConfirm;
		await executeStatusTransition(entry, targetStatus);
		confirmDialog?.close();
		pendingConfirm = null;
	}

	function startEditLink(entryId: string) {
		editingLinkEntryId = entryId;
		linkDraft = entryLinks[entryId] ?? '';
		const nextErrors = { ...linkErrorByEntry };
		delete nextErrors[entryId];
		linkErrorByEntry = nextErrors;
	}

	function cancelEditLink() {
		if (editingLinkEntryId) {
			const nextErrors = { ...linkErrorByEntry };
			delete nextErrors[editingLinkEntryId];
			linkErrorByEntry = nextErrors;
		}
		editingLinkEntryId = null;
		linkDraft = '';
	}

	async function handleSaveLink(event: SubmitEvent, entryId: string) {
		event.preventDefault();
		if (!supabase || savingLinkEntryId) return;

		const check = validateMeetingLink(linkDraft);
		if (!check.valid) {
			linkErrorByEntry = { ...linkErrorByEntry, [entryId]: check.error };
			return;
		}

		savingLinkEntryId = entryId;
		const clearedErrors = { ...linkErrorByEntry };
		delete clearedErrors[entryId];
		linkErrorByEntry = clearedErrors;

		try {
			const { data, error } = await supabase.rpc('assign_meet_link', {
				entry_id: entryId,
				link: check.url
			});

			if (error) {
				linkErrorByEntry = {
					...linkErrorByEntry,
					[entryId]: formatSupabaseError(error, 'Gagal menyimpan tautan rapat.')
				};
				return;
			}

			if (data?.meet_link) {
				onEntryLinkUpdated(entryId, data.meet_link);
			}
			editingLinkEntryId = null;
			linkDraft = '';
		} catch (err) {
			linkErrorByEntry = {
				...linkErrorByEntry,
				[entryId]: formatSupabaseError(err, 'Gagal menghubungi server untuk menyimpan tautan.')
			};
		} finally {
			savingLinkEntryId = null;
		}
	}

	async function handleCopyLink(entryId: string, url: string) {
		if (typeof navigator === 'undefined' || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(url);
			copiedEntryId = entryId;
			window.setTimeout(() => {
				if (copiedEntryId === entryId) copiedEntryId = null;
			}, 1800);
		} catch {
			// Abaikan bila clipboard ditolak browser
		}
	}
</script>

<div class="stack">
	<!-- Kartu Kendali Panggil Berikutnya -->
	<article class="call-control-card stack-sm">
		<div class="row-between">
			<div class="stack-xs">
				<h2>Panggil Giliran</h2>
				<p class="call-desc">
					{#if nextWaiting}
						Berikutnya: <strong>#{nextWaiting.number} — {nextWaiting.display_name}</strong>
						({waitingEntries.length} menunggu)
					{:else}
						Tidak ada yang menunggu.
					{/if}
				</p>
			</div>
			<div class="row" style="gap: 0.45rem;">
				{#if staffSoundMuted}
					<button
						type="button"
						class="btn btn-secondary"
						aria-pressed="true"
						onclick={handleToggleStaffMute}
					>
						<VolumeX size={15} aria-hidden="true" />
						<span>Suara Nonaktif</span>
					</button>
				{:else if !staffSoundUnlocked}
					<button
						type="button"
						class="btn btn-secondary"
						onclick={handleEnableStaffSound}
					>
						<Volume2 size={15} aria-hidden="true" />
						<span>Aktifkan suara</span>
					</button>
				{:else}
					<button
						type="button"
						class="btn btn-secondary"
						aria-pressed="false"
						onclick={handleToggleStaffMute}
					>
						<Volume2 size={15} aria-hidden="true" />
						<span>Bisukan</span>
					</button>
				{/if}
				<ConnectionBadge mode={connectionMode} />
			</div>
		</div>

		{#if !staffSoundMuted && !staffSoundUnlocked}
			<p class="room-auto-note" role="note">
				<Volume2 size={14} aria-hidden="true" />
				<span>Ketuk <strong>Aktifkan suara</strong> agar terdengar nada lembut saat peserta baru check-in.</span>
			</p>
		{/if}

		<div class="call-controls">
			{#if rooms.length > 0}
				<div class="room-select-wrap">
					<label class="room-select-label" for="call-next-room-select">Ruang wawancara</label>
					<select
						id="call-next-room-select"
						class="select"
						disabled={callingNext}
						value={selectedRoomId}
						onchange={handleRoomChange}
					>
						<option value="">Tanpa ruang tertentu</option>
						{#each rooms as room (room.id)}
							<option value={room.id}>
								{room.name}{room.default_meet_link ? ' (link otomatis)' : ''}
							</option>
						{/each}
					</select>
				</div>
			{/if}

			<div class="call-btn-wrap">
				<button
					type="button"
					class="btn btn-primary call-next-btn"
					disabled={callingNext || waitingEntries.length === 0}
					onclick={handleCallNext}
				>
					<BellRing size={17} aria-hidden="true" />
					<span>{callingNext ? 'Memanggil...' : 'Panggil Berikutnya'}</span>
				</button>
			</div>
		</div>

		{#if selectedRoom?.default_meet_link}
			<p class="room-auto-note">
				<Link2 size={14} aria-hidden="true" />
				<span>
					Link default <strong>{getMeetingProviderLabel(selectedRoom.default_meet_link)}</strong>
					dari <strong>{selectedRoom.name}</strong> akan otomatis dipakai saat memanggil peserta
					(kecuali Anda menimpanya).
				</span>
			</p>
		{/if}

		{#if feedbackMessage}
			<div class="notice notice-ok" role="status">{feedbackMessage}</div>
		{/if}

		{#if actionError}
			<div class="notice notice-error" role="alert">{actionError}</div>
		{/if}
	</article>

	<!-- Daftar Entri Antrian Real-Time -->
	<article class="card stack-sm">
		<div class="row-between">
			<div class="stack-xs">
				<h2 class="row" style="gap: 0.5rem;">
					<Users size={20} aria-hidden="true" />
					<span>Daftar Antrian</span>
				</h2>
				<p class="muted" style="font-size: var(--text-sm);">
					Kelola panggilan peserta, status wawancara, dan tautan rapat online secara real-time.
				</p>
			</div>
			<span class="chip">{entries.length} peserta</span>
		</div>

		<!-- Filter Pill Status -->
		<div class="pill-tabs" role="tablist" aria-label="Filter status antrian">
			{#each FILTER_TABS as tab (tab.key)}
				<button
					type="button"
					role="tab"
					class="pill-tab"
					aria-selected={activeFilter === tab.key}
					onclick={() => (activeFilter = tab.key)}
				>
					<span>{tab.label} ({filterCount(tab.key)})</span>
				</button>
			{/each}
		</div>

		{#if entries.length === 0}
			<div class="empty-queue">
				<p class="muted">
					Belum ada peserta yang check-in. Bagikan QR di tab <strong>Ringkasan</strong> agar peserta
					dapat mengambil nomor urut.
				</p>
			</div>
		{:else if filteredEntries.length === 0}
			<div class="empty-queue">
				<p class="muted">
					{#if activeFilter === 'waiting'}
						Tidak ada yang menunggu.
					{:else}
						Tidak ada peserta pada filter status ini.
					{/if}
				</p>
			</div>
		{:else}
			<ol class="staff-queue-list">
				{#each filteredEntries as entry (entry.id)}
					{@const roomObj = entry.room_id ? (roomMap.get(entry.room_id) ?? null) : null}
					{@const isBusy = busyEntryId === entry.id}
					{@const waitLabel = waitDurationText(entry)}
					{@const interviewLabel = interviewDurationText(entry)}
					{@const savedLink = entryLinks[entry.id] ?? null}
					{@const isEditingLink = editingLinkEntryId === entry.id}
					{@const entryLinkError = linkErrorByEntry[entry.id] ?? null}

					<li class="staff-queue-card">
						<div class="staff-card-top">
							<div class="staff-entry-info">
								<span class="staff-num">#{entry.number}</span>
								<div class="staff-entry-details">
									<div class="staff-name-row">
										<strong class="staff-name" title={entry.display_name}>
											{entry.display_name}
										</strong>
										<StatusChip status={entry.status} />
									</div>

									<div class="staff-meta-row">
										{#if roomObj}
											<span class="meta-item" title={roomObj.name}>
												<DoorClosed size={13} aria-hidden="true" />
												<span class="meta-text">{roomObj.name}</span>
											</span>
										{/if}
										{#if waitLabel}
											<span class="meta-item">
												<Clock size={13} aria-hidden="true" />
												<span>{waitLabel}</span>
											</span>
										{/if}
										{#if interviewLabel}
											<span class="meta-item meta-item-accent">
												<Timer size={13} aria-hidden="true" />
												<span>{interviewLabel}</span>
											</span>
										{/if}
									</div>
								</div>
							</div>

							<!-- Aksi Sah per Status -->
							<div class="staff-entry-actions">
								{#if entry.status === 'waiting'}
									<button
										type="button"
										class="btn btn-primary"
										disabled={Boolean(busyEntryId)}
										onclick={() => executeStatusTransition(entry, 'called')}
									>
										<BellRing size={15} aria-hidden="true" />
										<span>{isBusy ? 'Memanggil...' : 'Panggil'}</span>
									</button>
									<button
										type="button"
										class="btn btn-soft"
										disabled={Boolean(busyEntryId)}
										onclick={() => requestConfirmation(entry, 'skipped')}
									>
										<SkipForward size={15} aria-hidden="true" />
										<span>Lewati</span>
									</button>
								{:else if entry.status === 'called'}
									<button
										type="button"
										class="btn btn-brand"
										disabled={Boolean(busyEntryId)}
										onclick={() => executeStatusTransition(entry, 'in_progress')}
									>
										<Play size={15} aria-hidden="true" />
										<span>{isBusy ? 'Menyimpan...' : 'Mulai'}</span>
									</button>
									<button
										type="button"
										class="btn btn-soft"
										disabled={Boolean(busyEntryId)}
										onclick={() => requestConfirmation(entry, 'skipped')}
									>
										<SkipForward size={15} aria-hidden="true" />
										<span>Lewati</span>
									</button>
								{:else if entry.status === 'in_progress'}
									<button
										type="button"
										class="btn btn-primary"
										disabled={Boolean(busyEntryId)}
										onclick={() => requestConfirmation(entry, 'done')}
									>
										<CircleCheck size={15} aria-hidden="true" />
										<span>{isBusy ? 'Menyimpan...' : 'Selesai'}</span>
									</button>
								{:else if entry.status === 'skipped'}
									<button
										type="button"
										class="btn btn-secondary"
										disabled={Boolean(busyEntryId)}
										onclick={() => executeStatusTransition(entry, 'waiting')}
									>
										<RotateCcw size={15} aria-hidden="true" />
										<span>{isBusy ? 'Menyimpan...' : 'Kembalikan ke antrian'}</span>
									</button>
								{/if}
							</div>
						</div>

						<!-- Bagian Link Rapat Online (Khusus Staf; Peserta hanya melihat saat called/in_progress) -->
						{#if (entry.status !== 'done' && entry.status !== 'cancelled') || savedLink}
							<div class="link-bar">
								{#if isEditingLink}
									<form class="link-form" onsubmit={(e) => handleSaveLink(e, entry.id)}>
										<label class="sr-only" for="meet-link-{entry.id}">
											Tautan Google Meet atau Zoom untuk #{entry.number}
										</label>
										<input
											id="meet-link-{entry.id}"
											type="text"
											inputmode="url"
											autocapitalize="off"
											autocomplete="off"
											spellcheck="false"
											class="input link-input"
											placeholder="meet.google.com/... atau https://us02web.zoom.us/j/..."
											maxlength={500}
											required
											disabled={savingLinkEntryId === entry.id}
											bind:value={linkDraft}
										/>
										<div class="row" style="gap: 0.45rem;">
											<button
												type="submit"
												class="btn btn-primary"
												disabled={savingLinkEntryId === entry.id || !linkDraft.trim()}
											>
												<Check size={15} aria-hidden="true" />
												<span>{savingLinkEntryId === entry.id ? 'Menyimpan...' : 'Simpan'}</span>
											</button>
											<button
												type="button"
												class="btn btn-secondary"
												disabled={savingLinkEntryId === entry.id}
												onclick={cancelEditLink}
											>
												<X size={15} aria-hidden="true" />
												<span>Batal</span>
											</button>
										</div>
									</form>
								{:else if savedLink && isSafeMeetingUrl(savedLink)}
									<div class="link-display">
										<div class="link-info">
											<span class="chip">
												<Link2 size={12} aria-hidden="true" />
												<span>{getMeetingProviderLabel(savedLink)}</span>
											</span>
											<code class="link-url-text" title={savedLink}>{savedLink}</code>
										</div>

										<div class="row" style="gap: 0.4rem;">
											<button
												type="button"
												class="btn btn-soft"
												onclick={() => handleCopyLink(entry.id, savedLink)}
											>
												{#if copiedEntryId === entry.id}
													<Check size={15} aria-hidden="true" />
													<span>Tersalin</span>
												{:else}
													<Copy size={15} aria-hidden="true" />
													<span>Salin</span>
												{/if}
											</button>
											<a
												class="btn btn-soft btn-icon"
												href={savedLink}
												target="_blank"
												rel="noopener noreferrer"
												aria-label="Buka link rapat di tab baru"
												title="Buka link rapat"
											>
												<ExternalLink size={16} aria-hidden="true" />
											</a>
											{#if entry.status !== 'done'}
												<button
													type="button"
													class="btn btn-secondary"
													onclick={() => startEditLink(entry.id)}
												>
													<Pencil size={14} aria-hidden="true" />
													<span>Ubah</span>
												</button>
											{/if}
										</div>
									</div>
								{:else}
									<div class="link-empty-row">
										<span class="link-placeholder">
											<Link2 size={14} aria-hidden="true" />
											<span>Belum ada link rapat (Meet/Zoom)</span>
										</span>
										<button
											type="button"
											class="btn btn-secondary"
											onclick={() => startEditLink(entry.id)}
										>
											<Link2 size={15} aria-hidden="true" />
											<span>Tempel Link Rapat</span>
										</button>
									</div>
								{/if}

								{#if entryLinkError}
									<p class="link-inline-error" role="alert">{entryLinkError}</p>
								{/if}
							</div>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}
	</article>
</div>

<!-- Dialog Konfirmasi untuk Aksi Selesai dan Lewati -->
<dialog
	bind:this={confirmDialog}
	class="modal"
	aria-labelledby="confirm-status-title"
	oncancel={(e) => {
		if (busyEntryId) e.preventDefault();
	}}
>
	{#if pendingConfirm}
		{@const isDoneAction = pendingConfirm.targetStatus === 'done'}
		<div class="stack">
			<div class="row-between">
				<h2 id="confirm-status-title">
					{isDoneAction ? 'Selesaikan Wawancara?' : 'Lewati Peserta Ini?'}
				</h2>
				<button
					type="button"
					class="btn btn-soft btn-icon"
					aria-label="Tutup konfirmasi"
					disabled={Boolean(busyEntryId)}
					onclick={closeConfirmation}
				>
					<X size={18} aria-hidden="true" />
				</button>
			</div>

			<p class="muted" style="font-size: var(--text-sm);">
				{#if isDoneAction}
					Tandai <strong>#{pendingConfirm.entry.number} ({pendingConfirm.entry.display_name})</strong>
					sebagai <strong>Selesai</strong>? Status selesai bersifat final dan tidak dapat diubah kembali.
				{:else}
					Tandai <strong>#{pendingConfirm.entry.number} ({pendingConfirm.entry.display_name})</strong>
					sebagai <strong>Dilewati</strong>? Nomor urut aslinya tetap tersimpan dan bisa
					dikembalikan ke antrian nanti.
				{/if}
			</p>

			<div class="row" style="justify-content: flex-end;">
				<button
					type="button"
					class="btn btn-secondary"
					disabled={Boolean(busyEntryId)}
					onclick={closeConfirmation}
				>
					Batal
				</button>
				<button
					type="button"
					class="btn {isDoneAction ? 'btn-primary' : 'btn-danger'}"
					disabled={Boolean(busyEntryId)}
					onclick={handleConfirmSubmit}
				>
					{#if isDoneAction}
						<CircleCheck size={16} aria-hidden="true" />
						<span>{busyEntryId ? 'Menyimpan...' : 'Ya, Selesai'}</span>
					{:else}
						<SkipForward size={16} aria-hidden="true" />
						<span>{busyEntryId ? 'Menyimpan...' : 'Ya, Lewati'}</span>
					{/if}
				</button>
			</div>
		</div>
	{/if}
</dialog>

<style>
	.call-control-card {
		background: var(--pastel-sky-bg);
		color: var(--pastel-sky-ink);
		border-radius: var(--radius-card);
		padding: var(--space-5) var(--space-6);
		box-shadow: var(--shadow-card);
	}

	.call-control-card h2 {
		color: var(--pastel-sky-ink);
	}

	.call-desc {
		font-size: var(--text-sm);
		opacity: 0.92;
	}

	.call-controls {
		display: flex;
		align-items: flex-end;
		gap: var(--space-3);
		flex-wrap: wrap;
	}

	.room-select-wrap {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		flex: 1 1 220px;
		max-width: 340px;
	}

	.room-select-label {
		font-size: var(--text-xs);
		font-weight: 700;
		color: var(--pastel-sky-ink);
	}

	.call-btn-wrap {
		display: flex;
		align-items: flex-end;
	}

	.call-next-btn {
		padding-inline: 1.35rem;
	}

	.room-auto-note {
		display: inline-flex;
		align-items: flex-start;
		gap: 0.45rem;
		font-size: var(--text-xs);
		color: var(--pastel-sky-ink);
		opacity: 0.9;
	}

	.empty-queue {
		padding: var(--space-5);
		border-radius: var(--radius-panel);
		background: var(--color-canvas);
		border: 1px dashed var(--color-border-strong);
		text-align: center;
		font-size: var(--text-sm);
	}

	.staff-queue-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.staff-queue-card {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 0.95rem 1.05rem;
		border-radius: var(--radius-panel);
		background: var(--color-canvas);
		border: 1px solid var(--color-border);
	}

	.staff-card-top {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
	}

	.staff-entry-info {
		display: flex;
		align-items: flex-start;
		gap: 0.85rem;
		min-width: 0;
		flex: 1 1 240px;
	}

	.staff-num {
		min-width: 46px;
		height: 38px;
		padding: 0 0.55rem;
		border-radius: 12px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-weight: 800;
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
		color: var(--color-ink);
		flex-shrink: 0;
	}

	.staff-entry-details {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		min-width: 0;
		flex: 1;
	}

	.staff-name-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
		min-width: 0;
	}

	.staff-name {
		font-size: var(--text-base);
		line-height: 1.35;
		color: var(--color-ink);
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.staff-meta-row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.meta-item {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-ink-muted);
		font-variant-numeric: tabular-nums;
		min-width: 0;
	}

	.meta-item-accent {
		color: var(--status-in-progress-ink);
	}

	.meta-text {
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.staff-entry-actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	/* Area Link Rapat */
	.link-bar {
		padding-top: 0.7rem;
		border-top: 1px solid var(--color-border);
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.link-form {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.link-input {
		flex: 1 1 240px;
	}

	.link-display,
	.link-empty-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.65rem;
		flex-wrap: wrap;
	}

	.link-info {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
		flex: 1 1 200px;
	}

	.link-url-text {
		font-size: var(--text-xs);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 100%;
	}

	.link-placeholder {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-ink-subtle);
	}

	.link-inline-error {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-danger-ink);
	}
</style>
