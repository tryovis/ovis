import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('processing acknowledges the exact upload, including queued uploads and failed jobs', async t => {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ovis-catalogue-upload-'));
	await fs.mkdir(path.join(dir, 'Preprocessing'));
	await fs.writeFile(path.join(dir, 'Preprocessing/preprocessor.mjs'), `
		import fs from 'node:fs';
		import { setTimeout as sleep } from 'node:timers/promises';
		const text = fs.readFileSync('Preprocessing/omock.json', 'utf8');
		while (!fs.existsSync('release')) await sleep(20);
		if (text === 'fail') process.exit(1);
		fs.appendFileSync('processed', text + '\\n');
	`);
	await fs.writeFile(path.join(dir, 'createCatalog.mjs'),
		"import fs from 'node:fs'; fs.writeFileSync('ovis-catalogue.json', '[]');");
	const mongo = net.createServer(socket => socket.end()).listen(0, '127.0.0.1');
	await once(mongo, 'listening');
	const probe = net.createServer().listen(0, '127.0.0.1');
	await once(probe, 'listening');
	const port = probe.address().port;
	await new Promise(resolve => probe.close(resolve));
	const child = spawn(process.execPath, [fileURLToPath(new URL('catalogue-service.mjs', import.meta.url))], {
		cwd: dir, stdio: 'ignore', env: { ...process.env, CATALOGUE_SERVICE_PORT: String(port),
			CATALOGUE_SERVICE_HOST: '127.0.0.1', ADDRESS: 'mongodb://127.0.0.1:' + mongo.address().port,
			PROCESS_RETRY_SECONDS: '60', CATALOGUE_PATH: path.join(dir, 'ovis-catalogue.json'),
			OMOCK_PATH: path.join(dir, 'Preprocessing/omock.json') }
	});
	const closed = once(child, 'close');
	t.after(async () => {
		child.kill('SIGKILL');
		await closed;
		mongo.close();
		await fs.rm(dir, { recursive: true, force: true });
	});
	const url = 'http://127.0.0.1:' + port;
	async function waitFor(check) {
		for (let attempt = 0; attempt < 150; attempt++) {
			const data = await fetch(url + '/health', { signal: AbortSignal.timeout(1000) }).then(r => r.json()).catch(() => null);
			if (data && check(data.state)) return data.state;
			await sleep(50);
		}
		assert.fail('Timed out waiting for catalogue state');
	}
	async function upload(body) {
		const response = await fetch(url + '/omock', { method: 'POST', body });
		assert.equal(response.status, 202);
		return response.json();
	}
	await waitFor(state => state.status === 'waiting');
	const a = await upload('first'), c = await upload('latest');
	const rejected = await fetch(url + '/omock', { method: 'POST', body: 'rejected' });
	assert.equal(rejected.status, 409);
	assert.equal(a.queued, false);
	assert.equal(c.queued, true);
	assert.equal(c.state.processingUploadId, a.uploadId);
	assert.equal(c.state.queuedUploadId, c.uploadId);
	await fs.writeFile(path.join(dir, 'release'), '');
	await waitFor(state => state.lastProcessedUploadId === c.uploadId);
	assert.equal(await fs.readFile(path.join(dir, 'processed'), 'utf8'), 'first\nlatest\n');
	const failed = await upload('fail');
	const state = await waitFor(state => state.status === 'error');
	assert.notEqual(failed.uploadId, state.lastProcessedUploadId);
	assert.equal(state.lastProcessedUploadId, c.uploadId);
});
