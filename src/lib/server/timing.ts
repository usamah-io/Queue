export interface TimingEntry {
	name: string;
	durMs: number;
	desc?: string;
}

export interface ServerTimingRecorder {
	record(name: string, durMs: number, desc?: string): void;
	measure<T>(name: string, desc: string | undefined, fn: () => Promise<T>): Promise<T>;
	addSupabaseCalls(count?: number): void;
	getSupabaseCalls(): number;
	formatHeader(totalMs?: number): string;
}

function sanitizeToken(value: string): string {
	return value.replace(/[^A-Za-z0-9_-]/g, '_');
}

function sanitizeDesc(value: string): string {
	return value.replace(/["\\;\r\n]/g, ' ').trim();
}

/**
 * Pencatat metrik `Server-Timing` per-request untuk mengukur waktu auth dan query Supabase
 * pada setiap rute server (tampil di DevTools -> Network -> Timing -> Server Timing).
 */
export function createServerTiming(): ServerTimingRecorder {
	const entries: TimingEntry[] = [];
	let supabaseCalls = 0;

	return {
		record(name: string, durMs: number, desc?: string) {
			entries.push({
				name: sanitizeToken(name),
				durMs: Math.max(0, Math.round(durMs * 10) / 10),
				desc
			});
		},

		async measure<T>(name: string, desc: string | undefined, fn: () => Promise<T>): Promise<T> {
			const start = performance.now();
			try {
				return await fn();
			} finally {
				this.record(name, performance.now() - start, desc);
			}
		},

		addSupabaseCalls(count = 1) {
			supabaseCalls += Math.max(0, count);
		},

		getSupabaseCalls() {
			return supabaseCalls;
		},

		formatHeader(totalMs?: number): string {
			const parts = entries.map((entry) => {
				const base = `${entry.name};dur=${entry.durMs.toFixed(1)}`;
				return entry.desc ? `${base};desc="${sanitizeDesc(entry.desc)}"` : base;
			});

			if (supabaseCalls > 0) {
				parts.push(`sb_calls;desc="${supabaseCalls} calls"`);
			}

			if (typeof totalMs === 'number' && Number.isFinite(totalMs)) {
				parts.push(`total;dur=${Math.max(0, totalMs).toFixed(1)}`);
			}

			return parts.join(', ');
		}
	};
}
