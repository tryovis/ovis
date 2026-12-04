import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
const require = createRequire(new URL('../../../Backend/Apollo/package.json', import.meta.url));
const { buildASTSchema, parse, validate } = require('graphql');
const { mergeTypeDefs } = require('@graphql-tools/merge');
const schemaDir = new URL('../../../Backend/Apollo/schema/', import.meta.url);
const schema = buildASTSchema(
	mergeTypeDefs(
		fs
			.readdirSync(schemaDir)
			.filter((f) => f.endsWith('.graphql'))
			.map((f) => require(fileURLToPath(new URL(f, schemaDir))))
	)
);

test('all MTB diagram choices are valid in both chart APIs and retain the MTB filter', async () => {
	const output = await build({
		entryPoints: [fileURLToPath(new URL('../routes/dnpm/model.ts', import.meta.url))],
		bundle: true,
		write: false,
		format: 'esm',
		platform: 'node'
	});
	const { mtbChartOptions, overviewColumns, mtbFilter } = await import(
		'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64')
	);
	const scope = JSON.parse(mtbFilter);
	assert.equal(scope.operand, 'OR');
	assert.deepEqual(
		scope.children.map(({ value }) => value),
		['MTB', 'mtb']
	);
	const {
		internal: { localQuery }
	} = require('./astTranslator.js');
	const query = JSON.stringify(localQuery(scope, 'tumorBoard'));
	assert.match(query, /\"MTB\"/);
	assert.match(query, /\"mtb\"/);
	const options = mtbChartOptions((key) => key, 'de');
	const fields = overviewColumns((key) => key, 'de').map((column) => column.data);
	assert.equal(fields.length, 14);
	assert.deepEqual(fields.slice(0, 4), ['patID', 'tumorID', 'icd10', 'histology']);
	assert.deepEqual(fields.slice(6), [
		'originalRecommendation',
		'rationaleTherapyRecommendation',
		'nctMaster',
		'dnpmTargetFound',
		'molecularCounseling',
		'dnpmMvFirstConsentDate',
		'dnpmMvConsentStatus',
		'dnpmHumanGeneticRecommendation'
	]);
	assert.ok(!fields.includes('dnpmMolecularReportDates'));
	assert.ok(!options.some((option) => option.value === 'dnpmMolecularReportDates'));
	const flagged = overviewColumns((key) => key, 'de').filter((column) => column.headerClass);
	assert.deepEqual(
		flagged.map((column) => column.data),
		['rationaleTherapyRecommendation', 'nctMaster']
	);
	assert.match(flagged[0].headerTooltip, /Münchner Schema nicht vorhanden/);
	assert.ok(
		!fields.includes('type') && !fields.includes('praepost') && !fields.includes('presentationMode')
	);
	assert.ok(!fields.includes('recommendation'));
	assert.ok(!fields.includes('tbInternal'));
	assert.ok(!fields.includes('organizationalUnit'));
	assert.ok(!options.some((option) => option.value === 'originalRecommendation'));
	assert.ok(options.some((option) => option.value === 'dnpmMvConsentStatus'));
	const api = await load(
		{ data: { getCategoryChart: { label: [], count: [] }, getTimeChart: [] } },
		'./gql-generic.ts'
	);
	for (const { value } of options) {
		assert.ok(fields.includes(value));
		assert.ok(!['dnpmMvFirstConsentDate', 'type', 'praepost'].includes(value));
		await api.getCategoryChart(value, 'tumorBoard', mtbFilter);
		await api.getTimeChart('tumorBoard', value, false, 'all', 'years', mtbFilter);
	}
	for (const request of api.requests) assert.deepEqual(validate(schema, parse(request.query)), []);
});
async function load(response, file = './gql-dnpm.ts') {
	const requests = [];
	globalThis.dnpmFetch = async (_url, init) => {
		requests.push(JSON.parse(init.body));
		return { ok: true, json: async () => response };
	};
	const output = await build({
		entryPoints: [fileURLToPath(new URL(file, import.meta.url))],
		bundle: true,
		write: false,
		format: 'esm',
		platform: 'node',
		plugins: [
			{
				name: 'fetch-fixture',
				setup(build) {
					build.onResolve({ filter: /^\.\/gql-url$/ }, (args) => ({
						path: args.path,
						namespace: 'fixture'
					}));
					build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
						contents:
							"export const dataUrl='/graphql'; export const graphqlFetch=(...args)=>globalThis.dnpmFetch(...args);"
					}));
				}
			}
		]
	});
	const module = await import(
		'data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64')
	);
	return { ...module, requests };
}
test('overview queries the existing TB collection with its original cohort and validates against the schema', async () => {
	const { getDnpmOverview, requests } = await load(
		{
			data: {
				getTumorBoard: [
					{
						_id: '1',
						tumorBoardOccurrenceDate: Date.UTC(2026, 8, 15),
						dnpmMvFirstConsentDate: Date.UTC(2026, 7, 1),
						dnpmMvConsentStatus: 'widerrufen',
						dnpmMissingFields: ['referrer']
					},
					{ _id: '2', tumorBoardOccurrenceDate: null, dnpmTargetFound: null }
				]
			}
		},
		'./gql-dnpm.ts'
	);
	const filter = JSON.stringify({
		operand: 'AND',
		children: [{ system: 'patient', key: 'gender', type: 'EQUALS', value: 'w' }]
	});
	const rows = await getDnpmOverview('cursor', 20, filter);
	assert.deepEqual(validate(schema, parse(requests[0].query)), []);
	assert.deepEqual(requests[0].variables, { continueFromID: 'cursor', limit: 20, filter });
	assert.equal(rows.length, 2);
	assert.equal(rows[0].tumorBoardOccurrenceDate, '15.09.2026');
	assert.equal(rows[0].dnpmMvFirstConsentDate, '01.08.2026');
	assert.equal(rows[0].dnpmMvConsentStatus, 'widerrufen');
	assert.deepEqual(rows[0].dnpmMissingFields, ['referrer']);
	assert.equal(rows[1].tumorBoardOccurrenceDate, null);
	assert.equal(rows[1].dnpmTargetFound, null);
});

test('overview distinguishes a backend failure from an empty result', async () => {
	const failed = await load({ errors: [{ message: 'synthetic failure' }] }, './gql-dnpm.ts');
	await assert.rejects(failed.getDnpmOverview(null, 20, null));
	const empty = await load({ data: { getTumorBoard: [] } }, './gql-dnpm.ts');
	assert.deepEqual(await empty.getDnpmOverview(null, 20, null), []);
});

test('recommendations read only DNPM and preserve the separate linked follow-up history', async () => {
	const source = {
		_id: 'r1',
		substances: 'DNPM A / B',
		studyRecommendations: 'DNPM Trial',
		dnpmOccurrenceDate: Date.UTC(2026, 0, 1),
		latestCostCoverageDate: Date.UTC(2026, 1, 1),
		latestCostCoverageStatus: 'abgelehnt',
		followUpCount: 1,
		followUps: [
			{ sourceID: 'f1', costCoverageStatus: 'abgelehnt', dnpmOccurrenceDate: Date.UTC(2026, 1, 1) }
		]
	};
	const api = await load({ data: { getDnpm: [source] } });
	const filter = JSON.stringify({
		system: 'dnpm',
		key: 'eventType',
		type: 'EQUALS',
		value: 'recommendation'
	});
	const [row] = await api.getDnpmRecommendations(null, 20, filter);
	assert.deepEqual(validate(schema, parse(api.requests[0].query)), []);
	assert.equal(api.requests[0].variables.filter, filter);
	assert.doesNotMatch(api.requests[0].query, /getStudy|getAllTherapies|getTumorBoard/);
	assert.equal(row.substances, source.substances);
	assert.equal(row.studyRecommendations, source.studyRecommendations);
	assert.equal(row.dnpmOccurrenceDate, '01.01.2026');
	assert.equal(row.latestCostCoverageDate, '01.02.2026');
	assert.deepEqual(row.followUps, source.followUps);
	const failed = await load({ errors: [{ message: 'failed' }] });
	await assert.rejects(failed.getDnpmRecommendations(null, 20, filter));
});

test('therapy history preserves each DNPM source row and missing values without deriving dates or board links', async () => {
	const sourceRows = [
		{
			_id: 'a',
			sourceID: '1',
			patID: 'p1',
			tumorID: 't1',
			lineNumber: 1,
			startDate: Date.UTC(2024, 0, 1),
			endDate: Date.UTC(2024, 5, 30),
			substances: 'A, B'
		},
		{
			_id: 'b',
			sourceID: '2',
			patID: 'p1',
			tumorID: 't1',
			lineNumber: 4,
			startDate: Date.UTC(2024, 6, 1),
			endDate: null,
			substances: 'C'
		},
		{
			_id: 'c',
			sourceID: '3',
			patID: 'p2',
			tumorID: null,
			lineNumber: null,
			startDate: null,
			endDate: null,
			substances: null
		}
	];
	const api = await load({ data: { getDnpm: sourceRows } });
	const filter = JSON.stringify({
		operand: 'AND',
		children: [
			{ system: 'dnpm', key: 'eventType', type: 'EQUALS', value: 'therapyLine' },
			{ system: 'patient', key: 'patID', type: 'EQUALS', value: 'p1' }
		]
	});
	const rows = await api.getDnpmTherapyHistory('cursor', 20, filter);
	assert.match(api.requests[0].query, /\blineNumber\b/);
	assert.deepEqual(
		rows.map((row) => row.lineNumber),
		[1, 4, null]
	);
	assert.deepEqual(validate(schema, parse(api.requests[0].query)), []);
	assert.deepEqual(api.requests[0].variables, { continueFromID: 'cursor', limit: 20, filter });
	assert.deepEqual(
		rows.map((row) => row.sourceID),
		['1', '2', '3']
	);
	assert.equal(rows[0].startDate, '01.01.2024');
	assert.equal(rows[0].endDate, '30.06.2024');
	assert.equal(rows[1].endDate, null);
	assert.deepEqual(rows[2], sourceRows[2]);
	assert.ok(rows.every((row) => !Object.hasOwn(row, 'tumorBoardID')));
	assert.deepEqual(
		rows.map((row) => row.substances),
		['A, B', 'C', null]
	);
	const failed = await load({ errors: [{ message: 'unavailable' }] });
	await assert.rejects(failed.getDnpmTherapyHistory(null, 20, filter));
	const empty = await load({ data: { getDnpm: [] } });
	assert.deepEqual(await empty.getDnpmTherapyHistory(null, 20, filter), []);
});
