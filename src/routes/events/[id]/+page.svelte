<script lang="ts">
	import { invalidate } from '$app/navigation';
	import {
		ArrowLeft,
		CircleCheck,
		Clock,
		DoorClosed,
		DoorOpen,
		ListOrdered,
		Lock,
		QrCode,
		Settings,
		ShieldCheck,
		SkipForward,
		Timer,
		UserCheck,
		Users
	} from '@lucide/svelte';
	import ConnectionBadge from '#lib/components/ConnectionBadge.svelte';
	import EventStatusChip from '#lib/components/EventStatusChip.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import QrShareCard from '#lib/components/event/QrShareCard.svelte';
	import QueuePanel from '#lib/components/event/QueuePanel.svelte';
	import RoomsPanel from '#lib/components/event/RoomsPanel.svelte';
	import StaffPanel from '#lib/components/event/StaffPanel.svelte';
	import SettingsPanel from '#lib/components/event/SettingsPanel.svelte';
	import {
		applyQueueRealtimePayload,
		sortQueueEntries,
		summarizeQueueEntries,
		upsertQueueEntry
	} from '#lib/queue/helpers.ts';
	import { calculateImpactStats, formatDurationCompact } from '#lib/queue/stats.ts';
	import {
		subscribeToEventQueue,
		type QueueConnectionMode
	} from '#lib/realtime/queue-subscription.ts';
	import { formatSupabaseError } from '#lib/supabase/errors.ts';
	import type { EventStatus, QueueEntryRow, QueueEntryStatus } from '#lib/types/database.ts';
	import { playNewParticipantChime } from '#lib/utils/notification-sound.ts';
	import type { PageProps } from './$types';

	type TabId = 'ringkasan' | 'antrian' | 'ruang' | 'staf' | 'pengaturan';

	let { data }: PageProps = $props();

	let activeTab = $state<TabId>('ringkasan');
	let togglingStatus = $state(false);
	let statusError = $state<string | null>(null);
	let liveEntries = $state<QueueEntryRow[]>([]);
	let liveEntryLinks = $state<Record<string, string>>({});
	let connectionMode = $state<QueueConnectionMode>('connecting');

	// Catat ID entri yang sudah diketahui agar nada lembut hanya berbunyi untuk peserta BARU
	let knownEntryIds = new Set<string>();
	let initializedKnownEntries = false;

	// Kunci sinkronisasi berbasis referensi agar refresh auth di latar belakang (invalidate('supabase:auth'))
	// tidak menimpa balik `liveEntries` atau memicu teardown/re-subscribe Realtime.
	const supabaseClient = $derived(data.supabase);
	const activeEventId = $derived(data.event.id);
	const activeUserId = $derived(data.currentUserId);
	let syncedEventId: string | null = null;
	let syncedEntriesRef: QueueEntryRow[] | null = null;
	let syncedLinksRef: Record<string, string> | null = null;

	const STATUS_ORDER: QueueEntryStatus[] = [
		'waiting',
		'called',
		'in_progress',
		'done',
		'skipped',
		'cancelled'
	];

	$effect(() => {
		const nextEventId = data.event.id;
		const nextEntries = data.entries;
		const nextLinks = data.entryLinks;

		if (nextEventId !== syncedEventId || nextEntries !== syncedEntriesRef) {
			syncedEventId = nextEventId;
			syncedEntriesRef = nextEntries;
			const sorted = sortQueueEntries(nextEntries);
			liveEntries = sorted;
			knownEntryIds = new Set(sorted.map((entry) => entry.id));
			initializedKnownEntries = true;
		}

		if (nextLinks !== syncedLinksRef) {
			syncedLinksRef = nextLinks;
			liveEntryLinks = { ...nextLinks };
		}
	});

	async function refreshLiveQueueSnapshot() {
		const supabase = supabaseClient;
		const eventId = activeEventId;
		if (!supabase || !eventId) return;
		try {
			const { data: rows, error } = await supabase
				.from('queue_entries')
				.select(
					'id, event_id, user_id, number, display_name, status, room_id, checked_in_at, called_at, started_at, finished_at'
				)
				.eq('event_id', eventId)
				.order('number', { ascending: true });

			if (!error && rows) {
				const sorted = sortQueueEntries(rows);
				liveEntries = sorted;
				knownEntryIds = new Set(sorted.map((entry) => entry.id));
				await refreshAllEntryLinks(sorted.map((entry) => entry.id));
			}
		} catch {
			// Abaikan kegagalan jaringan sementara
		}
	}

	async function refreshEntryLink(entryId: string) {
		if (!data.supabase) return;
		try {
			const { data: linkRow, error } = await data.supabase
				.from('entry_links')
				.select('entry_id, meet_link')
				.eq('entry_id', entryId)
				.maybeSingle();

			if (!error && linkRow?.meet_link) {
				liveEntryLinks = { ...liveEntryLinks, [entryId]: linkRow.meet_link };
			}
		} catch {
			// Abaikan kegagalan jaringan sementara
		}
	}

	async function refreshAllEntryLinks(entryIds: string[]) {
		if (!data.supabase || entryIds.length === 0) return;
		try {
			const { data: linkRows, error } = await data.supabase
				.from('entry_links')
				.select('entry_id, meet_link')
				.in('entry_id', entryIds);

			if (!error && linkRows) {
				const nextMap: Record<string, string> = {};
				for (const row of linkRows) {
					nextMap[row.entry_id] = row.meet_link;
				}
				liveEntryLinks = nextMap;
			}
		} catch {
			// Abaikan kegagalan jaringan sementara
		}
	}

	$effect(() => {
		const supabase = supabaseClient;
		const eventId = activeEventId;
		const userId = activeUserId;
		if (!supabase || !eventId) return;

		return subscribeToEventQueue({
			supabase,
			eventId,
			channelName: `queue-staff-${eventId}-${userId.slice(0, 8)}`,
			onRealtimePayload(payload) {
				if (
					payload.eventType === 'INSERT' &&
					payload.new?.id &&
					initializedKnownEntries &&
					!knownEntryIds.has(payload.new.id)
				) {
					knownEntryIds.add(payload.new.id);
					void playNewParticipantChime();
				}
				liveEntries = applyQueueRealtimePayload(liveEntries, eventId, payload);
				// Jika staf lain memanggil peserta ke ruang dengan link default, segarkan link entri tersebut
				if (payload.eventType === 'UPDATE' && payload.new?.id && payload.new.status === 'called') {
					void refreshEntryLink(payload.new.id);
				}
			},
			onSnapshot(rows) {
				const sorted = sortQueueEntries(rows);
				if (initializedKnownEntries) {
					let hasNew = false;
					for (const row of sorted) {
						if (!knownEntryIds.has(row.id)) {
							knownEntryIds.add(row.id);
							hasNew = true;
						}
					}
					if (hasNew) {
						void playNewParticipantChime();
					}
				} else {
					knownEntryIds = new Set(sorted.map((row) => row.id));
					initializedKnownEntries = true;
				}
				liveEntries = sorted;
			},
			onConnectionChange(mode) {
				connectionMode = mode;
			},
			async onPollTick() {
				const ids = liveEntries.map((entry) => entry.id);
				await refreshAllEntryLinks(ids);
			}
		});
	});

	const liveSummary = $derived(summarizeQueueEntries(liveEntries));
	const impactStats = $derived(calculateImpactStats(liveEntries));

	function handleEntryUpdated(entry: QueueEntryRow) {
		liveEntries = upsertQueueEntry(liveEntries, entry);
	}

	function handleEntryLinkUpdated(entryId: string, link: string) {
		liveEntryLinks = { ...liveEntryLinks, [entryId]: link };
	}

	async function refreshEventData() {
		await invalidate('app:event');
	}

	async function handleToggleEventStatus() {
		if (!data.supabase || !data.isAdmin || togglingStatus) return;

		const nextStatus: EventStatus = data.event.status === 'open' ? 'closed' : 'open';
		togglingStatus = true;
		statusError = null;

		try {
			const { error } = await data.supabase
				.from('events')
				.update({ status: nextStatus })
				.eq('id', data.event.id);

			if (error) {
				statusError = formatSupabaseError(error, 'Gagal mengubah status acara.');
				return;
			}

			await Promise.all([invalidate('app:event'), invalidate('app:nav')]);
		} finally {
			togglingStatus = false;
		}
	}
</script>

<svelte:head>
	<title>{data.event.name} — Queue</title>
</svelte:head>

<section class="stack">
	<!-- Header Acara -->
	<header class="event-header stack-sm">
		<a class="back-link" href="/dashboard">
			<ArrowLeft size={16} aria-hidden="true" />
			<span>Kembali ke Dashboard</span>
		</a>

		<div class="row-between">
			<div class="stack-xs">
				<div class="row">
					<EventStatusChip status={data.event.status} />
					<span class="chip">
						{#if data.isAdmin}
							<ShieldCheck size={14} aria-hidden="true" />
							<span>Admin</span>
						{:else}
							<UserCheck size={14} aria-hidden="true" />
							<span>Pewawancara</span>
						{/if}
					</span>
				</div>
				<h1>{data.event.name}</h1>
			</div>
		</div>

		<!-- Tab Navigasi Berbentuk Pill (Ref #8) -->
		<div class="pill-tabs" role="tablist" aria-label="Menu pengelolaan acara">
			<button
				type="button"
				role="tab"
				class="pill-tab"
				aria-selected={activeTab === 'ringkasan'}
				onclick={() => (activeTab = 'ringkasan')}
			>
				<QrCode size={16} aria-hidden="true" />
				<span>Ringkasan</span>
			</button>

			<button
				type="button"
				role="tab"
				class="pill-tab"
				aria-selected={activeTab === 'antrian'}
				onclick={() => (activeTab = 'antrian')}
			>
				<ListOrdered size={16} aria-hidden="true" />
				<span>Antrian ({liveSummary.total})</span>
			</button>

			<button
				type="button"
				role="tab"
				class="pill-tab"
				aria-selected={activeTab === 'ruang'}
				onclick={() => (activeTab = 'ruang')}
			>
				<DoorClosed size={16} aria-hidden="true" />
				<span>Ruang ({data.rooms.length})</span>
			</button>

			<button
				type="button"
				role="tab"
				class="pill-tab"
				aria-selected={activeTab === 'staf'}
				onclick={() => (activeTab = 'staf')}
			>
				<Users size={16} aria-hidden="true" />
				<span>Staf ({data.members.length})</span>
			</button>

			<button
				type="button"
				role="tab"
				class="pill-tab"
				aria-selected={activeTab === 'pengaturan'}
				onclick={() => (activeTab = 'pengaturan')}
			>
				<Settings size={16} aria-hidden="true" />
				<span>Pengaturan</span>
			</button>
		</div>
	</header>

	<!-- Panel Tab Aktif -->
	{#if activeTab === 'ringkasan'}
		<div class="stack" role="tabpanel">
			<div class="overview-bento">
				<QrShareCard
					eventName={data.event.name}
					eventCode={data.event.code}
					fallbackOrigin={data.fallbackOrigin}
				/>

				<div class="overview-side stack">
					<!-- Kartu Buka / Tutup Pendaftaran Check-in -->
					<article
						class="status-control-card"
						class:status-card-open={data.event.status === 'open'}
						class:status-card-closed={data.event.status === 'closed'}
					>
						<div class="row-between">
							<h3>Status Check-in</h3>
							<EventStatusChip status={data.event.status} />
						</div>

						<p class="status-card-desc">
							{#if data.event.status === 'open'}
								Peserta dapat memindai QR dan mengambil nomor antrian sekarang.
							{:else}
								Check-in peserta baru sedang ditutup. Peserta yang sudah masuk tetap tercatat.
							{/if}
						</p>

						{#if statusError}
							<div class="notice notice-error" role="alert">{statusError}</div>
						{/if}

						{#if data.isAdmin}
							<button
								type="button"
								class="btn btn-primary"
								disabled={togglingStatus}
								onclick={handleToggleEventStatus}
							>
								{#if data.event.status === 'open'}
									<Lock size={16} aria-hidden="true" />
									<span>{togglingStatus ? 'Menyimpan...' : 'Tutup Check-in'}</span>
								{:else}
									<DoorOpen size={16} aria-hidden="true" />
									<span>{togglingStatus ? 'Menyimpan...' : 'Buka Check-in'}</span>
								{/if}
							</button>
						{:else}
							<p class="muted" style="font-size: var(--text-xs);">
								Hanya admin acara yang dapat membuka atau menutup check-in.
							</p>
						{/if}
					</article>

					<!-- Ringkasan Status Antrian (Real-Time) -->
					<article class="card stack-sm">
						<div class="row-between">
							<h3>Ringkasan Antrian</h3>
							<div class="row" style="gap: 0.4rem;">
								<ConnectionBadge mode={connectionMode} />
								<span class="chip">{liveSummary.total} peserta</span>
							</div>
						</div>

						<div class="summary-rows">
							{#each STATUS_ORDER as statusKey (statusKey)}
								<div class="summary-row">
									<StatusChip status={statusKey} />
									<span class="summary-count">{liveSummary[statusKey]}</span>
								</div>
							{/each}
						</div>
					</article>
				</div>
			</div>

			<!-- Statistik Dampak Real-Time -->
			<article class="card stack-sm" aria-labelledby="heading-statistik-dampak">
				<div class="row-between">
					<div class="stack-xs">
						<h3 id="heading-statistik-dampak">Statistik Dampak</h3>
						<p class="muted" style="font-size: var(--text-sm);">
							Dihitung otomatis dari catatan waktu server peserta pada acara ini.
						</p>
					</div>
				</div>

				<div class="stats-grid">
					<div class="stat-tile stat-tile-wait">
						<div class="stat-tile-head">
							<Clock size={16} aria-hidden="true" />
							<span>Rata-rata Waktu Tunggu</span>
						</div>
						<strong class="stat-value">{formatDurationCompact(impactStats.avgWaitMs)}</strong>
						<span class="stat-sub">
							{impactStats.waitSampleCount > 0
								? `Dari ${impactStats.waitSampleCount} peserta dipanggil`
								: 'Belum ada peserta dipanggil'}
						</span>
					</div>

					<div class="stat-tile stat-tile-interview">
						<div class="stat-tile-head">
							<Timer size={16} aria-hidden="true" />
							<span>Rata-rata Durasi Interview</span>
						</div>
						<strong class="stat-value">{formatDurationCompact(impactStats.avgInterviewMs)}</strong>
						<span class="stat-sub">
							{impactStats.interviewSampleCount > 0
								? `Dari ${impactStats.interviewSampleCount} sesi selesai`
								: 'Belum ada sesi selesai'}
						</span>
					</div>

					<div class="stat-tile stat-tile-done">
						<div class="stat-tile-head">
							<CircleCheck size={16} aria-hidden="true" />
							<span>Selesai</span>
						</div>
						<strong class="stat-value">{impactStats.doneCount}</strong>
						<span class="stat-sub">Peserta menyelesaikan interview</span>
					</div>

					<div class="stat-tile stat-tile-skipped">
						<div class="stat-tile-head">
							<SkipForward size={16} aria-hidden="true" />
							<span>Dilewati</span>
						</div>
						<strong class="stat-value">{impactStats.skippedCount}</strong>
						<span class="stat-sub">Peserta berstatus dilewati saat ini</span>
					</div>
				</div>
			</article>
		</div>
	{:else if activeTab === 'antrian'}
		<div role="tabpanel">
			<QueuePanel
				supabase={data.supabase}
				eventId={data.event.id}
				rooms={data.rooms}
				entries={liveEntries}
				entryLinks={liveEntryLinks}
				{connectionMode}
				onEntryUpdated={handleEntryUpdated}
				onEntryLinkUpdated={handleEntryLinkUpdated}
				onRefreshEntryLink={refreshEntryLink}
				onRefreshSnapshot={refreshLiveQueueSnapshot}
			/>
		</div>
	{:else if activeTab === 'ruang'}
		<div role="tabpanel">
			<RoomsPanel
				supabase={data.supabase}
				eventId={data.event.id}
				isAdmin={data.isAdmin}
				rooms={data.rooms}
				onChanged={refreshEventData}
			/>
		</div>
	{:else if activeTab === 'staf'}
		<div role="tabpanel">
			<StaffPanel
				supabase={data.supabase}
				eventId={data.event.id}
				currentUserId={data.currentUserId}
				isAdmin={data.isAdmin}
				members={data.members}
				onChanged={refreshEventData}
			/>
		</div>
	{:else}
		<div role="tabpanel">
			<SettingsPanel
				supabase={data.supabase}
				event={data.event}
				isAdmin={data.isAdmin}
				onChanged={refreshEventData}
			/>
		</div>
	{/if}
</section>

<style>
	.back-link {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-height: var(--touch-min);
		align-self: flex-start;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--color-ink-muted);
	}

	.back-link:hover {
		color: var(--color-ink);
	}

	.overview-bento {
		display: grid;
		gap: var(--space-5);
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
	}

	@media (min-width: 960px) {
		.overview-bento {
			grid-template-columns: minmax(0, 1.35fr) minmax(280px, 0.85fr);
		}
	}

	.status-control-card {
		border-radius: var(--radius-card);
		padding: var(--space-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		box-shadow: var(--shadow-card);
	}

	.status-card-open {
		background: var(--pastel-mint-bg);
		color: var(--pastel-mint-ink);
	}

	.status-card-open h3 {
		color: inherit;
	}

	.status-card-closed {
		background: var(--pastel-sand-bg);
		color: var(--pastel-sand-ink);
	}

	.status-card-closed h3 {
		color: inherit;
	}

	.status-card-desc {
		font-size: var(--text-sm);
		opacity: 0.92;
	}

	.summary-rows {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.summary-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.45rem 0.65rem;
		border-radius: var(--radius-sm);
		background: var(--color-canvas);
	}

	.summary-count {
		font-weight: 700;
		font-size: var(--text-base);
		color: var(--color-ink);
	}

	/* Statistik Dampak */
	.stats-grid {
		display: grid;
		gap: var(--space-3);
		grid-template-columns: minmax(0, 1fr);
	}

	@media (min-width: 560px) {
		.stats-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 980px) {
		.stats-grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	.stat-tile {
		border-radius: var(--radius-panel);
		padding: var(--space-4);
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		border: 1px solid var(--color-border);
	}

	.stat-tile-wait {
		background: var(--status-called-bg);
		border-color: var(--status-called-border);
		color: var(--status-called-ink);
	}

	.stat-tile-interview {
		background: var(--status-in-progress-bg);
		border-color: var(--status-in-progress-border);
		color: var(--status-in-progress-ink);
	}

	.stat-tile-done {
		background: var(--status-done-bg);
		border-color: var(--status-done-border);
		color: var(--status-done-ink);
	}

	.stat-tile-skipped {
		background: var(--status-skipped-bg);
		border-color: var(--status-skipped-border);
		color: var(--status-skipped-ink);
	}

	.stat-tile-head {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: var(--text-xs);
		font-weight: 700;
	}

	.stat-value {
		font-size: 1.55rem;
		font-weight: 800;
		line-height: 1.15;
		font-variant-numeric: tabular-nums;
	}

	.stat-sub {
		font-size: var(--text-xs);
		opacity: 0.88;
	}
</style>
