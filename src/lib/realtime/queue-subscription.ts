import type {
	RealtimeChannel,
	RealtimePostgresChangesPayload,
	SupabaseClient
} from '@supabase/supabase-js';
import type { Database, QueueEntryRow } from '#lib/types/database.ts';

export type QueueConnectionMode = 'connecting' | 'live' | 'polling';

export interface QueueSubscriptionOptions {
	supabase: SupabaseClient<Database>;
	eventId: string;
	channelName: string;
	onRealtimePayload: (payload: RealtimePostgresChangesPayload<QueueEntryRow>) => void;
	onSnapshot: (rows: QueueEntryRow[]) => void;
	onConnectionChange: (mode: QueueConnectionMode) => void;
	onPollTick?: () => Promise<void> | void;
	pollIntervalMs?: number;
	connectTimeoutMs?: number;
}

const QUEUE_ENTRY_COLUMNS =
	'id, event_id, user_id, number, display_name, status, room_id, checked_in_at, called_at, started_at, finished_at';

const RECONNECT_BACKOFF_MS = [15_000, 30_000, 60_000] as const;

let channelSequence = 0;

/**
 * Menghentikan dan mencabut channel Realtime secara tuntas agar `rejoinTimer` internal
 * tidak terus mengirim `phx_join` setiap 2 detik atau menumpuk channel zombie.
 */
async function destroyChannel(
	supabase: SupabaseClient<Database>,
	target: RealtimeChannel | null
): Promise<void> {
	if (!target) return;
	try {
		const status = await supabase.removeChannel(target);
		if (status !== 'ok') {
			target.teardown();
		}
	} catch {
		try {
			target.teardown();
		} catch {
			// Abaikan jika channel sudah selesai dibersihkan.
		}
	}
}

/**
 * Berlangganan perubahan real-time tabel `public.queue_entries` untuk satu acara (`event_id`).
 * - Jika koneksi Realtime gagal/timeout/terputus, channel yang bermasalah segera dicabut
 *   (mencegah `SocketJoinRateLimitReached` & `ChannelRateLimitReached`) dan aplikasi langsung
 *   beralih ke fallback polling berkala 5 detik.
 * - Mencoba menyambung kembali Realtime secara tenang (backoff 15s -> 30s -> 60s), atau segera
 *   saat jaringan kembali online / tab kembali aktif (`visibilitychange`).
 */
export function subscribeToEventQueue(options: QueueSubscriptionOptions): () => void {
	const {
		supabase,
		eventId,
		channelName,
		onRealtimePayload,
		onSnapshot,
		onConnectionChange,
		onPollTick,
		pollIntervalMs = 5000,
		connectTimeoutMs = 6000
	} = options;

	let stopped = false;
	let currentMode: QueueConnectionMode = 'connecting';
	let activeChannel: RealtimeChannel | null = null;
	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let connectTimer: ReturnType<typeof setTimeout> | null = null;
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	let reconnectAttempts = 0;
	let connectGeneration = 0;
	let snapshotInFlight = false;

	function setMode(nextMode: QueueConnectionMode) {
		if (stopped || currentMode === nextMode) return;
		currentMode = nextMode;
		onConnectionChange(nextMode);
	}

	function clearConnectTimer() {
		if (connectTimer !== null) {
			clearTimeout(connectTimer);
			connectTimer = null;
		}
	}

	function clearReconnectTimer() {
		if (reconnectTimer !== null) {
			clearTimeout(reconnectTimer);
			reconnectTimer = null;
		}
	}

	function stopPolling() {
		if (pollTimer !== null) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	}

	async function fetchSnapshot(runPollTick: boolean) {
		if (stopped || snapshotInFlight) return;
		snapshotInFlight = true;

		try {
			const { data, error } = await supabase
				.from('queue_entries')
				.select(QUEUE_ENTRY_COLUMNS)
				.eq('event_id', eventId)
				.order('number', { ascending: true });

			if (!stopped && !error && data) {
				onSnapshot(data);
			}

			if (!stopped && runPollTick && onPollTick) {
				await onPollTick();
			}
		} catch {
			// Tetap biarkan polling berikutnya mencoba lagi tanpa crash.
		} finally {
			snapshotInFlight = false;
		}
	}

	function startPolling() {
		if (stopped || pollTimer !== null) return;
		void fetchSnapshot(true);
		pollTimer = setInterval(() => {
			if (!stopped) {
				void fetchSnapshot(true);
			}
		}, pollIntervalMs);
	}

	function fallbackToPollingAndRetry(failedChannel: RealtimeChannel | null) {
		if (stopped) return;
		clearConnectTimer();

		if (failedChannel && failedChannel === activeChannel) {
			activeChannel = null;
			void destroyChannel(supabase, failedChannel);
		}

		setMode('polling');
		startPolling();

		// Jadwalkan percobaan sambung ulang tenang dengan backoff eksponensial agar tidak memicu rate limit.
		if (reconnectTimer === null && reconnectAttempts < RECONNECT_BACKOFF_MS.length) {
			const delayMs = RECONNECT_BACKOFF_MS[reconnectAttempts];
			reconnectAttempts += 1;
			reconnectTimer = setTimeout(() => {
				reconnectTimer = null;
				if (!stopped && currentMode !== 'live') {
					void openRealtimeChannel();
				}
			}, delayMs);
		}
	}

	async function openRealtimeChannel() {
		if (stopped) return;

		const generation = ++connectGeneration;
		clearConnectTimer();
		clearReconnectTimer();

		// Pastikan channel lama pada prefix yang sama sudah dibersihkan sebelum membuat yang baru
		const previousChannel = activeChannel;
		activeChannel = null;
		if (previousChannel) {
			await destroyChannel(supabase, previousChannel);
		}

		const staleDuplicates = supabase
			.getChannels()
			.filter((ch) => ch.topic.includes(channelName));
		for (const stale of staleDuplicates) {
			await destroyChannel(supabase, stale);
		}

		if (stopped || generation !== connectGeneration) return;

		// Batas waktu sambung awal: jika lewat connectTimeoutMs belum SUBSCRIBED,
		// cabut channel agar tidak membanjiri rejoin dan langsung nyalakan polling berkala.
		connectTimer = setTimeout(() => {
			if (!stopped && generation === connectGeneration && currentMode !== 'live') {
				fallbackToPollingAndRetry(activeChannel);
			}
		}, connectTimeoutMs);

		try {
			const {
				data: { session }
			} = await supabase.auth.getSession();

			if (stopped || generation !== connectGeneration) return;

			if (session?.access_token) {
				await supabase.realtime.setAuth(session.access_token);
			}

			if (stopped || generation !== connectGeneration) return;

			const uniqueChannelName = `${channelName}-${++channelSequence}`;
			const nextChannel = supabase
				.channel(uniqueChannelName)
				.on<QueueEntryRow>(
					'postgres_changes',
					{
						event: '*',
						schema: 'public',
						table: 'queue_entries',
						filter: `event_id=eq.${eventId}`
					},
					(payload) => {
						if (stopped || generation !== connectGeneration) return;
						onRealtimePayload(payload);
					}
				)
				.subscribe((status) => {
					if (stopped || generation !== connectGeneration) return;

					if (status === 'SUBSCRIBED') {
						clearConnectTimer();
						clearReconnectTimer();
						reconnectAttempts = 0;
						stopPolling();
						setMode('live');
						// Sinkronisasi awal satu kali setelah SUBSCRIBED agar tidak ada perubahan yang terlewat
						void fetchSnapshot(true);
					} else if (
						status === 'CHANNEL_ERROR' ||
						status === 'TIMED_OUT' ||
						status === 'CLOSED'
					) {
						// Hanya tangani jika ini masih channel yang aktif (bukan penutupan saat teardown sengaja)
						if (activeChannel === nextChannel) {
							fallbackToPollingAndRetry(nextChannel);
						}
					}
				});

			if (stopped || generation !== connectGeneration) {
				void destroyChannel(supabase, nextChannel);
				return;
			}

			activeChannel = nextChannel;
		} catch {
			if (!stopped && generation === connectGeneration) {
				fallbackToPollingAndRetry(activeChannel);
			}
		}
	}

	function handleOnline() {
		if (stopped) return;
		void fetchSnapshot(true);
		if (currentMode !== 'live') {
			reconnectAttempts = 0;
			void openRealtimeChannel();
		}
	}

	function handleVisibilityChange() {
		if (stopped || typeof document === 'undefined' || document.hidden) return;
		// Saat pengguna kembali dari aplikasi lain (mis. Google Meet di HP), langsung segarkan data
		void fetchSnapshot(true);
		if (currentMode !== 'live') {
			reconnectAttempts = 0;
			void openRealtimeChannel();
		}
	}

	onConnectionChange('connecting');

	if (typeof window !== 'undefined') {
		window.addEventListener('online', handleOnline);
	}
	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', handleVisibilityChange);
	}

	void openRealtimeChannel();

	return () => {
		stopped = true;
		connectGeneration += 1;
		clearConnectTimer();
		clearReconnectTimer();
		stopPolling();

		if (typeof window !== 'undefined') {
			window.removeEventListener('online', handleOnline);
		}
		if (typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', handleVisibilityChange);
		}

		const toRemove = activeChannel;
		activeChannel = null;
		void destroyChannel(supabase, toRemove);
	};
}
