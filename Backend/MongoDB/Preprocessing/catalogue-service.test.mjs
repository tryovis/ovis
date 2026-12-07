import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const servicePath = fileURLToPath(new URL('./catalogue-service.mjs', import.meta.url));

async function until(check) {
	const deadline = Date.now() + 10000;
	while (Date.now() < deadline) {
		const result = await check();
		if (result) return result;
		await delay(25);
	}
	assert.fail('Timed out waiting for service state');
}

async function fixture(t, initial = {}) {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ovis-import-cleanup-'));
	const input = path.join(dir, 'incoming', 'omock.json');
	const catalogue = path.join(dir, 'catalogue.json');
	const mongo = net.createServer((socket) => socket.end());
	let child;
	let url;
	let logs = '';
	const marker = (name) => path.join(dir, name);

	async function stop() {
		if (child && child.exitCode === null && child.signalCode === null) {
			const closed = once(child, 'close');
			child.kill('SIGTERM');
			await closed;
		}
	}
	t.after(async () => {
		// Release fixture subprocesses even if an assertion failed while a phase was held.
		for (const name of await fs.readdir(dir)) {
			if (name.startsWith('hold-')) await fs.rm(marker(name), { force: true });
		}
		if (child && child.exitCode === null && child.signalCode === null) {
			await until(async () => {
				const health = await fetch(`${url}/health`).then((res) => res.json());
				return health.state.status !== 'processing';
			}).catch(() => {});
		}
		await stop();
		await new Promise((resolve) => mongo.close(resolve));
		await fs.rm(dir, { recursive: true, force: true });
	});
	await fs.mkdir(path.dirname(input), { recursive: true });
	await fs.mkdir(path.join(dir, 'Preprocessing'));
	const phaseHelpers = `
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
async function phase(name, id) {
  await fs.writeFile(name + '-started-' + id, 'started');
  while (existsSync('hold-' + name + '-' + id)) await delay(20);
  if (existsSync('fail-' + name + '-' + id)) process.exit(1);
}
`;
	// Stub only the database/transform boundary; use the real HTTP service and filesystem.
	await fs.writeFile(
		path.join(dir, 'Preprocessing', 'preprocessor.mjs'),
		`${phaseHelpers}
const data = JSON.parse(await fs.readFile(process.env.OMOCK_PATH, 'utf8'));
await phase('import', data.id);
await fs.writeFile('database.json', JSON.stringify(data));
await fs.appendFile('imports.log', data.id + '\\n');
`
	);
	await fs.writeFile(
		path.join(dir, 'createCatalog.mjs'),
		`${phaseHelpers}
const data = JSON.parse(await fs.readFile('database.json', 'utf8'));
await phase('catalogue', data.id);
await fs.writeFile(process.env.CATALOGUE_PATH, JSON.stringify({ id: data.id }));
`
	);
	for (const [name, content] of Object.entries(initial)) {
		await fs.writeFile(marker(name), content);
	}
	await new Promise((resolve) => mongo.listen(0, '127.0.0.1', resolve));

	async function start() {
		logs = '';
		child = spawn(process.execPath, [servicePath], {
			cwd: dir,
			env: {
				...process.env,
				CATALOGUE_SERVICE_HOST: '127.0.0.1',
				CATALOGUE_SERVICE_PORT: '0',
				OMOCK_PATH: input,
				CATALOGUE_PATH: catalogue,
				ADDRESS: `mongodb://127.0.0.1:${mongo.address().port}`,
				PROCESS_RETRY_SECONDS: '60',
				PREPROCESSOR_NODE_HEAP_MB: '0',
				NODE_MAX_OLD_SPACE_SIZE_MB: '0'
			},
			stdio: ['ignore', 'pipe', 'pipe']
		});
		child.stdout.on('data', (chunk) => (logs += chunk));
		child.stderr.on('data', (chunk) => (logs += chunk));
		url = await until(() => {
			assert.equal(child.exitCode, null, logs);
			return logs.match(/Listening on (http:\/\/[^\s]+)/)?.[1];
		});
	}
	await start();
	return {
		input,
		catalogue,
		marker,
		url: () => url,
		hold: (phase, id) => fs.writeFile(marker(`hold-${phase}-${id}`), ''),
		release: (phase, id) => fs.rm(marker(`hold-${phase}-${id}`)),
		started: (phase, id) => until(() => existsSync(marker(`${phase}-started-${id}`))),
		async upload(id) {
			const response = await fetch(`${url}/omock`, {
				method: 'POST',
				body: JSON.stringify({ id })
			});
			assert.equal(response.status, 202, logs);
			return response.json();
		},
		async state(status) {
			return until(async () => {
				const result = await fetch(`${url}/health`).then((res) => res.json());
				return result.state.status === status && result;
			});
		},
		async restart() {
			await stop();
			await start();
		}
	};
}

test('conditional catalogue requests omit the body and new imports invalidate the validator', async (t) => {
	const f = await fixture(t, { 'catalogue.json': JSON.stringify([{ key: 'patient' }]) });
	const first = await fetch(`${f.url()}/catalogue`);
	assert.equal(first.status, 200);
	const etag = first.headers.get('etag');
	assert.ok(etag);
	await first.arrayBuffer();
	const unchanged = await fetch(`${f.url()}/catalogue`, { headers: { 'if-none-match': etag } });
	assert.equal(unchanged.status, 304);
	assert.equal(await unchanged.text(), '');
	await fs.writeFile(f.catalogue, JSON.stringify([{ key: 'diagnosis' }]));
	const changed = await fetch(`${f.url()}/catalogue`, { headers: { 'if-none-match': etag } });
	assert.equal(changed.status, 200);
	assert.notEqual(changed.headers.get('etag'), etag);
	assert.deepEqual((await changed.json()).data, [{ key: 'diagnosis' }]);
});

test('removes the accepted input only after import AND catalogue success; restarts without raw data', async (t) => {
	const f = await fixture(t);
	await f.hold('import', 'first');
	await f.hold('catalogue', 'first');
	await f.upload('first');
	await f.started('import', 'first');
	assert.ok(existsSync(f.input));
	await f.release('import', 'first');
	await f.started('catalogue', 'first');
	assert.ok(existsSync(f.input));
	await f.release('catalogue', 'first');
	assert.equal((await f.state('ready')).ready, true);
	assert.equal(existsSync(f.input), false);
	assert.deepEqual(JSON.parse(await fs.readFile(f.catalogue)), { id: 'first' });

	const response = await fetch(`${f.url()}/process`, { method: 'POST' });
	assert.equal(response.status, 409);
	assert.equal((await f.state('ready')).ready, true);
	await f.restart();
	assert.equal((await f.state('ready')).ready, true);
	assert.equal(await fs.readFile(f.marker('imports.log'), 'utf8'), 'first\n');
});

for (const failedPhase of ['import', 'catalogue']) {
	test(`retains input on ${failedPhase} failure and removes it after a successful retry`, async (t) => {
		const f = await fixture(t, { [`fail-${failedPhase}-retry`]: '' });
		await f.upload('retry');
		await f.state('error');
		assert.deepEqual(JSON.parse(await fs.readFile(f.input)), { id: 'retry' });
		await fs.rm(f.marker(`fail-${failedPhase}-retry`));
		assert.equal((await fetch(`${f.url()}/process`, { method: 'POST' })).status, 202);
		await f.state('ready');
		assert.equal(existsSync(f.input), false);
	});
}

test('cleanup of one import preserves and processes the queued upload', async (t) => {
	const f = await fixture(t);
	await f.hold('import', 'first');
	await f.hold('import', 'second');
	await f.upload('first');
	await f.started('import', 'first');
	assert.equal((await f.upload('second')).queued, true);
	assert.deepEqual(JSON.parse(await fs.readFile(f.input)), { id: 'first' });
	assert.deepEqual(JSON.parse(await fs.readFile(`${f.input}.queued`)), { id: 'second' });
	const third = await fetch(`${f.url()}/omock`, {
		method: 'POST',
		body: JSON.stringify({ id: 'third' })
	});
	assert.equal(third.status, 409);
	assert.deepEqual(JSON.parse(await fs.readFile(`${f.input}.queued`)), { id: 'second' });
	await f.release('import', 'first');
	await f.started('import', 'second');
	assert.deepEqual(JSON.parse(await fs.readFile(f.input)), { id: 'second' });
	assert.equal(existsSync(`${f.input}.queued`), false);
	await f.release('import', 'second');
	await f.state('ready');
	assert.equal(existsSync(f.input), false);
	assert.equal(await fs.readFile(f.marker('imports.log'), 'utf8'), 'first\nsecond\n');
});

test('an upload finishing after the current import is processed instead of stranded in the queue', async (t) => {
	const f = await fixture(t);
	await f.hold('import', 'first');
	await f.upload('first');
	await f.started('import', 'first');
	const request = http.request(`${f.url()}/omock`, { method: 'POST' });
	const response = once(request, 'response');
	request.write('{"id":');
	await until(() => existsSync(`${f.input}.uploading`));
	await f.release('import', 'first');
	await f.state('ready');
	request.end('"slow"}');
	const [res] = await response;
	res.resume();
	assert.equal(res.statusCode, 202);
	await f.started('catalogue', 'slow');
	await f.state('ready');
	assert.equal(existsSync(f.input), false);
	assert.equal(existsSync(`${f.input}.queued`), false);
	assert.equal(await fs.readFile(f.marker('imports.log'), 'utf8'), 'first\nslow\n');
});

test('rejects overlapping upload streams and cleans up a disconnected upload', async (t) => {
	const f = await fixture(t);
	const request = http.request(`${f.url()}/omock`, { method: 'POST' });
	request.on('error', () => {});
	request.write('{"id":');
	await until(() => existsSync(`${f.input}.uploading`));
	const response = await fetch(`${f.url()}/omock`, { method: 'POST', body: '{}' });
	assert.equal(response.status, 409);
	request.destroy();
	await until(() => !existsSync(`${f.input}.uploading`));
	assert.equal(existsSync(f.input), false);
	await f.state('waiting');
	await f.upload('next');
	await f.state('ready');
	assert.equal(existsSync(f.input), false);
});

test('startup cleans incomplete uploads and recovers a queued accepted import', async (t) => {
	const f = await fixture(t, {
		'incoming/omock.json.queued': JSON.stringify({ id: 'recovered' }),
		'incoming/omock.json.uploading': 'incomplete',
		'incoming/omock.json.queued.uploading': 'incomplete'
	});
	await f.state('ready');
	assert.equal(existsSync(f.input), false);
	assert.equal(existsSync(`${f.input}.queued`), false);
	assert.equal(existsSync(`${f.input}.uploading`), false);
	assert.equal(existsSync(`${f.input}.queued.uploading`), false);
	assert.equal(await fs.readFile(f.marker('imports.log'), 'utf8'), 'recovered\n');
});

test('startup processes and removes an existing import from older versions', async (t) => {
	const f = await fixture(t, { 'incoming/omock.json': JSON.stringify({ id: 'existing' }) });
	await f.state('ready');
	assert.equal(existsSync(f.input), false);
	assert.equal(await fs.readFile(f.marker('imports.log'), 'utf8'), 'existing\n');
});
