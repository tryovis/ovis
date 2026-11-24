import { writable } from 'svelte/store';

export type LastUpdateMetadata = { executedAt?: string | null };

type LastDataUpdateDependencies = {
	isAuthenticated: () => boolean;
	currentUser: () => unknown;
	getLastMetaData: () => Promise<LastUpdateMetadata | null | undefined>;
	reportError?: (...args: unknown[]) => void;
};

const timestampFormat = {
	day: '2-digit',
	month: '2-digit',
	year: 'numeric',
	hour: '2-digit',
	minute: '2-digit'
} as const;

/**
 * Track the timestamp of the last data update for the footer.
 * A response is dropped when the session ended, the user changed or a newer
 * request started, so a slow answer from a previous session cannot restore it.
 */
export function createLastDataUpdate({
	isAuthenticated,
	currentUser,
	getLastMetaData,
	reportError = (...args) => console.error(...args)
}: LastDataUpdateDependencies) {
	const value = writable<string | null>(null);
	let requestNumber = 0;

	function format(executedAt: string | null | undefined): string | null {
		const date = executedAt ? new Date(executedAt) : null;
		if (!date || Number.isNaN(date.getTime())) return null;
		return date.toLocaleString('de-DE', timestampFormat);
	}

	async function refresh(): Promise<void> {
		if (!isAuthenticated()) return;
		const request = ++requestNumber;
		const user = currentUser();
		try {
			const metadata = await getLastMetaData();
			if (!isAuthenticated() || currentUser() !== user || request !== requestNumber) return;
			value.set(format(metadata?.executedAt));
		} catch (error) {
			reportError('Fehler beim Laden von lastMetaData:', error);
		}
	}

	function clear(): void {
		requestNumber++;
		value.set(null);
	}

	return { subscribe: value.subscribe, refresh, clear };
}
