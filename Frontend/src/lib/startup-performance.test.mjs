import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import ts from 'typescript';

const code = ts.transpileModule(
	fs.readFileSync(new URL('./startup-performance.ts', import.meta.url), 'utf8'),
	{
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
	}
).outputText;
const { createPerformanceRecorder, catalogueTimingDetails } = await import(
	`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
);

function fixture(enabled = true) {
	let clock = 100;
	const logs = [];
	const recorder = createPerformanceRecorder({
		now: () => clock,
		output: (entry) => logs.push(entry),
		enabled
	});
	return {
		recorder,
		logs,
		advance: (ms) => {
			clock += ms;
		}
	};
}

test('diagnostics do nothing until enabled', () => {
	const { recorder, logs, advance } = fixture(false);
	const end = recorder.begin('login.keycloak');
	advance(100);
	end();
	recorder.mark('session.ready');
	assert.deepEqual(recorder.snapshot().entries, []);
	assert.deepEqual(logs, []);
});

test('parallel operations and pending durations are measured independently', () => {
	const { recorder, logs, advance } = fixture();
	recorder.start('login');
	const rows = recorder.begin('table.rows');
	advance(20);
	const count = recorder.begin('table.count');
	advance(60);
	rows();
	advance(30);
	assert.deepEqual(
		recorder
			.snapshot()
			.entries.map(({ startMs, durationMs, status }) => ({ startMs, durationMs, status })),
		[
			{ startMs: 0, durationMs: 80, status: 'ok' },
			{ startMs: 20, durationMs: 90, status: 'running' }
		]
	);
	count('error');
	count();
	assert.equal(logs.length, 2);
	assert.equal(logs[1].status, 'error');
	assert.equal(recorder.snapshot().reason, 'login');
});

test('new attempts discard old completions and record each milestone once per run', () => {
	const { recorder, logs, advance } = fixture();
	const obsolete = recorder.begin('old-request');
	advance(500);
	recorder.start('login');
	obsolete();
	advance(50);
	recorder.mark('content.first-table-draw');
	recorder.mark('content.first-table-draw');
	assert.equal(logs.length, 1);
	assert.equal(recorder.snapshot().entries[0].startMs, 50);
	recorder.setEnabled(false);
	assert.deepEqual(recorder.snapshot().entries, []);
});

test('reports are bounded snapshots and contain no operation payloads', () => {
	const { recorder } = fixture();
	for (let i = 0; i < 410; i++) recorder.begin('graphql.getUser.headers')();
	const report = recorder.snapshot();
	assert.equal(report.entries.length, 400);
	assert.equal(report.dropped, 10);
	assert.deepEqual(Object.keys(report.entries[0]).sort(), [
		'durationMs',
		'id',
		'phase',
		'startMs',
		'status'
	]);
	report.entries[0].phase = 'modified snapshot';
	assert.equal(recorder.snapshot().entries[0].phase, 'graphql.getUser.headers');
});

test('catalogue metrics include only allowed numeric response metadata', () => {
	const { recorder } = fixture();
	const response = new Response(null, {
		headers: {
			'content-length': '120',
			'x-ovis-catalogue-bytes': '1000',
			'server-timing': 'catalogue_auth;dur=2.3, catalogue_source;dur=4, secret;desc="PRIVATE_DATA"'
		}
	});
	recorder.begin('catalogue.fetch-and-decode')('ok', {
		...catalogueTimingDetails(response),
		private: 'PRIVATE_DATA',
		serverCompressMs: NaN
	});
	const entry = recorder.snapshot().entries[0];
	assert.equal(entry.transferBytes, 120);
	assert.equal(entry.decodedBytes, 1000);
	assert.equal(entry.serverAuthMs, 2.3);
	assert.equal(entry.serverSourceMs, 4);
	assert.equal(entry.httpStatus, 200);
	assert.equal(entry.serverCompressMs, undefined);
	assert.doesNotMatch(JSON.stringify(entry), /PRIVATE_DATA/);
});
