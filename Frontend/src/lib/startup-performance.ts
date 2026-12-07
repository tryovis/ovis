type Status = 'running' | 'ok' | 'error';
const detailKeys = [
	'httpStatus',
	'transferBytes',
	'decodedBytes',
	'serverAuthMs',
	'serverSourceMs',
	'serverPrepareMs',
	'serverCompressMs'
] as const;
type TimingDetails = Partial<Record<(typeof detailKeys)[number], number>>;
type Entry = {
	id: number;
	phase: string;
	startMs: number;
	durationMs: number;
	status: Status;
} & TimingDetails;

// Only technical labels and timings belong here, never request bodies, URLs,
// usernames, tokens, filters, patient data or error messages.
export function createPerformanceRecorder({
	now = () => performance.now(),
	output = (entry: Entry) => console.info('[OVIS timing]', entry),
	enabled = false
} = {}) {
	let entries: Entry[] = [];
	let origin = now();
	let generation = 0;
	let reason = 'manual';
	let dropped = 0;
	const first = new Set<string>();
	const round = (value: number) => Math.round(value * 10) / 10;
	const reset = (nextReason: string) => {
		generation++;
		entries = [];
		first.clear();
		dropped = 0;
		origin = now();
		reason = nextReason;
	};
	return {
		isEnabled: () => enabled,
		setEnabled(value: boolean) {
			enabled = value;
			reset('manual');
		},
		start(reason: 'page-load' | 'login' | 'manual') {
			if (enabled) reset(reason);
		},
		begin(phase: string) {
			if (!enabled) return (_status: 'ok' | 'error' = 'ok', _details: TimingDetails = {}) => {};
			const run = generation;
			const started = now();
			const entry: Entry = {
				id: dropped + entries.length + 1,
				phase,
				startMs: round(started - origin),
				durationMs: 0,
				status: 'running'
			};
			if (entries.length >= 400) {
				entries.shift();
				dropped++;
			}
			entries.push(entry);
			return (status: 'ok' | 'error' = 'ok', details: TimingDetails = {}) => {
				if (!enabled || generation !== run || entry.status !== 'running') return;
				entry.durationMs = round(now() - started);
				entry.status = status;
				for (const key of detailKeys) {
					const value = details[key];
					if (typeof value === 'number' && Number.isFinite(value) && value >= 0) entry[key] = value;
				}
				output({ ...entry });
			};
		},
		mark(phase: string) {
			if (!enabled || first.has(phase)) return;
			first.add(phase);
			this.begin(phase)();
		},
		snapshot() {
			const elapsedMs = round(now() - origin);
			return {
				enabled,
				reason,
				elapsedMs,
				dropped,
				entries: entries.map((entry) => ({
					...entry,
					durationMs:
						entry.status === 'running' ? round(elapsedMs - entry.startMs) : entry.durationMs
				}))
			};
		}
	};
}

const storageKey = 'ovis.performance';
function savedEnabled() {
	try {
		return typeof window !== 'undefined' && localStorage.getItem(storageKey) === '1';
	} catch {
		return false;
	}
}
const recorder = createPerformanceRecorder({ enabled: savedEnabled() });
export const timingEnabled = () => recorder.isEnabled();
export const beginTiming = (phase: string) => recorder.begin(phase);
export const markTiming = (phase: string) => recorder.mark(phase);
export const startTimingRun = (reason: 'page-load' | 'login' | 'manual') => recorder.start(reason);

export function catalogueTimingDetails(response: Response): TimingDetails {
	const details: TimingDetails = { httpStatus: response.status };
	for (const [header, key] of [
		['content-length', 'transferBytes'],
		['x-ovis-catalogue-bytes', 'decodedBytes']
	] as const) {
		const value = response.headers.get(header);
		if (value !== null && /^\d+$/.test(value)) details[key] = Number(value);
	}
	const names = {
		catalogue_auth: 'serverAuthMs',
		catalogue_source: 'serverSourceMs',
		catalogue_prepare: 'serverPrepareMs',
		catalogue_compress: 'serverCompressMs'
	} as const;
	for (const metric of (response.headers.get('server-timing') ?? '').split(',')) {
		const match =
			/^\s*(catalogue_auth|catalogue_source|catalogue_prepare|catalogue_compress);dur=([\d.]+)\s*$/.exec(
				metric
			);
		if (match) details[names[match[1] as keyof typeof names]] = Number(match[2]);
	}
	return details;
}

export function timeSync<T>(phase: string, operation: () => T): T {
	if (!timingEnabled()) return operation();
	const finish = beginTiming(phase);
	try {
		const result = operation();
		finish();
		return result;
	} catch (error) {
		finish('error');
		throw error;
	}
}

export async function timeAsync<T>(phase: string, operation: () => Promise<T>): Promise<T> {
	if (!timingEnabled()) return operation();
	const finish = beginTiming(phase);
	try {
		const result = await operation();
		finish();
		return result;
	} catch (error) {
		finish('error');
		throw error;
	}
}

export function installPerformanceDiagnostics(version: string) {
	const persist = (enabled: boolean) => {
		try {
			localStorage.setItem(storageKey, enabled ? '1' : '0');
		} catch {
			/* Session-only if storage is unavailable. */
		}
		recorder.setEnabled(enabled);
	};
	const snapshot = () => ({ version, ...recorder.snapshot() });
	const api = {
		enable() {
			persist(true);
			console.info('[OVIS timing] Enabled. Log in or reload, then run ovisPerformance.report().');
		},
		disable() {
			persist(false);
		},
		clear() {
			recorder.start('manual');
		},
		report() {
			const report = snapshot();
			console.table(report.entries);
			return report;
		},
		json() {
			return JSON.stringify(snapshot(), null, 2);
		}
	};
	(window as Window & { ovisPerformance?: typeof api }).ovisPerformance = api;
}
