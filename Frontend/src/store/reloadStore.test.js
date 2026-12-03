import assert from 'node:assert/strict';
import test from 'node:test';

import {
	installLensQueryRefreshBridge,
	reloadOnly,
	requestFilterRefresh,
	subscribeFilterRefresh
} from './reloadStore.js';

const nextMicrotask = () => new Promise((resolve) => queueMicrotask(() => resolve()));

test('coalesces synchronous refresh requests for every mounted view', async () => {
	const firstView = [];
	const secondView = [];
	const unsubscribeFirst = subscribeFilterRefresh((revision) => firstView.push(revision));
	const unsubscribeSecond = subscribeFilterRefresh((revision) => secondView.push(revision));

	requestFilterRefresh();
	reloadOnly();
	requestFilterRefresh();
	await nextMicrotask();

	assert.equal(firstView.length, 1);
	assert.deepEqual(secondView, firstView);

	requestFilterRefresh();
	await nextMicrotask();

	assert.equal(firstView.length, 2);
	assert.deepEqual(secondView, firstView);

	unsubscribeFirst();
	unsubscribeSecond();
});

test('bridges Lens query updates and removes the bridge cleanly', async () => {
	const eventTarget = new EventTarget();
	let refreshCount = 0;
	const unsubscribe = subscribeFilterRefresh(() => refreshCount++);
	const disconnect = installLensQueryRefreshBridge(eventTarget);

	eventTarget.dispatchEvent(new Event('lens-query-updated'));
	eventTarget.dispatchEvent(new Event('lens-query-updated'));
	await nextMicrotask();
	assert.equal(refreshCount, 1);

	disconnect();
	eventTarget.dispatchEvent(new Event('lens-query-updated'));
	await nextMicrotask();
	assert.equal(refreshCount, 1);

	unsubscribe();
});

test('one failing view cannot prevent the remaining views from refreshing', async () => {
	let refreshed = false;
	const originalConsoleError = console.error;
	console.error = () => {};
	const unsubscribeFailing = subscribeFilterRefresh(() => {
		throw new Error('simulated view failure');
	});
	const unsubscribeHealthy = subscribeFilterRefresh(() => {
		refreshed = true;
	});

	requestFilterRefresh();
	await nextMicrotask();

	assert.equal(refreshed, true);

	unsubscribeFailing();
	unsubscribeHealthy();
	console.error = originalConsoleError;
});

test('refreshes many views exactly once per burst under sustained filter changes', async () => {
	const viewRefreshCounts = Array.from({ length: 32 }, () => 0);
	const unsubscribers = viewRefreshCounts.map((_count, index) =>
		subscribeFilterRefresh(() => {
			viewRefreshCounts[index] += 1;
		})
	);

	for (let burst = 0; burst < 100; burst += 1) {
		for (let duplicate = 0; duplicate < 8; duplicate += 1) {
			requestFilterRefresh();
		}
		await nextMicrotask();
	}

	assert.deepEqual(new Set(viewRefreshCounts), new Set([100]));
	unsubscribers.forEach((unsubscribe) => unsubscribe());
});
