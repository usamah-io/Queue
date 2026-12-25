<script lang="ts">
	import { invalidate } from '$app/navigation';
	import {
		ArrowLeft,
		BellRing,
		CircleX,
		DoorClosed,
		ExternalLink,
		Lock,
		QrCode,
		RefreshCw,
		SearchX,
		Settings,
		Ticket,
		TriangleAlert,
		Users,
		Video,
		Volume2,
		VolumeX,
		X
	} from '@lucide/svelte';
	import ConnectionBadge from '#lib/components/ConnectionBadge.svelte';
	import EnvNotice from '#lib/components/EnvNotice.svelte';
	import EventStatusChip from '#lib/components/EventStatusChip.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import Toast from '#lib/components/Toast.svelte';
	import { buildAuthCallbackUrl } from '#lib/auth/redirect.ts';
	import {
		applyQueueRealtimePayload,
		countWaitingAhead,
		sortQueueEntries,
		upsertQueueEntry
	} from '#lib/queue/helpers.ts';
	import { getMeetingProviderLabel, isSafeMeetingUrl } from '#lib/queue/meeting-link.ts';
	import { canParticipantCancelStatus } from '#lib/queue/transitions.ts';
	import {
		subscribeToEventQueue,
		type QueueConnectionMode
	} from '#lib/realtime/queue-subscription.ts';
	import { formatSupabaseError } from '#lib/supabase/errors.ts';
	import type { QueueEntryRow, QueueEntryStatus } from '#lib/types/database.ts';
	import {
		getSoundMuted,
		hasUserInteracted,
		playTurnChime,
		registerUserInteractionListeners,
		setSoundMuted,
		triggerTurnVibration,
		unlockAudio
	} from '#lib/utils/notification-sound.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let entries = $state<QueueEntryRow[]>([]);
	let rooms = $state<Array<{ id: string; name: string }>>([]);
	let meetLink = $state<string | null>(null);
	let checkedInEntryId = $state<string | null>(null);
	let connectionMode = $state<QueueConnectionMode>('connecting');

	let authLoading = $state(false);
	let authError = $state<string | null>(null);

	let checkingIn = $state(false);
	let checkInError = $state<string | null>(null);
	let checkingMeetLink = $state(false);

	// Dialog konfirmasi batalkan antrian sendiri (khusus waiting & called)
	let cancelDialogEl = $state<HTMLDialogElement | null>(null);
	let cancellingEntry = $state(false);
	let cancelError = $state<string | null>(null);

	// Toast sekali per entri saat status Selesai & kontrol suara + judul tab
	let doneToastOpen = $state(false);
	let soundMuted = $state(false);
	let soundUnlocked = $state(false);
	let isTabHidden = $state(false);

	// Lacak status terakhir agar getar & bunyi hanya terpicu saat bertransisi ke `called`
	let trackedEventId: string | null = null;
	let previousMyStatus: QueueEntryStatus | null = null;
	let lastAlertedCallKey: string | null = null;
	let initializedAlertState = false;
	let lastFetchedRoomsEventKey: string | null = null;

	// Kunci sinkronisasi berbasis referensi agar refresh auth di latar belakang
	// tidak menimpa balik state antrian live peserta maupun memicu re-subscribe Realtime.
	const supabaseClient = $derived(data.supabase);
	const activeEventId = $derived(data.event?.id ?? null);
	let syncedEntriesRef: QueueEntryRow[] | null = null;
	let syncedRoomsRef: Array<{ id: string; name: string }> | null = null;
	let syncedMyEntryId: string | null | undefined = undefined;
	let syncedMeetLink: string | null | undefined = undefined;

	$effect(() => {
		const nextEventId = data.event?.id ?? null;
		const eventChanged = nextEventId !== trackedEventId;

		if (eventChanged) {
			trackedEventId = nextEventId;
			previousMyStatus = null;
			lastAlertedCallKey = null;
			initializedAlertState = false;
			lastFetchedRoomsEventKey = null;
		}

		if (eventChanged || data.initialEntries !== syncedEntriesRef) {
			syncedEntriesRef = data.initialEntries;
			entries = sortQueueEntries(data.initialEntries);
		}

		if (eventChanged || data.rooms !== syncedRoomsRef) {
			syncedRoomsRef = data.rooms;
			rooms = data.rooms;
		}

		if (eventChanged || data.initialMeetLink !== syncedMeetLink) {
			syncedMeetLink = data.initialMeetLink;
			meetLink = data.initialMeetLink;
		}

		if (eventChanged || data.initialMyEntryId !== syncedMyEntryId) {
			syncedMyEntryId = data.initialMyEntryId;
			checkedInEntryId = data.initialMyEntryId;
		}
	});

	const myEntry = $derived(
		data.currentUserId
			? (entries.find((entry) => entry.user_id === data.currentUserId) ?? null)
			: null
	);

	const roomMap = $derived(new Map(rooms.map((room) => [room.id, room.name])));

	const myRoomName = $derived(
		myEntry?.room_id ? (roomMap.get(myEntry.room_id) ?? null) : null
	);

	const showRoomMeta = $derived(
		Boolean(myEntry && myEntry.status !== 'done' && myEntry.status !== 'cancelled')
	);
	const canCancelMyEntry = $derived(
		Boolean(myEntry && canParticipantCancelStatus(myEntry.status))
	);

	const roomDisplayText = $derived.by(() => {
		if (!myEntry) return '';
		if (myEntry.status === 'waiting') {
			return 'Menunggu panggilan';
		}
		if (myEntry.status === 'called' || myEntry.status === 'in_progress') {
			return myRoomName ?? 'Ruang akan diinformasikan staf';
		}
		if (myEntry.status === 'skipped') {
			return 'Menunggu dipanggil ulang';
		}
		return '';
	});

	const waitingAhead = $derived(
		myEntry ? countWaitingAhead(entries, myEntry.number) : 0
	);

	const canSeeMeetLink = $derived(
		Boolean(myEntry && (myEntry.status === 'called' || myEntry.status === 'in_progress'))
	);

	const safeMeetLink = $derived(
		canSeeMeetLink && isSafeMeetingUrl(meetLink) ? meetLink : null
	);

	const meetProviderLabel = $derived(
		safeMeetLink ? getMeetingProviderLabel(safeMeetLink) : null
	);

	const baseTitle = $derived(
		data.event ? `${data.event.name} — Antrian Queue` : `Acara ${data.code} — Queue`
	);

	const pageTitle = $derived(
		myEntry?.status === 'called' && isTabHidden ? 'Giliranmu! - Queue' : baseTitle
	);

	// Daftarkan pendeteksi interaksi pengguna, preferensi suara, dan status visibilitas tab
	$effect(() => {
		soundMuted = getSoundMuted('participant');
		soundUnlocked = hasUserInteracted();
		return registerUserInteractionListeners(() => {
			soundUnlocked = true;
		});
	});

	$effect(() => {
		if (typeof document === 'undefined') return;
		const syncVisibility = () => {
			isTabHidden = document.hidden;
		};
		syncVisibility();
		document.addEventListener('visibilitychange', syncVisibility);
		return () => {
			document.removeEventListener('visibilitychange', syncVisibility);
		};
	});

	// Tampilkan toast terima kasih sekali per entri saat status Selesai (sessionStorage)
	$effect(() => {
		if (typeof window === 'undefined') return;
		if (!myEntry || myEntry.status !== 'done') {
			doneToastOpen = false;
			return;
		}

		const storageKey = `queue:done-toast-shown:${myEntry.id}`;
		try {
			if (window.sessionStorage.getItem(storageKey) !== '1') {
				window.sessionStorage.setItem(storageKey, '1');
				doneToastOpen = true;
			}
		} catch {
			doneToastOpen = true;
		}
	});

	async function fetchMyMeetLink(entryId: string) {
		if (!data.supabase) return;
		try {
			const { data: linkRow, error } = await data.supabase
				.from('entry_links')
				.select('entry_id, meet_link')
				.eq('entry_id', entryId)
				.maybeSingle();

			if (!error && isSafeMeetingUrl(linkRow?.meet_link)) {
				meetLink = linkRow.meet_link;
			} else if (!error) {
				meetLink = null;
			}
		} catch {
			// Abaikan kegagalan jaringan sementara
		}
	}

	async function fetchEventRooms(eventId: string) {
		if (!data.supabase) return;
		try {
			const { data: roomRows, error } = await data.supabase
				.from('rooms')
				.select('id, name')
				.eq('event_id', eventId)
				.order('name', { ascending: true });

			if (!error && roomRows) {
				rooms = roomRows;
			}
		} catch {
			// Abaikan kegagalan jaringan sementara
		}
	}

	// Langganan Supabase Realtime (dengan fallback polling 5 detik) hanya saat peserta sudah check-in.
	// Sengaja hanya bergantung pada `checkedInEntryId` (bukan `myEntry` atau `entries`) agar
	// pembaruan daftar antrian tidak pernah memicu teardown & re-subscribe berulang.
	$effect(() => {
		const supabase = supabaseClient;
		const eventId = activeEventId;
		const entryId = checkedInEntryId;

		if (!supabase || !eventId || !entryId) {
			return;
		}

		const channelName = `queue-participant-${eventId}-${entryId.slice(0, 8)}`;

		return subscribeToEventQueue({
			supabase,
			eventId,
			channelName,
			onRealtimePayload(payload) {
				entries = applyQueueRealtimePayload(entries, eventId, payload);
			},
			onSnapshot(rows) {
				entries = sortQueueEntries(rows);
			},
			onConnectionChange(mode) {
				connectionMode = mode;
			},
			async onPollTick() {
				await fetchEventRooms(eventId);
				const latestMe = entries.find((entry) => entry.id === entryId);
				if (latestMe && (latestMe.status === 'called' || latestMe.status === 'in_progress')) {
					await fetchMyMeetLink(entryId);
				}
			}
		});
	});

	// Muat ulang daftar ruang sekali bila ada entri yang merujuk room_id yang belum ada di cache lokal
	$effect(() => {
		const eventId = data.event?.id;
		if (!eventId || !checkedInEntryId) return;

		const missingRoomId = entries.find((e) => e.room_id && !roomMap.has(e.room_id))?.room_id;
		if (!missingRoomId) return;

		const fetchKey = `${eventId}:${missingRoomId}`;
		if (lastFetchedRoomsEventKey === fetchKey) return;
		lastFetchedRoomsEventKey = fetchKey;
		void fetchEventRooms(eventId);
	});

	// Muat/bersihkan tautan Meet serta picu getar + bunyi saat status saya berubah ke `called`
	$effect(() => {
		const current = myEntry;

		if (!current) {
			meetLink = null;
			previousMyStatus = null;
			initializedAlertState = false;
			return;
		}

		if (!initializedAlertState) {
			initializedAlertState = true;
			previousMyStatus = current.status;
			if (current.status === 'called') {
				lastAlertedCallKey = `${current.id}:${current.called_at ?? 'initial'}`;
			}
		} else {
			if (current.status === 'called' && previousMyStatus !== 'called') {
				const callKey = `${current.id}:${current.called_at ?? Date.now()}`;
				if (callKey !== lastAlertedCallKey) {
					lastAlertedCallKey = callKey;
					triggerTurnVibration();
					void playTurnChime();
				}
			}
			previousMyStatus = current.status;
		}

		if (current.status === 'called' || current.status === 'in_progress') {
			void fetchMyMeetLink(current.id);
		} else {
			meetLink = null;
		}
	});

	// Jika peserta sudah dipanggil/sedang berlangsung dan link Meet belum ditempel,
	// periksa entry_links milik sendiri tiap 5 detik (entry_links tidak masuk publikasi Realtime)
	$effect(() => {
		const entryId = myEntry?.id;
		const active = canSeeMeetLink;
		const hasLink = Boolean(safeMeetLink);

		if (!entryId || !active || hasLink || !data.supabase) {
			return;
		}

		const timer = setInterval(() => {
			void fetchMyMeetLink(entryId);
		}, 5000);

		return () => {
			clearInterval(timer);
		};
	});

	async function handleGoogleLogin() {
		void unlockAudio(false);
		if (!data.supabase) {
			authError = 'Klien Supabase belum siap karena variabel lingkungan belum diisi.';
			return;
		}

		authLoading = true;
		authError = null;

		try {
			const nextPath = `/e/${encodeURIComponent(data.code)}`;
			const redirectTo = buildAuthCallbackUrl(window.location.origin, nextPath);

			const { error } = await data.supabase.auth.signInWithOAuth({
				provider: 'google',
				options: { redirectTo }
			});

			if (error) {
				authError = `Gagal memulai login Google: ${error.message}`;
				authLoading = false;
			}
		} catch (err) {
			authError =
				err instanceof Error
					? `Gagal menghubungi Supabase: ${err.message}`
					: 'Terjadi kesalahan saat memulai login Google.';
			authLoading = false;
		}
	}

	async function handleCheckIn() {
		void unlockAudio(false);
		soundUnlocked = true;
		if (!data.supabase || !data.event || checkingIn) return;

		checkingIn = true;
		checkInError = null;

		try {
			const { data: createdEntry, error } = await data.supabase.rpc('check_in', {
				event_code: data.code
			});

			if (error) {
				checkInError = formatSupabaseError(error, 'Gagal mengambil nomor antrian.');
				return;
			}

			if (createdEntry) {
				entries = upsertQueueEntry(entries, createdEntry);
				checkedInEntryId = createdEntry.id;
			}

			await Promise.all([invalidate('app:participant-event'), invalidate('app:nav')]);
		} catch (err) {
			checkInError = formatSupabaseError(err, 'Gagal menghubungi server untuk check-in.');
		} finally {
			checkingIn = false;
		}
	}

	function openCancelDialog() {
		cancelError = null;
		cancelDialogEl?.showModal();
	}

	function closeCancelDialog() {
		if (cancellingEntry) return;
		cancelDialogEl?.close();
		cancelError = null;
	}

	async function handleConfirmCancel() {
		if (!data.supabase || !myEntry || cancellingEntry) return;

		cancellingEntry = true;
		cancelError = null;

		try {
			const { data: updatedEntry, error } = await data.supabase.rpc('cancel_my_entry', {
				entry_id: myEntry.id
			});

			if (error) {
				cancelError = formatSupabaseError(error, 'Gagal membatalkan antrian.');
				return;
			}

			if (updatedEntry) {
				entries = upsertQueueEntry(entries, updatedEntry);
				meetLink = null;
			}

			cancelDialogEl?.close();
			await invalidate('app:nav');
		} catch (err) {
			cancelError = formatSupabaseError(
				err,
				'Gagal menghubungi server untuk membatalkan antrian.'
			);
		} finally {
			cancellingEntry = false;
		}
	}

	async function handleRefreshMeetLink() {
		void unlockAudio(false);
		soundUnlocked = true;
		if (!myEntry || checkingMeetLink) return;
		checkingMeetLink = true;
		try {
			await fetchMyMeetLink(myEntry.id);
		} finally {
			checkingMeetLink = false;
		}
	}

	async function handleEnableSound() {
		soundMuted = false;
		setSoundMuted('participant', false);
		await unlockAudio(true);
		soundUnlocked = true;
	}

	async function handleToggleMute() {
		const nextMuted = !soundMuted;
		soundMuted = nextMuted;
		setSoundMuted('participant', nextMuted);
		if (!nextMuted) {
			await unlockAudio(true);
			soundUnlocked = true;
		}
	}
</script>

<svelte:head>
	<title>{pageTitle}</title>
</svelte:head>

<section class="participant-shell stack">
	{#if !data.supabaseEnv.configured}
		<div class="card card-centered stack">
			<h1>Konfigurasi Belum Lengkap</h1>
			<EnvNotice status={data.supabaseEnv} />
		</div>
	{:else if data.lookupError}
		<article class="card card-centered stack">
			<div class="state-icon state-icon-error" aria-hidden="true">
				<TriangleAlert size={26} />
			</div>
			<div class="stack-xs">
				<h1>Gagal Memuat Acara</h1>
				<p class="muted">{data.lookupError}</p>
			</div>
			<div class="row">
				<button type="button" class="btn btn-primary" onclick={() => window.location.reload()}>
					<RefreshCw size={16} aria-hidden="true" />
					<span>Coba Lagi</span>
				</button>
				<a class="btn btn-secondary" href={data.currentUserId ? '/dashboard' : '/'}>
					<ArrowLeft size={16} aria-hidden="true" />
					<span>Kembali</span>
				</a>
			</div>
		</article>
	{:else if !data.event}
		<!-- Keadaan 1: Kode acara tidak ditemukan -->
		<article class="card card-centered stack">
			<div class="state-icon state-icon-muted" aria-hidden="true">
				<SearchX size={26} />
			</div>
			<div class="stack-xs">
				<span class="chip">Kode {data.code || '-'}</span>
				<h1>Acara Tidak Ditemukan</h1>
				<p class="muted">
					Kode acara <code>{data.code || '-'}</code> tidak terdaftar atau data acara sudah dihapus
					oleh panitia. Periksa kembali QR atau tautan yang Anda pindai.
				</p>
			</div>
			<div class="row">
				<a class="btn btn-primary" href={data.currentUserId ? '/dashboard' : '/'}>
					<ArrowLeft size={16} aria-hidden="true" />
					<span>{data.currentUserId ? 'Ke Dashboard' : 'Ke Beranda'}</span>
				</a>
			</div>
		</article>
	{:else if myEntry}
		<!-- Keadaan 5: Sudah check-in — Tampilan Antrian Real-Time Peserta -->
		<header class="queue-top-header stack-sm">
			<div class="row-between">
				<div class="row">
					<span class="chip">
						<QrCode size={14} aria-hidden="true" />
						<span>{data.code}</span>
					</span>
					<EventStatusChip status={data.event.status} />
					<ConnectionBadge mode={connectionMode} />
				</div>

				<div class="row">
					{#if myEntry.status !== 'done' && myEntry.status !== 'cancelled'}
						{#if soundMuted}
							<button
								type="button"
								class="btn btn-soft"
								aria-pressed="true"
								onclick={handleToggleMute}
							>
								<VolumeX size={16} aria-hidden="true" />
								<span>Dibisukan</span>
							</button>
						{:else if !soundUnlocked}
							<button
								type="button"
								class="btn btn-secondary"
								onclick={handleEnableSound}
							>
								<Volume2 size={16} aria-hidden="true" />
								<span>Aktifkan suara</span>
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-soft"
								aria-pressed="false"
								onclick={handleToggleMute}
							>
								<Volume2 size={16} aria-hidden="true" />
								<span>Bisukan</span>
							</button>
						{/if}
					{/if}

					{#if data.isEventStaff}
						<a class="btn btn-soft" href="/events/{data.event.id}">
							<Settings size={16} aria-hidden="true" />
							<span>Panel Staf</span>
						</a>
					{/if}
				</div>
			</div>

			<h1>{data.event.name}</h1>

			{#if myEntry.status !== 'done' && myEntry.status !== 'cancelled' && !soundMuted && !soundUnlocked}
				<div class="sound-hint" role="note">
					<span>Suara notifikasi belum aktif. Ketuk <strong>Aktifkan suara</strong> agar ponsel berbunyi saat giliran Anda dipanggil.</span>
				</div>
			{/if}
		</header>

		<!-- Banner "Giliranmu" saat status `called` -->
		{#if myEntry.status === 'called'}
			<section class="turn-banner turn-banner-called" role="alert" aria-live="assertive">
				<div class="turn-banner-head">
					<span class="turn-banner-icon" aria-hidden="true">
						<BellRing size={24} />
					</span>
					<div class="stack-xs">
						<h2>Giliranmu!</h2>
						<p class="turn-banner-desc">
							{#if myRoomName}
								Silakan menuju <strong>{myRoomName}</strong> sekarang.
							{:else}
								Nomor antrian Anda sudah dipanggil oleh pewawancara. Silakan bersiap masuk.
							{/if}
						</p>
					</div>
				</div>

				<div class="turn-banner-actions">
					{#if safeMeetLink}
						<a
							class="btn btn-primary meet-cta"
							href={safeMeetLink}
							target="_blank"
							rel="noopener noreferrer"
							title={meetProviderLabel ? `Buka ruang ${meetProviderLabel}` : 'Buka ruang rapat'}
						>
							<Video size={18} aria-hidden="true" />
							<span>Masuk Room</span>
							<ExternalLink size={15} aria-hidden="true" />
						</a>
					{:else}
						<button
							type="button"
							class="btn btn-secondary"
							disabled={checkingMeetLink}
							onclick={handleRefreshMeetLink}
						>
							<RefreshCw size={16} aria-hidden="true" />
							<span>{checkingMeetLink ? 'Memeriksa...' : 'Cek Link Rapat'}</span>
						</button>
					{/if}
				</div>
			</section>
		{:else if myEntry.status === 'in_progress'}
			<section class="turn-banner turn-banner-progress" role="status" aria-live="polite">
				<div class="turn-banner-head">
					<span class="turn-banner-icon" aria-hidden="true">
						<Video size={22} />
					</span>
					<div class="stack-xs">
						<h2>Interview Sedang Berlangsung</h2>
						<p class="turn-banner-desc">
							{#if myRoomName}
								Anda sedang dijadwalkan di <strong>{myRoomName}</strong>.
							{:else}
								Sesi wawancara Anda sedang berlangsung.
							{/if}
						</p>
					</div>
				</div>

				{#if safeMeetLink}
					<div class="turn-banner-actions">
						<a
							class="btn btn-primary meet-cta"
							href={safeMeetLink}
							target="_blank"
							rel="noopener noreferrer"
						>
							<Video size={18} aria-hidden="true" />
							<span>Masuk Room</span>
							<ExternalLink size={15} aria-hidden="true" />
						</a>
					</div>
				{/if}
			</section>
		{/if}

		<!-- Grid Bento: Kartu Nomor Urut Saya + Daftar Antrian Semua Peserta -->
		<div class="participant-bento">
			<article class="hero-ticket stack">
				<div class="row-between">
					<span class="ticket-label">Nomor Antrian Anda</span>
					<StatusChip status={myEntry.status} />
				</div>

				<div class="ticket-number-block">
					<span class="ticket-number" aria-label="Nomor urut {myEntry.number}">
						#{myEntry.number}
					</span>
					<p class="ticket-ahead">
						{#if myEntry.status === 'waiting'}
							{#if waitingAhead === 0}
								<strong>0 orang di depan Anda</strong> — bersiap, Anda berikutnya.
							{:else}
								<strong>{waitingAhead} orang di depan Anda</strong>
							{/if}
						{:else if myEntry.status === 'called'}
							<strong>Giliran Anda sekarang</strong>
						{:else if myEntry.status === 'in_progress'}
							<strong>Wawancara sedang berlangsung</strong>
						{:else if myEntry.status === 'done'}
							<strong>Wawancara Anda sudah selesai</strong>
						{:else if myEntry.status === 'cancelled'}
							<strong>Antrian Anda telah dibatalkan</strong> — jika ingin ikut lagi saat acara
							masih dibuka, Anda akan mendapat nomor baru di belakang antrian.
						{:else}
							<strong>Giliran Anda dilewati</strong> — hubungi panitia agar dikembalikan ke antrian
							(nomor #{myEntry.number} tetap aman).
						{/if}
					</p>
				</div>

				<div class="ticket-meta-grid" class:ticket-meta-single={!showRoomMeta}>
					<div class="ticket-meta-box">
						<span class="meta-caption">Nama di Antrian</span>
						<strong class="meta-value" title={myEntry.display_name}>{myEntry.display_name}</strong>
					</div>

					{#if showRoomMeta}
						<div class="ticket-meta-box">
							<span class="meta-caption">Ruang</span>
							<strong class="meta-value" title={roomDisplayText}>{roomDisplayText}</strong>
						</div>
					{/if}
				</div>

				{#if checkInError}
					<div class="notice notice-error" role="alert">{checkInError}</div>
				{/if}

				{#if canCancelMyEntry}
					<div class="ticket-actions">
						<button type="button" class="btn btn-danger-soft ticket-action-btn" onclick={openCancelDialog}>
							<CircleX size={16} aria-hidden="true" />
							<span>Batalkan Antrian</span>
						</button>
					</div>
				{:else if myEntry.status === 'cancelled' && data.event.status === 'open'}
					<div class="ticket-actions">
						<button
							type="button"
							class="btn btn-primary ticket-action-btn"
							disabled={checkingIn}
							onclick={handleCheckIn}
						>
							<Ticket size={16} aria-hidden="true" />
							<span>{checkingIn ? 'Mengambil nomor baru...' : 'Ambil Nomor Antrian Lagi'}</span>
						</button>
					</div>
				{/if}
			</article>

			<article class="card stack-sm" aria-labelledby="heading-daftar-antrian">
				<div class="row-between">
					<div class="stack-xs">
						<h2 id="heading-daftar-antrian" class="row" style="gap: 0.5rem;">
							<Users size={20} aria-hidden="true" />
							<span>Daftar Antrian</span>
						</h2>
						<p class="muted" style="font-size: var(--text-sm);">
							Urutan berdasarkan waktu check-in server. Hanya menampilkan nama depan/inisial.
						</p>
					</div>
					<span class="chip">{entries.length} peserta</span>
				</div>

				{#if entries.length === 0}
					<p class="muted" style="font-size: var(--text-sm);">Belum ada peserta dalam antrian.</p>
				{:else}
					<ol class="queue-list">
						{#each entries as entry (entry.id)}
							{@const isMe = entry.user_id === data.currentUserId}
							{@const entryRoom = entry.room_id ? (roomMap.get(entry.room_id) ?? null) : null}
							<li class="queue-item" class:queue-item-me={isMe}>
								<div class="queue-item-left">
									<span class="queue-num" class:queue-num-me={isMe}>#{entry.number}</span>
									<div class="queue-person">
										<div class="queue-name-row">
											<span class="queue-name" title={entry.display_name}>{entry.display_name}</span>
											{#if isMe}
												<span class="me-badge">Anda</span>
											{/if}
										</div>
										{#if entryRoom}
											<span class="queue-room" title={entryRoom}>
												<DoorClosed size={13} aria-hidden="true" />
												<span class="queue-room-text">{entryRoom}</span>
											</span>
										{/if}
									</div>
								</div>
								<StatusChip status={entry.status} />
							</li>
						{/each}
					</ol>
				{/if}
			</article>
		</div>
	{:else if data.event.status === 'closed'}
		<!-- Keadaan 2: Acara ditutup (belum check-in) -->
		<article class="card card-centered stack">
			<div class="row-between">
				<span class="chip">
					<QrCode size={14} aria-hidden="true" />
					<span>{data.code}</span>
				</span>
				<EventStatusChip status="closed" />
			</div>

			<div class="state-icon state-icon-muted" aria-hidden="true">
				<Lock size={24} />
			</div>

			<div class="stack-xs">
				<h1>{data.event.name}</h1>
				<p class="muted">
					Check-in untuk acara ini sedang <strong>ditutup</strong>. Anda tidak dapat mengambil nomor
					antrian baru saat ini.
				</p>
			</div>

			{#if !data.currentUserId}
				{#if authError}
					<div class="notice notice-error" role="alert">{authError}</div>
				{/if}
				<div class="stack-xs">
					<p class="muted" style="font-size: var(--text-sm);">
						Sudah pernah check-in sebelumnya di acara ini?
					</p>
					<button
						type="button"
						class="btn btn-google"
						disabled={authLoading}
						onclick={handleGoogleLogin}
					>
						<span>{authLoading ? 'Mengarahkan ke Google...' : 'Masuk dengan Google untuk Lihat Antrian'}</span>
					</button>
				</div>
			{:else}
				<div class="row">
					{#if data.isEventStaff}
						<a class="btn btn-primary" href="/events/{data.event.id}">
							<Settings size={16} aria-hidden="true" />
							<span>Buka Panel Staf</span>
						</a>
					{/if}
					<a class="btn btn-secondary" href="/dashboard">
						<ArrowLeft size={16} aria-hidden="true" />
						<span>Ke Dashboard</span>
					</a>
				</div>
			{/if}
		</article>
	{:else if !data.currentUserId}
		<!-- Keadaan 3: Belum login & acara dibuka -->
		<article class="card card-centered stack">
			<div class="row-between">
				<span class="chip">
					<QrCode size={14} aria-hidden="true" />
					<span>{data.code}</span>
				</span>
				<EventStatusChip status="open" />
			</div>

			<div class="stack-xs">
				<h1>{data.event.name}</h1>
				<p class="muted">
					Masuk dengan akun Google untuk melakukan check-in dan mendapatkan nomor antrian resmi
					berdasarkan waktu server.
				</p>
			</div>

			{#if authError}
				<div class="notice notice-error" role="alert">{authError}</div>
			{/if}

			<button
				type="button"
				class="btn btn-google"
				disabled={authLoading}
				onclick={handleGoogleLogin}
			>
				<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
					<path
						fill="#4285F4"
						d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
					/>
					<path
						fill="#34A853"
						d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.14-4.06 1.14-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
					/>
					<path
						fill="#FBBC05"
						d="M5.29 14.28A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.28v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l4-3.1Z"
					/>
					<path
						fill="#EA4335"
						d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l4 3.1c.94-2.84 3.59-4.95 6.71-4.95Z"
					/>
				</svg>
				<span>{authLoading ? 'Mengarahkan ke Google...' : 'Masuk dengan Google'}</span>
			</button>

			<p class="muted" style="font-size: var(--text-xs);">
				Setelah masuk, Anda akan otomatis kembali ke halaman acara ini. Email tidak ditampilkan di
				daftar antrian publik.
			</p>
		</article>
	{:else}
		<!-- Keadaan 4: Sudah login tapi belum check-in & acara dibuka -->
		<article class="card card-centered stack">
			<div class="row-between">
				<span class="chip">
					<QrCode size={14} aria-hidden="true" />
					<span>{data.code}</span>
				</span>
				<EventStatusChip status="open" />
			</div>

			<div class="stack-xs">
				<h1>{data.event.name}</h1>
				<p class="muted">
					Anda masuk sebagai <strong>{data.accountLabel}</strong>{#if data.accountEmail}
						({data.accountEmail}){/if}. Tekan tombol di bawah untuk mengambil nomor antrian.
				</p>
			</div>

			{#if checkInError}
				<div class="notice notice-error" role="alert">{checkInError}</div>
			{/if}

			<button
				type="button"
				class="btn btn-primary checkin-btn"
				disabled={checkingIn}
				onclick={handleCheckIn}
			>
				<Ticket size={18} aria-hidden="true" />
				<span>{checkingIn ? 'Mengambil nomor...' : 'Ambil Nomor Antrian'}</span>
			</button>

			<p class="muted" style="font-size: var(--text-xs);">
				Satu akun hanya mendapatkan satu nomor urut per acara berdasarkan waktu server.
			</p>

			{#if data.isEventStaff}
				<div class="staff-shortcut">
					<span class="muted" style="font-size: var(--text-sm);">Anda adalah staf acara ini.</span>
					<a class="btn btn-soft" href="/events/{data.event.id}">
						<Settings size={16} aria-hidden="true" />
						<span>Buka Panel Staf</span>
					</a>
				</div>
			{/if}
		</article>
	{/if}
</section>

<Toast
	open={doneToastOpen}
	title="Wawancara Selesai"
	message="Terima kasih telah mengikuti sesi wawancara."
	variant="ok"
	durationMs={6000}
	onClose={() => (doneToastOpen = false)}
/>

<dialog
	bind:this={cancelDialogEl}
	class="modal"
	aria-labelledby="participant-cancel-title"
	oncancel={(e) => {
		if (cancellingEntry) {
			e.preventDefault();
			return;
		}
		cancelError = null;
	}}
>
	{#if myEntry}
		<div class="stack">
			<div class="row-between">
				<h2 id="participant-cancel-title">Batalkan Antrian?</h2>
				<button
					type="button"
					class="btn btn-soft btn-icon"
					aria-label="Tutup dialog"
					disabled={cancellingEntry}
					onclick={closeCancelDialog}
				>
					<X size={18} aria-hidden="true" />
				</button>
			</div>

			<p class="muted" style="font-size: var(--text-sm);">
				Nomor antrian <strong>#{myEntry.number}</strong> akan dibatalkan dan tidak akan dipanggil
				oleh pewawancara. Jika Anda masuk lagi nanti saat acara masih dibuka, Anda akan mendapat
				<strong>nomor baru di belakang antrian</strong>.
			</p>

			{#if cancelError}
				<div class="notice notice-error" role="alert">{cancelError}</div>
			{/if}

			<div class="row" style="justify-content: flex-end;">
				<button
					type="button"
					class="btn btn-secondary"
					disabled={cancellingEntry}
					onclick={closeCancelDialog}
				>
					Kembali
				</button>
				<button
					type="button"
					class="btn btn-danger"
					disabled={cancellingEntry}
					onclick={handleConfirmCancel}
				>
					<CircleX size={16} aria-hidden="true" />
					<span>{cancellingEntry ? 'Membatalkan...' : 'Ya, Batalkan Antrian'}</span>
				</button>
			</div>
		</div>
	{/if}
</dialog>

<style>
	.participant-shell {
		width: 100%;
	}

	.sound-hint {
		padding: 0.65rem 0.9rem;
		border-radius: var(--radius-control);
		background: var(--color-surface-warm);
		border: 1px solid var(--color-border);
		font-size: var(--text-xs);
		color: var(--color-ink-muted);
	}

	.state-icon {
		width: 52px;
		height: 52px;
		border-radius: 16px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.state-icon-muted {
		background: var(--color-surface-warm);
		color: var(--color-ink);
	}

	.state-icon-error {
		background: var(--color-danger-bg);
		color: var(--color-danger-ink);
	}

	.checkin-btn {
		width: 100%;
		min-height: 50px;
		font-size: var(--text-base);
	}

	.staff-shortcut {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		padding-top: var(--space-4);
		border-top: 1px solid var(--color-border);
	}

	/* Banner Giliranmu & Sedang Berlangsung */
	.turn-banner {
		border-radius: var(--radius-card-lg);
		padding: var(--space-5) var(--space-6);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		flex-wrap: wrap;
		border: 2px solid transparent;
		box-shadow: var(--shadow-card);
	}

	.turn-banner-called {
		background: var(--status-called-bg);
		border-color: var(--status-called-border);
		color: var(--status-called-ink);
	}

	.turn-banner-called h2 {
		color: var(--status-called-ink);
	}

	.turn-banner-progress {
		background: var(--status-in-progress-bg);
		border-color: var(--status-in-progress-border);
		color: var(--status-in-progress-ink);
	}

	.turn-banner-progress h2 {
		color: var(--status-in-progress-ink);
	}

	.turn-banner-head {
		display: flex;
		align-items: flex-start;
		gap: var(--space-4);
		flex: 1 1 200px;
		min-width: 0;
	}

	.turn-banner-icon {
		width: 48px;
		height: 48px;
		border-radius: 16px;
		background: var(--color-surface);
		color: inherit;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.turn-banner-desc {
		font-size: var(--text-base);
	}

	.turn-banner-actions {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.meet-cta {
		min-height: 48px;
		padding-inline: 1.4rem;
		font-size: var(--text-base);
	}

	/* Tata letak Bento Peserta */
	.participant-bento {
		display: grid;
		gap: var(--space-5);
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
	}

	@media (min-width: 900px) {
		.participant-bento {
			grid-template-columns: minmax(290px, 0.9fr) minmax(0, 1.35fr);
		}
	}

	.hero-ticket {
		background: var(--pastel-butter-bg);
		color: var(--pastel-butter-ink);
		border-radius: var(--radius-card-lg);
		padding: var(--space-6);
		box-shadow: var(--shadow-card);
	}

	.ticket-label {
		font-size: var(--text-xs);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		opacity: 0.85;
	}

	.ticket-number-block {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: var(--space-2) 0;
	}

	.ticket-number {
		font-size: clamp(3.4rem, 11vw, 4.75rem);
		font-weight: 800;
		line-height: 1;
		letter-spacing: -0.04em;
		font-variant-numeric: tabular-nums;
		color: var(--pastel-butter-ink);
	}

	.ticket-ahead {
		font-size: var(--text-base);
		line-height: 1.45;
	}

	.ticket-meta-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-3);
	}

	@media (min-width: 460px) {
		.ticket-meta-grid:not(.ticket-meta-single) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.ticket-meta-box {
		min-width: 0;
		background: var(--color-surface);
		color: var(--color-ink);
		border-radius: var(--radius-panel);
		padding: var(--space-3) var(--space-4);
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.meta-caption {
		font-size: var(--text-xs);
		color: var(--color-ink-muted);
		font-weight: 600;
	}

	.meta-value {
		font-size: var(--text-base);
		line-height: 1.35;
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.ticket-actions {
		display: flex;
		padding-top: 0.25rem;
	}

	.ticket-action-btn {
		width: 100%;
		min-height: 46px;
	}

	/* Daftar semua peserta */
	.queue-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.queue-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
		padding: 0.75rem 0.9rem;
		border-radius: var(--radius-panel);
		background: var(--color-canvas);
		border: 1px solid var(--color-border);
	}

	.queue-item-me {
		background: var(--color-brand-soft);
		border-color: var(--color-brand);
	}

	.queue-item-left {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		flex: 1 1 180px;
		min-width: 0;
	}

	.queue-num {
		min-width: 44px;
		height: 36px;
		padding: 0 0.5rem;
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

	.queue-num-me {
		background: var(--color-brand);
		border-color: var(--color-brand);
		color: #ffffff;
	}

	.queue-person {
		display: flex;
		flex-direction: column;
		gap: 0.18rem;
		min-width: 0;
		flex: 1;
	}

	.queue-name-row {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
		min-width: 0;
	}

	.queue-name {
		font-weight: 700;
		font-size: var(--text-base);
		line-height: 1.35;
		color: var(--color-ink);
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.me-badge {
		display: inline-flex;
		align-items: center;
		padding: 0.12rem 0.5rem;
		border-radius: var(--radius-pill);
		background: var(--color-brand);
		color: #ffffff;
		font-size: 0.72rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.queue-room {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-ink-muted);
		min-width: 0;
	}

	.queue-room-text {
		overflow-wrap: anywhere;
		word-break: break-word;
	}
</style>
