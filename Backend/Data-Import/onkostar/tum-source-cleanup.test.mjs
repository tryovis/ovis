import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

test('TUM cleanup uses the six UTMS inputs, including the study release table', async t => {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ovis-tum-'));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	const app = path.join(root, 'app'), common = path.join(root, 'import-common');
	const source = path.join(root, 'UTMSData'), driver = path.join(app, 'node_modules', 'mariadb');
	for (const dir of [driver, common, source]) await fs.mkdir(dir, { recursive: true });
	// Stand in for the ONKOSTAR patient lookup only. Run the actual TUM reader and merge.
	await fs.writeFile(path.join(driver, 'package.json'), '{"type":"module","exports":"./fixture.mjs"}');
	await fs.writeFile(path.join(driver, 'fixture.mjs'), `
		export const createPool = () => ({ end() {}, totalConnections: () => 1,
			activeConnections: () => 1, idleConnections: () => 0, getConnection() {
			return { query: async () => [{ pids: ['123'] }], release() {} };
		} });
	`);
	for (const name of ['UTMS_TUM.mjs', 'dbLogin.mjs']) {
		await fs.copyFile(new URL(name, import.meta.url), path.join(app, name));
	}
	const helper = path.join(common, 'sourceFiles.mjs');
	await fs.copyFile(new URL('../import-common/sourceFiles.mjs', import.meta.url), helper);
	const tables = {
		'3ctstudie.txt': 'STUDIEN_ID$STUDKN\n1$Fixture',
		'3ctstud_pat.txt': 'STUDIEN_ID$UTMS_PATID\n1$abc',
		'3ctutms_pat.txt': 'UTMS_PATID$PATNR\nabc$123',
		'3ctstud_org.txt': 'STUDIEN_ID$OE_ART',
		'3ctorganisa.txt': 'UTMS_ORGID',
		'3ctstuzusan.txt': 'OBJEKT_ID$ZUSATZANGABE'
	};
	for (const [file, content] of Object.entries(tables)) await fs.writeFile(path.join(source, file), content);
	await fs.writeFile(path.join(source, 'unused.txt'), 'unrelated input');
	const manifest = path.join(root, 'manifest');
	process.env.OVIS_SOURCE_MANIFEST = manifest;
	t.after(() => { delete process.env.OVIS_SOURCE_MANIFEST; });
	const { runUtmsAndMerge } = await import(pathToFileURL(path.join(app, 'UTMS_TUM.mjs')));
	const { saveSourceManifest, cleanProcessedSources } = await import(pathToFileURL(helper));
	const omock = path.join(root, 'omock.json');
	await runUtmsAndMerge({ baseDir: source, omockPath: omock,
		studyTxtPath: path.join(root, 'study.txt'), outTxtPath: path.join(root, 'out.txt') });
	assert.equal(JSON.parse(await fs.readFile(omock, 'utf8')).study[0].shortname, 'Fixture');
	await saveSourceManifest();
	const originalFetch = globalThis.fetch;
	t.after(() => { globalThis.fetch = originalFetch; });
	globalThis.fetch = async () => Response.json({ state: { lastProcessedUploadId: 'tum' } });
	await cleanProcessedSources(Response.json({ uploadId: 'tum' }), 'http://fixture/omock');
	assert.deepEqual(await fs.readdir(source), ['unused.txt']);
});
