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

let channelSequence = 0;

/**
 * Berlangganan perubahan real-time tabel `public.queue_entries` untuk satu acara (`event_id`).
 * Jika koneksi Realtime gagal/timeout/terputus, otomatis beralih ke fallback polling berkala
 * (default 5 detik) dan berhenti polling kembali jika Realtime tersambung lagi.
 * Mengembalikan fungsi cleanup untuk membersihkan channel dan timer saat halaman ditutup.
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
	let channel: RealtimeChannel | null = null;
	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let connectTimer: ReturnType<typeof setTimeout> | null = null;
	let snapshotInFlight = false;

	const uniqueChannelName = `${channelName}-${++channelSequence}`;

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

	function handleOnline() {
		if (!stopped) {
			void fetchSnapshot(true);
		}
	}

	onConnectionChange('connecting');

	if (typeof window !== 'undefined') {
		window.addEventListener('online', handleOnline);
	}

	// Jika belum tersambung dalam batas waktu singkat, aktifkan fallback polling 5 detik
	// sembari tetap membiarkan channel Realtime mencoba menyambung ulang.
	connectTimer = setTimeout(() => {
		if (!stopped && currentMode !== 'live') {
			setMode('polling');
			startPolling();
		}
	}, connectTimeoutMs);

	void (async () => {
		try {
			const {
				data: { session }
			} = await supabase.auth.getSession();

			if (stopped) return;

			if (session?.access_token) {
				await supabase.realtime.setAuth(session.access_token);
			}

			if (stopped) return;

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
						if (stopped) return;
						onRealtimePayload(payload);
					}
				)
				.subscribe((status) => {
					if (stopped) return;

					if (status === 'SUBSCRIBED') {
						clearConnectTimer();
						stopPolling();
						setMode('live');
						// Sinkronisasi awal satu kali setelah SUBSCRIBED agar tidak ada perubahan yang terlewat
						void fetchSnapshot(false);
					} else if (
						status === 'CHANNEL_ERROR' ||
						status === 'TIMED_OUT' ||
						status === 'CLOSED'
					) {
						clearConnectTimer();
						setMode('polling');
						startPolling();
					}
				});

			if (stopped) {
				void supabase.removeChannel(nextChannel);
				return;
			}

			channel = nextChannel;
		} catch {
			if (!stopped) {
				clearConnectTimer();
				setMode('polling');
				startPolling();
			}
		}
	})();

	return () => {
		stopped = true;
		clearConnectTimer();
		stopPolling();

		if (typeof window !== 'undefined') {
			window.removeEventListener('online', handleOnline);
		}

		if (channel) {
			const toRemove = channel;
			channel = null;
			void supabase.removeChannel(toRemove);
		}
	};
}
