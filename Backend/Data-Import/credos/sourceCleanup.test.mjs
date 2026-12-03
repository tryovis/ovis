import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const cwd = fileURLToPath(new URL('.', import.meta.url));
const core = ['npat', 'tzpi', 'tzes', 'tzvs', 'tzti', 'dd07v'];
const studies = ['3ctstudie', '3ctstud_pat', '3ctutms_pat', '3ctstud_org', '3ctorganisa'];

for (const scenario of ['keep', 'delete', 'replaced file', 'failed processing', 'other upload', 'UTMS disabled']) {
	test('CREDOS source retention: ' + scenario, async t => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ovis-exports-'));
		t.after(() => fs.rm(dir, { recursive: true, force: true }));
		const credos = path.join(dir, 'credos'), ulm = path.join(dir, 'ulm');
		await fs.mkdir(credos);
		await fs.mkdir(ulm);
		for (const [folder, names] of [[credos, [...core, 'unused']], [ulm, studies]]) {
			for (const name of names) await fs.writeFile(path.join(folder, name + '.txt'), 'PATNR\n');
		}
		const output = path.join(dir, 'omock.json');
		const original = path.join(credos, 'npat.txt');
		let requests = 0;
		const server = http.createServer(async (req, res) => {
			if (req.method === 'POST') {
				for await (const chunk of req) { /* consume the real generated upload */ }
				if (scenario === 'replaced file') await fs.writeFile(original, 'next delivery');
				res.writeHead(202).end(JSON.stringify({ uploadId: 'this-upload' }));
				return;
			}
			requests++;
			assert.equal(req.url, '/health');
			assert.ok(await fs.stat(original), 'retain sources while processing');
			const failed = scenario === 'failed processing';
			const state = { lastProcessedUploadId: scenario === 'other upload' ? 'different' : 'this-upload' };
			if (failed) state.lastProcessedUploadId = null;
			res.writeHead(failed ? 503 : 200).end(JSON.stringify({ state }));
		});
		await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
		t.after(() => server.close());
		const env = { ...process.env, STUDY_SYSTEM: scenario === 'UTMS disabled' ? '' : 'ULM',
			STUDY_ULM_DIR: ulm, CREDOS_EXPORT_DIR: credos, CREDOS_OMOCK_OUTPUT: output,
			OMOCK_TO_UPLOAD: output, OVIS_PREPROCESSOR_URL: 'http://127.0.0.1:' + server.address().port + '/omock' };
		delete env.OVIS_SOURCE_MANIFEST;
		if (scenario !== 'keep') env.OVIS_SOURCE_MANIFEST = path.join(dir, 'manifest');
		await exec(process.execPath, ['credosImporter.mjs'], { cwd, env, timeout: 15000 });
		const upload = exec(process.execPath, ['upload-omock.mjs'], { cwd, env, timeout: 15000 });
		if (['failed processing', 'other upload'].includes(scenario)) await assert.rejects(upload);
		else await upload;
		assert.equal(requests, scenario === 'keep' ? 0 : 1);
		const deleted = scenario === 'delete' || scenario === 'UTMS disabled';
		assert.deepEqual((await fs.readdir(credos)).sort(),
			(deleted ? ['unused'] : [...core, 'unused']).map(n => n + '.txt').sort());
		assert.deepEqual((await fs.readdir(ulm)).sort(), scenario === 'delete' ? [] : studies.map(n => n + '.txt').sort());
		if (scenario === 'replaced file') assert.equal(await fs.readFile(original, 'utf8'), 'next delivery');
	});
}
