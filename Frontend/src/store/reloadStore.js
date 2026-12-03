let refreshRevision = 0;
let refreshScheduled = false;
/** @type {Set<(revision: number) => void | Promise<void>>} */
const refreshListeners = new Set();

function notifyRefreshListeners() {
	refreshScheduled = false;
	refreshRevision += 1;

	for (const listener of [...refreshListeners]) {
		try {
			const result = listener(refreshRevision);
			if (result && typeof result.catch === 'function') {
				result.catch((error) => console.error('Async filter refresh listener failed:', error));
			}
		} catch (error) {
			console.error('Filter refresh listener failed:', error);
		}
	}
}

/**
 * Schedule one shared refresh for all mounted, filter-dependent views.
 * Multiple Lens/store updates in the same turn are deliberately coalesced.
 */
export function requestFilterRefresh() {
	if (refreshScheduled) return;

	refreshScheduled = true;
	queueMicrotask(notifyRefreshListeners);
}

/**
 * Register a table/chart refresh callback. The callback is not invoked during
 * registration; components remain responsible for their initial load.
 * @param {(revision: number) => void | Promise<void>} listener
 */
export function subscribeFilterRefresh(listener) {
	refreshListeners.add(listener);
	return () => refreshListeners.delete(listener);
}

/**
 * Connect the global Lens query event to the OVIS data refresh coordinator.
 * @param {EventTarget} eventTarget
 */
export function installLensQueryRefreshBridge(eventTarget = window) {
	const handleLensQueryUpdated = () => requestFilterRefresh();
	eventTarget.addEventListener('lens-query-updated', handleLensQueryUpdated);

	return () => {
		eventTarget.removeEventListener('lens-query-updated', handleLensQueryUpdated);
	};
}

/**
 * Backwards-compatible name used by existing filter controls. This no longer
 * unmounts the page; it only schedules the shared data refresh.
 */
export function reloadOnly() {
	requestFilterRefresh();
}
