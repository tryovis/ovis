import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { get } from 'svelte/store';

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outfile = path.join(os.tmpdir(), `ovis-last-data-update-${randomUUID()}.mjs`);
await build({
	stdin: {
		contents: `export { createLastDataUpdate } from './src/lib/lastDataUpdate.ts';`,
		resolveDir: frontendRoot,
		sourcefile: 'last-data-update-test-entry.ts'
	},
	outfile,
	bundle: true,
	format: 'esm',
	platform: 'node',
	logLevel: 'silent'
});
const { createLastDataUpdate } = await import(pathToFileURL(outfile).href);
await unlink(outfile);

const metadata = { executedAt: '2026-09-30T13:45:00' };
const formattedDate = '30.09.2026, 13:45';

function createHarness(fetchMetadata, { authenticated = false, user = 'lena' } = {}) {
	const session = { authenticated, user };
	const calls = [];
	const errors = [];
	const lastUpdate = createLastDataUpdate({
		isAuthenticated: () => session.authenticated,
		currentUser: () => session.user,
		getLastMetaData: () => {
			calls.push({ authenticated: session.authenticated, user: session.user });
			return fetchMetadata();
		},
		reportError: (...args) => errors.push(args)
	});
	return {
		calls,
		errors,
		value: () => get(lastUpdate),
		refresh: () => lastUpdate.refresh(),
		clear: () => lastUpdate.clear(),
		authenticate: (value) => {
			session.authenticated = value;
		},
		setUser: (value) => {
			session.user = value;
		}
	};
}

test('a signed-out refresh requests nothing; a signed-in refresh loads the formatted date', async () => {
	const harness = createHarness(async () => metadata);
	await harness.refresh();
	assert.equal(harness.calls.length, 0);
	assert.equal(harness.value(), null);

	harness.authenticate(true);
	await harness.refresh();
	assert.equal(harness.calls.length, 1);
	assert.equal(harness.calls[0].authenticated, true);
	assert.equal(harness.value(), formattedDate);
});

test('a restored session loads the date and clearing it on logout stops further requests', async () => {
	const harness = createHarness(async () => metadata, { authenticated: true });
	await harness.refresh();
	assert.equal(harness.calls.length, 1);
	assert.equal(harness.value(), formattedDate);

	harness.authenticate(false);
	harness.clear();
	assert.equal(harness.value(), null);
	await harness.refresh();
	assert.equal(harness.calls.length, 1);
});

test('a metadata response arriving after logout cannot restore the date', async () => {
	let resolveMetadata;
	const harness = createHarness(
		() =>
			new Promise((resolve) => {
				resolveMetadata = resolve;
			})
	);
	harness.authenticate(true);
	const login = harness.refresh();
	harness.authenticate(false);
	harness.clear();
	resolveMetadata(metadata);
	await login;
	assert.equal(harness.value(), null);
});

test('an old response cannot overwrite the date after logout and a new login', async () => {
	let resolveOldMetadata;
	let requests = 0;
	const harness = createHarness(() =>
		++requests === 1
			? new Promise((resolve) => {
					resolveOldMetadata = resolve;
			  })
			: Promise.resolve(metadata)
	);
	harness.authenticate(true);
	const oldLogin = harness.refresh();
	harness.authenticate(false);
	harness.clear();
	harness.authenticate(true);
	await harness.refresh();
	assert.equal(harness.value(), formattedDate);

	resolveOldMetadata({ executedAt: '2025-01-01T09:00:00' });
	await oldLogin;
	assert.equal(harness.calls.length, 2);
	assert.equal(harness.value(), formattedDate);
});

test('a response for the previous user is ignored after a user switch', async () => {
	let resolveMetadata;
	const harness = createHarness(
		() =>
			new Promise((resolve) => {
				resolveMetadata = resolve;
			}),
		{
			authenticated: true,
			user: 'lena'
		}
	);
	const previousUser = harness.refresh();
	harness.setUser('daniel');
	resolveMetadata(metadata);
	await previousUser;
	assert.equal(harness.value(), null);
});

for (const firstResult of ['missing', 'failed', 'invalid']) {
	test(`polling recovers an initially ${firstResult} metadata response`, async () => {
		let attempts = 0;
		const harness = createHarness(
			async () => {
				if (++attempts > 1) return metadata;
				if (firstResult === 'failed') throw new Error('Temporary metadata failure');
				if (firstResult === 'invalid') return { executedAt: 'not-a-date' };
				return null;
			},
			{ authenticated: true }
		);
		await harness.refresh();
		assert.equal(harness.value(), null);
		assert.equal(harness.errors.length, firstResult === 'failed' ? 1 : 0);

		await harness.refresh();
		assert.equal(harness.calls.length, 2);
		assert.equal(harness.value(), formattedDate);
	});
}
