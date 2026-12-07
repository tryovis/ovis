/* global globalThis */
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import os from 'node:os';
import { unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { build } from 'esbuild';

const outfile = path.join(os.tmpdir(), `ovis-table-page-${randomUUID()}.mjs`);
const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

await build({
	stdin: {
		contents: `
			export { fetchTableRows } from './src/graphQl/table-page.ts';
			export { graphqlFetch } from './src/graphQl/gql-url.ts';
			export { installPerformanceDiagnostics, timeAsync } from './src/lib/startup-performance.ts';
		`,
		resolveDir: frontendRoot,
		sourcefile: 'table-page-test-entry.ts'
	},
	outfile,
	bundle: true,
	format: 'esm',
	platform: 'node',
	logLevel: 'silent',
	plugins: [
		{
			name: 'sveltekit-aliases',
			setup(build) {
				build.onResolve({ filter: /^\$lib\// }, (args) => ({
					path: path.resolve(frontendRoot, 'src/lib', `${args.path.slice('$lib/'.length)}.ts`)
				}));
				build.onResolve({ filter: /^\$app\/paths$/ }, () => ({
					path: '$app/paths',
					namespace: 'sveltekit-stub'
				}));
				build.onLoad({ filter: /.*/, namespace: 'sveltekit-stub' }, () => ({
					contents: "export const base = '';",
					loader: 'js'
				}));
			}
		}
	]
});

const { fetchTableRows, graphqlFetch, installPerformanceDiagnostics, timeAsync } = await import(pathToFileURL(outfile).href);
await unlink(outfile);

const patientQuery = `
	query getPatientCohortOverviewTable ($continueFromID: String, $limit: Int, $filter: String) {
		getAllPatient(continueFromID: $continueFromID, limit: $limit, filter: $filter) {
			_id
			patID
		}
	}
`;

test('table paging does not rewrite a concurrent patient-index request', async () => {
	const requests = [];
	let finishTableRequest;
	const tableResponse = new Promise((resolve) => {
		finishTableRequest = resolve;
	});
	const originalFetch = globalThis.fetch;

	globalThis.fetch = async (_url, init) => {
		requests.push(JSON.parse(init.body));
		if (requests.length === 1) return tableResponse;
		return {};
	};

	try {
		const tableRequest = fetchTableRows(
			() =>
				graphqlFetch('/graphql', {
					method: 'POST',
					body: JSON.stringify({
						query: patientQuery,
						variables: { continueFromID: null, limit: 1, filter: null }
					})
				}).then(() => []),
			{
				offset: 40,
				limit: 10,
				sortField: 'birthDate',
				sortDirection: 'asc',
				columnFilters: [{ field: 'gender', value: 'w' }]
			},
			null
		);

		await graphqlFetch('/graphql', {
			method: 'POST',
			body: JSON.stringify({
				query: patientQuery,
				variables: { continueFromID: 'patient-index-cursor', limit: 2000, filter: null }
			})
		});

		finishTableRequest({});
		await tableRequest;

		assert.equal(requests.length, 2);
		assert.deepEqual(requests[0].variables, {
			continueFromID: null,
			limit: 10,
			filter: null,
			offset: 40,
			sortField: 'birthDate',
			sortDirection: 'asc',
			columnFilters: [{ field: 'gender', value: 'w' }]
		});
		assert.deepEqual(requests[1].variables, {
			continueFromID: 'patient-index-cursor',
			limit: 2000,
			filter: null
		});
		assert.doesNotMatch(requests[1].query, /\$offset/);
	} finally {
		globalThis.fetch = originalFetch;
	}
});

test('enabled diagnostics preserve responses and errors without logging payloads', async () => {
	const original = { fetch: globalThis.fetch, window: globalThis.window, localStorage: globalThis.localStorage, info: console.info };
	const logs = [];
	globalThis.window = {};
	globalThis.localStorage = { setItem() {} };
	console.info = (...args) => logs.push(args);
	try {
		installPerformanceDiagnostics('test');
		window.ovisPerformance.enable();
		const response = new Response('PRIVATE_RESPONSE', { status: 503 });
		globalThis.fetch = async () => response;
		assert.equal(await graphqlFetch('/graphql', {
			method: 'POST',
			body: JSON.stringify({ query: 'query { getCategoryChart(filter: "query PRIVATE_FILTER") { count } }', variables: { private: 'PRIVATE_VARIABLE' } })
		}), response);
		const failure = new Error('PRIVATE_ERROR');
		await assert.rejects(timeAsync('test.failure', async () => { throw failure; }), (error) => error === failure);
		const report = JSON.parse(window.ovisPerformance.json());
		assert.deepEqual(report.entries.map(({ phase, status }) => ({ phase, status })), [
			{ phase: 'graphql.getCategoryChart.headers', status: 'error' },
			{ phase: 'test.failure', status: 'error' }
		]);
		assert.doesNotMatch(JSON.stringify({ report, logs }), /PRIVATE_/);
	} finally {
		window.ovisPerformance.disable();
		globalThis.fetch = original.fetch;
		if (original.window === undefined) delete globalThis.window; else globalThis.window = original.window;
		if (original.localStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = original.localStorage;
		console.info = original.info;
	}
});
