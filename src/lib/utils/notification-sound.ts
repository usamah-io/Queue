/**
 * Helper notifikasi bunyi singkat (Web Audio API murni, tanpa file mp3) & getar
 * (`navigator.vibrate` hanya bila didukung, aman di iOS Safari).
 *
 * Bunyi HANYA diputar setelah ada interaksi pengguna (mis. klik "Ambil Nomor Antrian"
 * atau "Aktifkan suara") dan tidak dibisukan (preferensi disimpan di localStorage).
 */

export type SoundScope = 'participant' | 'staff';

const MUTE_STORAGE_PREFIX = 'queue:sound-muted:';

let userHasInteracted = false;
let sharedAudioContext: AudioContext | null = null;
const readyListeners = new Set<() => void>();

function getAudioContextCtor(): (new () => AudioContext) | null {
	if (typeof window === 'undefined') return null;
	const win = window as Window & { webkitAudioContext?: new () => AudioContext };
	return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function notifyReadyListeners() {
	for (const listener of readyListeners) {
		try {
			listener();
		} catch {
			// Abaikan error listener
		}
	}
}

export function markUserInteracted(): void {
	if (!userHasInteracted) {
		userHasInteracted = true;
		notifyReadyListeners();
	}
}

export function hasUserInteracted(): boolean {
	return userHasInteracted;
}

export function isWebAudioSupported(): boolean {
	return getAudioContextCtor() !== null;
}

export function getSoundMuted(scope: SoundScope): boolean {
	if (typeof window === 'undefined') return false;
	try {
		return window.localStorage.getItem(`${MUTE_STORAGE_PREFIX}${scope}`) === '1';
	} catch {
		return false;
	}
}

export function setSoundMuted(scope: SoundScope, muted: boolean): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(`${MUTE_STORAGE_PREFIX}${scope}`, muted ? '1' : '0');
	} catch {
		// Abaikan bila localStorage tidak tersedia
	}
}

export function registerUserInteractionListeners(onUnlocked?: () => void): () => void {
	if (typeof window === 'undefined') {
		return () => {};
	}

	if (onUnlocked) {
		readyListeners.add(onUnlocked);
	}

	if (userHasInteracted) {
		onUnlocked?.();
		return () => {
			if (onUnlocked) readyListeners.delete(onUnlocked);
		};
	}

	const onInteract = () => {
		markUserInteracted();
		removeDomListeners();
	};

	const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'click'];
	for (const eventName of events) {
		window.addEventListener(eventName, onInteract, { passive: true, capture: true });
	}

	function removeDomListeners() {
		for (const eventName of events) {
			window.removeEventListener(eventName, onInteract, { capture: true });
		}
	}

	return () => {
		removeDomListeners();
		if (onUnlocked) {
			readyListeners.delete(onUnlocked);
		}
	};
}

async function ensureAudioContext(): Promise<AudioContext | null> {
	const AudioCtx = getAudioContextCtor();
	if (!AudioCtx) return null;

	try {
		if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
			sharedAudioContext = new AudioCtx();
		}

		if (sharedAudioContext.state === 'suspended') {
			await sharedAudioContext.resume();
		}

		return sharedAudioContext;
	} catch {
		return null;
	}
}

async function playNotes(
	notes: Array<{ freq: number; delay: number; duration: number; peakGain: number }>
): Promise<boolean> {
	if (typeof window === 'undefined' || !userHasInteracted) {
		return false;
	}

	const ctx = await ensureAudioContext();
	if (!ctx) return false;

	try {
		const now = ctx.currentTime;
		for (const note of notes) {
			const start = now + note.delay;
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			osc.frequency.setValueAtTime(note.freq, start);

			gain.gain.setValueAtTime(0.0001, start);
			gain.gain.exponentialRampToValueAtTime(note.peakGain, start + 0.02);
			gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);

			osc.connect(gain);
			gain.connect(ctx.destination);

			osc.start(start);
			osc.stop(start + note.duration + 0.01);
		}
		return true;
	} catch {
		return false;
	}
}

/**
 * Mengaktifkan AudioContext secara eksplisit dari gestur pengguna (penting untuk iOS Safari)
 * dan opsional memutar bunyi konfirmasi singkat.
 */
export async function unlockAudio(playConfirm = false): Promise<boolean> {
	markUserInteracted();
	const ctx = await ensureAudioContext();
	if (!ctx) return false;

	if (playConfirm) {
		return playNotes([{ freq: 587.33, delay: 0, duration: 0.11, peakGain: 0.09 }]);
	}

	return true;
}

/**
 * Getaran singkat saat giliran peserta dipanggil.
 * Aman di iOS Safari (tidak memanggil vibrate bila tidak didukung).
 */
export function triggerTurnVibration(): boolean {
	if (typeof navigator === 'undefined') return false;
	if (!('vibrate' in navigator) || typeof navigator.vibrate !== 'function') {
		return false;
	}

	try {
		return navigator.vibrate([220, 100, 220]);
	} catch {
		return false;
	}
}

/**
 * Nada singkat jelas untuk peserta saat status berubah menjadi `called` (E5 -> A5).
 */
export async function playTurnChime(): Promise<boolean> {
	if (getSoundMuted('participant')) {
		return false;
	}

	return playNotes([
		{ freq: 659.25, delay: 0, duration: 0.14, peakGain: 0.16 },
		{ freq: 880.0, delay: 0.15, duration: 0.22, peakGain: 0.16 }
	]);
}

/**
 * Nada lembut opsional untuk staf saat peserta baru check-in (C5 -> E5).
 */
export async function playNewParticipantChime(): Promise<boolean> {
	if (getSoundMuted('staff')) {
		return false;
	}

	return playNotes([
		{ freq: 523.25, delay: 0, duration: 0.11, peakGain: 0.09 },
		{ freq: 659.25, delay: 0.11, duration: 0.15, peakGain: 0.09 }
	]);
}
