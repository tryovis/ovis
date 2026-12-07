// Real local HTTP + Chrome transport; synthetic catalogue and authorization only.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.OVIS_PLAYWRIGHT_MODULE || 'playwright');
const outfile = path.join(os.tmpdir(), `ovis-catalogue-http-${randomUUID()}.mjs`);
await build({ entryPoints: [fileURLToPath(new URL('../src/lib/server/catalogue-delivery.ts', import.meta.url))], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
const { createCatalogueDelivery } = await import(pathToFileURL(outfile).href);
await fs.unlink(outfile);
let restricted = false;
const data = [{ key: 'patient', childCategories: [{ key: 'patID', system: 'patient', criteria: Array.from({ length: 20000 }, (_, i) => ({ key: `SYN-${i}`, label: `Synthetic patient ${i}` })) }] }];
const raw = JSON.stringify(data);
const handler = createCatalogueDelivery({
	authorize: async (request) => request.headers.get('authorization') === 'Bearer synthetic'
		? { userId: 'synthetic', sub: 'synthetic', role: 'user', anonymous: false, cohortRestricted: restricted, pseudonymization: false }
		: new Response('Denied', { status: 403 }),
	statFile: async () => ({ isFile: () => true, mtimeMs: 10, ctimeMs: 10, size: Buffer.byteLength(raw), ino: 1 }),
	readText: async () => raw
});
const server = http.createServer(async (req, res) => {
	try {
		if (req.url === '/') { res.end('<!doctype html><title>Synthetic catalogue transport test</title>'); return; }
		const response = await handler({ request: new Request('http://localhost/api/catalogue', { headers: req.headers }) });
		res.writeHead(response.status, Object.fromEntries(response.headers));
		res.end(Buffer.from(await response.arrayBuffer()));
	} catch { res.writeHead(500); res.end(); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
	browser = await chromium.launch({ headless: true, ...(process.env.OVIS_CHROMIUM ? { executablePath: process.env.OVIS_CHROMIUM } : {}) });
	const page = await browser.newPage();
	await page.goto(`http://127.0.0.1:${server.address().port}/`);
	const fetchCatalogue = (etag = null, authorized = true) => page.evaluate(async ({ etag, authorized }) => {
		const headers = authorized ? { authorization: 'Bearer synthetic' } : {};
		if (etag) headers['if-none-match'] = etag;
		const response = await fetch('/api/catalogue', { headers, cache: 'no-store' });
		const text = await response.text();
		return { status: response.status, etag: response.headers.get('etag'), encoding: response.headers.get('content-encoding'),
			bytes: Number(response.headers.get('content-length')), decoded: Number(response.headers.get('x-ovis-catalogue-bytes')),
			textLength: text.length, count: response.status === 200 ? JSON.parse(text).data[0].childCategories[0].criteria.length : null };
	}, { etag, authorized });
	const first = await fetchCatalogue();
	assert.equal(first.status, 200);
	assert.equal(first.encoding, 'gzip');
	assert.equal(first.count, 20000);
	assert.ok(first.bytes < first.decoded / 4);
	const unchanged = await fetchCatalogue(first.etag);
	assert.equal(unchanged.status, 304);
	assert.equal(unchanged.textLength, 0);
	restricted = true;
	const changed = await fetchCatalogue(first.etag);
	assert.equal(changed.status, 200);
	assert.equal(changed.count, 0);
	assert.notEqual(changed.etag, first.etag);
	assert.equal((await fetchCatalogue(changed.etag, false)).status, 403);
	console.log(JSON.stringify({ passed: true, decodedBytes: first.decoded, transferredBytes: first.bytes, unchangedStatus: unchanged.status }));
} finally {
	await browser?.close();
	await new Promise((resolve) => server.close(resolve));
}
