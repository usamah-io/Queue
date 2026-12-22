<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import {
		ArrowRight,
		Clock,
		DoorClosed,
		EyeOff,
		Plus,
		QrCode,
		RotateCcw,
		ShieldCheck,
		Ticket,
		TriangleAlert,
		UserCheck,
		Users,
		X
	} from '@lucide/svelte';
	import EventStatusChip from '#lib/components/EventStatusChip.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import {
		canManuallyHideQueueEntry,
		filterMyQueueEntries,
		readHiddenEntryIds,
		saveHiddenEntryIds
	} from '#lib/queue/my-entries-filter.ts';
	import { formatSupabaseError } from '#lib/supabase/errors.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const PASTEL_VARIANTS = ['butter', 'sky', 'blush', 'mint', 'peach'] as const;

	let dialogEl = $state<HTMLDialogElement | null>(null);
	let newEventName = $state('');
	let creating = $state(false);
	let createError = $state<string | null>(null);

	// Daftar ID entri "Antrian Saya" yang disembunyikan manual (tersimpan per ID pengguna di localStorage)
	let hiddenEntryIds = $state<string[]>([]);

	$effect(() => {
		if (typeof window === 'undefined') return;
		hiddenEntryIds = readHiddenEntryIds(window.localStorage, data.currentUserId);
	});

	const filteredMyEntries = $derived(
		filterMyQueueEntries(data.myEntries, {
			nowMs: Date.now(),
			hiddenIds: hiddenEntryIds
		})
	);

	function handleHideCompletedEntry(entryId: string) {
		if (hiddenEntryIds.includes(entryId)) return;
		const next = [...hiddenEntryIds, entryId];
		hiddenEntryIds = next;
		if (typeof window !== 'undefined') {
			saveHiddenEntryIds(window.localStorage, data.currentUserId, next);
		}
	}

	function handleRestoreHiddenEntries() {
		hiddenEntryIds = [];
		if (typeof window !== 'undefined') {
			saveHiddenEntryIds(window.localStorage, data.currentUserId, []);
		}
	}

	function openCreateModal() {
		createError = null;
		newEventName = '';
		dialogEl?.showModal();
	}

	function closeCreateModal() {
		if (creating) return;
		dialogEl?.close();
	}

	function formatTime(iso: string): string {
		try {
			return new Intl.DateTimeFormat('id-ID', {
				day: 'numeric',
				month: 'short',
				hour: '2-digit',
				minute: '2-digit'
			}).format(new Date(iso));
		} catch {
			return '-';
		}
	}

	async function handleCreateEvent(event: SubmitEvent) {
		event.preventDefault();
		if (!data.supabase) {
			createError = 'Koneksi Supabase belum siap. Periksa pengaturan .env Anda.';
			return;
		}

		const trimmed = newEventName.trim();
		if (!trimmed) {
			createError = 'Nama acara wajib diisi.';
			return;
		}
		if (trimmed.length > 120) {
			createError = 'Nama acara maksimal 120 karakter.';
			return;
		}

		creating = true;
		createError = null;

		try {
			const { data: created, error } = await data.supabase.rpc('create_event', {
				name: trimmed
			});

			if (error) {
				createError = formatSupabaseError(error, 'Gagal membuat acara baru.');
				creating = false;
				return;
			}

			dialogEl?.close();
			await invalidateAll();
			if (created?.id) {
				await goto(`/events/${created.id}`);
			}
		} catch (err) {
			createError = formatSupabaseError(err, 'Gagal menghubungi server untuk membuat acara.');
		} finally {
			creating = false;
		}
	}
</script>

<svelte:head>
	<title>Dashboard — Queue</title>
</svelte:head>

<section class="dashboard-stack">
	<!-- Header sambutan & aksi cepat -->
	<header class="dash-header">
		<div class="dash-greeting stack-xs">
			<h1>Halo, {data.profile.name}</h1>
			<p class="muted dash-email">{data.profile.email}</p>
		</div>

		<button type="button" class="btn btn-primary" onclick={openCreateModal}>
			<Plus size={18} aria-hidden="true" />
			<span>Acara Baru</span>
		</button>
	</header>

	{#if data.loadError}
		<div class="notice notice-error" role="alert">
			<div class="notice-title">
				<TriangleAlert size={18} aria-hidden="true" />
				<span>Gagal memuat data dashboard</span>
			</div>
			<p>{data.loadError}</p>
		</div>
	{/if}

	<!-- Bagian 1: Acara Saya (yang dikelola sebagai admin / pewawancara) -->
	<section class="stack-sm" aria-labelledby="heading-acara-saya">
		<div class="row-between">
			<div class="stack-xs">
				<h2 id="heading-acara-saya">Acara Saya</h2>
				<p class="muted section-sub">Acara yang Anda kelola sebagai admin atau pewawancara.</p>
			</div>
			<span class="chip">{data.managedEvents.length} acara</span>
		</div>

		<div class="bento-grid">
			{#each data.managedEvents as ev, index (ev.id)}
				{@const variant = PASTEL_VARIANTS[index % PASTEL_VARIANTS.length]}
				<article class="event-card pastel-{variant}">
					<div class="event-card-top">
						<span class="role-pill">
							{#if ev.role === 'admin'}
								<ShieldCheck size={14} aria-hidden="true" />
								<span>Admin</span>
							{:else}
								<UserCheck size={14} aria-hidden="true" />
								<span>Pewawancara</span>
							{/if}
						</span>
						<EventStatusChip status={ev.status} />
					</div>

					<div class="event-card-body">
						<h3 class="event-title">{ev.name}</h3>
						<div class="event-code-row">
							<QrCode size={14} aria-hidden="true" />
							<span class="event-code">{ev.code}</span>
						</div>
					</div>

					<div class="event-card-footer">
						<div class="event-counts">
							<span>
								<DoorClosed size={14} aria-hidden="true" />
								{ev.roomCount} ruang
							</span>
							<span>
								<Users size={14} aria-hidden="true" />
								{ev.entryCount} peserta
							</span>
						</div>

						<a class="btn btn-primary event-open-btn" href="/events/{ev.id}">
							<span>Kelola</span>
							<ArrowRight size={15} aria-hidden="true" />
						</a>
					</div>
				</article>
			{/each}

			<!-- Kartu "Acara Baru" bergaris putus-putus (ref #1 MINO) -->
			<button type="button" class="new-event-card" onclick={openCreateModal}>
				<span class="new-event-icon" aria-hidden="true">
					<Plus size={24} />
				</span>
				<span class="new-event-title">Acara Baru</span>
				<span class="new-event-desc">Buat acara interview dan QR check-in</span>
			</button>
		</div>
	</section>

	<!-- Bagian 2: Antrian Saya (sebagai peserta) -->
	<section id="antrian-saya" class="stack-sm" aria-labelledby="heading-antrian-saya">
		<div class="row-between">
			<div class="stack-xs">
				<h2 id="heading-antrian-saya">Antrian Saya</h2>
				<p class="muted section-sub">Antrian interview yang Anda ikuti sebagai peserta.</p>
			</div>
			<div class="row" style="gap: 0.5rem;">
				{#if filteredMyEntries.hiddenManuallyCount > 0}
					<button
						type="button"
						class="btn btn-soft"
						onclick={handleRestoreHiddenEntries}
					>
						<RotateCcw size={15} aria-hidden="true" />
						<span>Tampilkan tersembunyi ({filteredMyEntries.hiddenManuallyCount})</span>
					</button>
				{/if}
				<span class="chip">{filteredMyEntries.visibleEntries.length} antrian</span>
			</div>
		</div>

		{#if filteredMyEntries.visibleEntries.length === 0}
			<div class="empty-card">
				<div class="empty-icon" aria-hidden="true">
					<Ticket size={24} />
				</div>
				<h3>Belum ada antrian yang tampil</h3>
				<p class="muted">
					Saat Anda memindai QR acara dan melakukan check-in sebagai peserta, nomor urut dan status
					interview Anda akan muncul di sini.
				</p>
			</div>
		{:else}
			<div class="entries-grid">
				{#each filteredMyEntries.visibleEntries as entry (entry.id)}
					<article class="card entry-card">
						<div class="row-between">
							<span class="queue-number-pill">No. {entry.number}</span>
							<StatusChip status={entry.status} />
						</div>

						<div class="stack-xs">
							<h3>{entry.eventName}</h3>
							<div class="entry-meta">
								<span>
									<QrCode size={14} aria-hidden="true" />
									Kode {entry.eventCode}
								</span>
								{#if entry.roomName}
									<span>
										<DoorClosed size={14} aria-hidden="true" />
										{entry.roomName}
									</span>
								{/if}
								<span>
									<Clock size={14} aria-hidden="true" />
									{formatTime(entry.checkedInAt)}
								</span>
							</div>
						</div>

						<div class="entry-card-footer">
							{#if canManuallyHideQueueEntry(entry.status)}
								<button
									type="button"
									class="btn btn-secondary"
									aria-label="Sembunyikan riwayat antrian {entry.eventName}"
									onclick={() => handleHideCompletedEntry(entry.id)}
								>
									<EyeOff size={15} aria-hidden="true" />
									<span>Sembunyikan</span>
								</button>
							{/if}
							<a class="btn btn-soft entry-open-btn" href="/e/{entry.eventCode}">
								<span>Lihat Antrian</span>
								<ArrowRight size={15} aria-hidden="true" />
							</a>
						</div>
					</article>
				{/each}
			</div>
		{/if}
	</section>
</section>

<!-- Dialog Buat Acara Baru -->
<dialog
	bind:this={dialogEl}
	class="modal"
	aria-labelledby="modal-create-title"
	oncancel={(e) => {
		if (creating) e.preventDefault();
	}}
>
	<form class="stack" onsubmit={handleCreateEvent}>
		<div class="row-between">
			<h2 id="modal-create-title">Buat Acara Baru</h2>
			<button
				type="button"
				class="btn btn-soft btn-icon"
				aria-label="Tutup dialog"
				disabled={creating}
				onclick={closeCreateModal}
			>
				<X size={18} aria-hidden="true" />
			</button>
		</div>

		<p class="muted" style="font-size: var(--text-sm);">
			Anda akan otomatis menjadi admin acara ini dan langsung mendapatkan kode QR untuk peserta.
		</p>

		{#if createError}
			<div class="notice notice-error" role="alert">
				{createError}
			</div>
		{/if}

		<div class="field">
			<label class="field-label" for="event-name-input">Nama Acara</label>
			<input
				id="event-name-input"
				type="text"
				class="input"
				placeholder="Contoh: Oprec Volunteer Batch 5"
				maxlength={120}
				required
				disabled={creating}
				bind:value={newEventName}
			/>
		</div>

		<div class="row" style="justify-content: flex-end;">
			<button
				type="button"
				class="btn btn-secondary"
				disabled={creating}
				onclick={closeCreateModal}
			>
				Batal
			</button>
			<button type="submit" class="btn btn-primary" disabled={creating || !newEventName.trim()}>
				<Plus size={16} aria-hidden="true" />
				<span>{creating ? 'Membuat acara...' : 'Buat Acara'}</span>
			</button>
		</div>
	</form>
</dialog>

<style>
	.dashboard-stack {
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}

	.dash-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-4);
		flex-wrap: wrap;
	}

	.dash-greeting {
		min-width: 0;
		max-width: 100%;
		flex: 1 1 220px;
	}

	.dash-email {
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	#antrian-saya {
		scroll-margin-top: 84px;
	}

	.section-sub {
		font-size: var(--text-sm);
	}

	/* Grid Bento Acara */
	.bento-grid {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: minmax(0, 1fr);
	}

	@media (min-width: 640px) {
		.bento-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 1080px) {
		.bento-grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	.event-card {
		border-radius: var(--radius-card);
		padding: var(--space-5);
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: var(--space-5);
		min-height: 215px;
		box-shadow: var(--shadow-card);
	}

	.pastel-butter {
		background: var(--pastel-butter-bg);
		color: var(--pastel-butter-ink);
	}
	.pastel-butter .role-pill {
		background: var(--pastel-butter-chip);
		color: var(--pastel-butter-ink);
	}

	.pastel-sky {
		background: var(--pastel-sky-bg);
		color: var(--pastel-sky-ink);
	}
	.pastel-sky .role-pill {
		background: var(--pastel-sky-chip);
		color: var(--pastel-sky-ink);
	}

	.pastel-blush {
		background: var(--pastel-blush-bg);
		color: var(--pastel-blush-ink);
	}
	.pastel-blush .role-pill {
		background: var(--pastel-blush-chip);
		color: var(--pastel-blush-ink);
	}

	.pastel-mint {
		background: var(--pastel-mint-bg);
		color: var(--pastel-mint-ink);
	}
	.pastel-mint .role-pill {
		background: var(--pastel-mint-chip);
		color: var(--pastel-mint-ink);
	}

	.pastel-peach {
		background: var(--pastel-peach-bg);
		color: var(--pastel-peach-ink);
	}
	.pastel-peach .role-pill {
		background: var(--pastel-peach-chip);
		color: var(--pastel-peach-ink);
	}

	.event-card-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.role-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.3rem 0.7rem;
		border-radius: var(--radius-pill);
		font-size: var(--text-xs);
		font-weight: 700;
	}

	.event-card-body {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.event-title {
		color: inherit;
		font-size: 1.15rem;
		font-weight: 700;
		line-height: 1.28;
		word-break: break-word;
	}

	.event-code-row {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: var(--text-xs);
		font-weight: 600;
		opacity: 0.85;
	}

	.event-code {
		font-family: var(--font-mono);
		letter-spacing: 0.06em;
	}

	.event-card-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.event-counts {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		font-size: var(--text-xs);
		font-weight: 600;
		opacity: 0.9;
	}

	.event-counts span {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}

	.event-open-btn {
		padding-inline: 1rem;
	}

	/* Kartu "Acara Baru" bergaris putus-putus */
	.new-event-card {
		min-height: 215px;
		border-radius: var(--radius-card);
		border: 2px dashed var(--color-border-strong);
		background: var(--color-surface-dashed);
		color: var(--color-ink);
		padding: var(--space-5);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: 0.55rem;
		cursor: pointer;
		transition:
			background-color 140ms ease,
			border-color 140ms ease;
	}

	.new-event-card:hover {
		background: var(--color-surface-warm);
		border-color: var(--color-ink);
	}

	.new-event-icon {
		width: 48px;
		height: 48px;
		border-radius: 16px;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--color-ink);
	}

	.new-event-title {
		font-size: 1.02rem;
		font-weight: 700;
	}

	.new-event-desc {
		font-size: var(--text-xs);
		color: var(--color-ink-muted);
		max-width: 22ch;
	}

	/* Antrian Saya */
	.empty-card {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-card);
		padding: var(--space-8) var(--space-6);
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 0.5rem;
	}

	.empty-card p {
		max-width: 48ch;
		font-size: var(--text-sm);
	}

	.empty-icon {
		width: 48px;
		height: 48px;
		border-radius: 16px;
		background: var(--color-surface-warm);
		color: var(--color-ink-muted);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		margin-bottom: 0.25rem;
	}

	.entries-grid {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: minmax(0, 1fr);
	}

	@media (min-width: 720px) {
		.entries-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.entry-card {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.queue-number-pill {
		display: inline-flex;
		align-items: center;
		padding: 0.35rem 0.85rem;
		border-radius: var(--radius-pill);
		background: var(--color-action);
		color: var(--color-action-text);
		font-size: var(--text-sm);
		font-weight: 700;
	}

	.entry-meta {
		display: flex;
		align-items: center;
		gap: 0.9rem;
		flex-wrap: wrap;
		font-size: var(--text-xs);
		color: var(--color-ink-muted);
		font-weight: 500;
	}

	.entry-meta span {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}

	.entry-card-footer {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
		flex-wrap: wrap;
		padding-top: var(--space-2);
		border-top: 1px solid var(--color-border);
	}

	.entry-open-btn {
		padding-inline: 1rem;
	}
</style>
