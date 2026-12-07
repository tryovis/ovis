import assert from 'node:assert/strict';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const outfile = path.join(os.tmpdir(), `ovis-catalogue-${randomUUID()}.mjs`);
await build({
	entryPoints: [fileURLToPath(new URL('./catalogue-delivery.ts', import.meta.url))],
	outfile,
	bundle: true,
	platform: 'node',
	format: 'esm',
	logLevel: 'silent'
});
const { createCatalogueDelivery, acceptsGzip } = await import(pathToFileURL(outfile).href);
await fs.unlink(outfile);

const data = [
	{
		key: 'patient',
		childCategories: [
			{ key: 'firstName', system: 'patient', criteria: [{ key: 'SYN-NAME' }] },
			{
				key: 'patID',
				system: 'patient',
				criteria: Array.from({ length: 20000 }, (_, i) => ({
					key: `SYN-${i}`,
					label: `Synthetic patient ${i}`
				}))
			}
		]
	}
];
const ordinary = {
	userId: 'synthetic',
	sub: 'synthetic-sub',
	role: 'user',
	anonymous: false,
	cohortRestricted: false,
	pseudonymization: false
};
const request = (headers = {}) => ({
	request: new Request('http://localhost/api/catalogue', { headers })
});
function fixture() {
	let policy = ordinary;
	let raw = JSON.stringify(data);
	let stamp = 10;
	let reads = 0;
	let authorizations = 0;
	const handler = createCatalogueDelivery({
		authorize: async () => {
			authorizations++;
			return policy;
		},
		statFile: async () => ({
			isFile: () => true,
			mtimeMs: stamp,
			ctimeMs: stamp,
			ino: 1,
			size: Buffer.byteLength(raw)
		}),
		readText: async () => {
			reads++;
			return raw;
		},
		fetchUpstream: async () => {
			throw new Error('Unexpected upstream access');
		}
	});
	return {
		handler,
		reads: () => reads,
		authorizations: () => authorizations,
		policy: (value) => {
			policy = value;
		},
		update: (value) => {
			raw = JSON.stringify(value);
			stamp++;
		}
	};
}

test('gzip preserves all catalogue values and substantially reduces the synthetic payload', async () => {
	const f = fixture();
	const response = await f.handler(request({ 'accept-encoding': 'br, gzip, deflate' }));
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('content-encoding'), 'gzip');
	const compressed = Buffer.from(await response.arrayBuffer());
	const decoded = gunzipSync(compressed);
	assert.deepEqual(JSON.parse(decoded).data, data);
	assert.equal(Number(response.headers.get('content-length')), compressed.length);
	assert.equal(Number(response.headers.get('x-ovis-catalogue-bytes')), decoded.length);
	assert.ok(compressed.length < decoded.length / 4);
	assert.match(response.headers.get('server-timing'), /catalogue_auth;dur=/);
	assert.match(response.headers.get('cache-control'), /no-store/);
	console.log(`Synthetic catalogue: ${decoded.length} bytes -> ${compressed.length} bytes gzip`);
});

test('unchanged catalogues return an empty 304 after authorization without rereading the file', async () => {
	const f = fixture();
	const first = await f.handler(request());
	const etag = first.headers.get('etag');
	const unchanged = await f.handler(request({ 'if-none-match': etag }));
	assert.equal(unchanged.status, 304);
	assert.equal(await unchanged.text(), '');
	assert.equal(f.reads(), 1);
	assert.equal(f.authorizations(), 2);
	f.policy(new Response('Denied', { status: 403 }));
	assert.equal((await f.handler(request({ 'if-none-match': etag }))).status, 403);
	assert.equal(f.reads(), 1);
});

test('policy changes invalidate validators and cannot reuse unrestricted compressed data', async () => {
	const f = fixture();
	const first = await f.handler(request({ 'accept-encoding': 'gzip' }));
	f.policy({ ...ordinary, cohortRestricted: true, pseudonymization: true });
	const restricted = await f.handler(
		request({ 'accept-encoding': 'gzip', 'if-none-match': first.headers.get('etag') })
	);
	assert.equal(restricted.status, 200);
	assert.notEqual(restricted.headers.get('etag'), first.headers.get('etag'));
	assert.deepEqual((await restricted.json()).data, [
		{ key: 'patient', childCategories: [{ key: 'patID', system: 'patient', criteria: [] }] }
	]);
	f.policy(ordinary);
	const restored = await f.handler(request({ 'if-none-match': restricted.headers.get('etag') }));
	assert.deepEqual((await restored.json()).data, data);
	assert.equal(f.reads(), 1);
});

test('new imports replace the source, compressed representation and validator', async () => {
	const f = fixture();
	const first = await f.handler(request({ 'accept-encoding': 'gzip' }));
	f.update([{ key: 'diagnosis', childCategories: [] }]);
	const changed = await f.handler(request({ 'if-none-match': first.headers.get('etag') }));
	assert.equal(changed.status, 200);
	assert.deepEqual((await changed.json()).data, [{ key: 'diagnosis', childCategories: [] }]);
	assert.equal(f.reads(), 2);
});

test('gzip negotiation respects explicit exclusions', () => {
	assert.equal(acceptsGzip('gzip;q=0, *;q=1'), false);
	assert.equal(acceptsGzip('gzip;q=0.5'), true);
	assert.equal(acceptsGzip('*;q=0.5'), true);
	assert.equal(acceptsGzip('br'), false);
	assert.equal(acceptsGzip(null), false);
});

test('invalid local catalogue falls back to a valid upstream catalogue', async () => {
	const handler = createCatalogueDelivery({
		authorize: async () => ordinary,
		statFile: async () => ({ isFile: () => true, mtimeMs: 1, ctimeMs: 1, ino: 1, size: 2 }),
		readText: async () => '{}',
		fetchUpstream: async () => new Response(JSON.stringify([{ key: 'diagnosis', childCategories: [] }]))
	});
	const response = await handler(request());
	assert.equal(response.status, 200);
	assert.deepEqual((await response.json()).data, [{ key: 'diagnosis', childCategories: [] }]);
});

test('upstream conditional requests reuse data but reapply the current access policy', async () => {
	let policy = ordinary;
	let calls = 0;
	let fail = false;
	const handler = createCatalogueDelivery({
		authorize: async () => policy,
		statFile: async () => {
			throw Object.assign(new Error('missing'), { code: 'ENOENT' });
		},
		fetchUpstream: async (_url, init) => {
			const headers = new Headers(init.headers);
			assert.equal(headers.get('authorization'), null);
			if (fail) return new Response(null, { status: 503 });
			if (++calls > 1) {
				assert.equal(headers.get('if-none-match'), '"source-1"');
				return new Response(null, { status: 304 });
			}
			return new Response(JSON.stringify({ data, timestamp: 10 }), {
				headers: { etag: '"source-1"' }
			});
		}
	});
	const first = await handler(request());
	const unchanged = await handler(request({ 'if-none-match': first.headers.get('etag') }));
	assert.equal(unchanged.status, 304);
	policy = { ...ordinary, cohortRestricted: true };
	const changed = await handler(request({ 'if-none-match': first.headers.get('etag') }));
	assert.equal(changed.status, 200);
	assert.equal((await changed.json()).data[0].childCategories[1].criteria.length, 0);
	fail = true;
	assert.equal(
		(await handler(request({ 'if-none-match': changed.headers.get('etag') }))).status,
		202
	);
});
