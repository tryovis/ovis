import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('./scoped-filter.ts', import.meta.url), 'utf8');
const transpile = (text) =>
	ts.transpileModule(text, {
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
	}).outputText;
const { withFixedFilter } = await import(
	`data:text/javascript;base64,${Buffer.from(transpile(source)).toString('base64')}`
);

const scope = { key: 'generalType', type: 'EQUALS', system: 'therapy', value: 'other' };
const fixedFilter = JSON.stringify(scope);
const active = {
	operand: 'OR',
	children: [
		{ key: 'subType', type: 'EQUALS', system: 'therapy', value: 'TACE' },
		{ key: 'gender', type: 'EQUALS', system: 'patient', value: 'w' }
	]
};

test('time chart combines fixed MTB scope with the current cohort, without retaining a disabled old filter', async () => {
	const source = fs.readFileSync(
		new URL('../components/GenericTimeChart.svelte', import.meta.url),
		'utf8'
	);
	const script = source.match(/<script lang="ts">([\s\S]*?)<\/script>/)[1];
	const parsed = ts.createSourceFile('GenericTimeChart.ts', script, ts.ScriptTarget.Latest, true);
	const buildFilter = parsed.statements.find(
		(node) => ts.isFunctionDeclaration(node) && node.name.text === 'buildFilter'
	);
	const mtb = { system: 'tumorBoard', key: 'type', type: 'EQUALS', value: 'MTB' };
	const assigned = {
		operand: 'AND',
		children: [{ system: 'patient', key: 'gender', type: 'EQUALS', value: 'w' }]
	};
	const context = vm.createContext({
		withFixedFilter,
		fixedFilter: JSON.stringify(mtb),
		filterActive: true,
		filter: JSON.stringify({ operand: 'AND', children: [{ key: 'stale', value: 'old' }] }),
		dataPasser: { getAstAPI: () => active },
		addUserFilter: async (current) => ({ operand: 'AND', children: [current, assigned] })
	});
	vm.runInContext(transpile(buildFilter.getText(parsed)), context);
	assert.deepEqual(JSON.parse(await context.buildFilter()), {
		operand: 'AND',
		children: [mtb, { operand: 'AND', children: [active, assigned] }]
	});
	context.filterActive = false;
	assert.deepEqual(JSON.parse(await context.buildFilter()), {
		operand: 'AND',
		children: [mtb, { operand: 'AND', children: [{ operand: 'OR', children: [] }, assigned] }]
	});
});

test('fixed filter always intersects a cohort OR without losing a leaf or empty-filter scope', () => {
	assert.equal(withFixedFilter(JSON.stringify(active), null), JSON.stringify(active));
	assert.deepEqual(JSON.parse(withFixedFilter(JSON.stringify(active), fixedFilter)), {
		operand: 'AND',
		children: [scope, active]
	});
	const leaf = active.children[0];
	assert.deepEqual(JSON.parse(withFixedFilter(JSON.stringify(leaf), fixedFilter)), {
		operand: 'AND',
		children: [scope, leaf]
	});
	for (const empty of [null, 'null', '{"operand":"OR","children":[]}']) {
		assert.deepEqual(JSON.parse(withFixedFilter(empty, fixedFilter)), {
			operand: 'AND',
			children: [scope]
		});
	}
	assert.throws(() => withFixedFilter('invalid json', fixedFilter));
});

// Execute the real component paths for paging and export to verify that both
// row and count requests receive the same scope (including column filters).
const component = fs.readFileSync(
	new URL('../components/GenericTable.svelte', import.meta.url),
	'utf8'
);
const script = component.match(/<script lang="ts">([\s\S]*?)<\/script>/)[1];
const parsed = ts.createSourceFile('GenericTable.ts', script, ts.ScriptTarget.Latest, true);
const functions = parsed.statements
	.filter(
		(statement) =>
			ts.isFunctionDeclaration(statement) &&
			['getActiveFilter', 'fetchServerPage', 'getExportContext', 'getExportTableData'].includes(
				statement.name.text
			)
	)
	.map((statement) => statement.getText(parsed))
	.join('\n');

test('table page, counts and full export retain scope, paging and column filters', async () => {
	const calls = [];
	const request = {
		offset: 20,
		limit: 10,
		sortField: 'subType',
		sortDirection: 'asc',
		columnFilters: [{ field: 'status', value: 'Durchgeführt' }]
	};
	const context = vm.createContext({
		structuredClone,
		withFixedFilter,
		fixedFilter,
		filterActive: true,
		filter: '',
		dataPasser: { getAstAPI: () => active },
		addUserFilter: async (filter) => filter,
		latestPageRequest: 0,
		activePageRequest: null,
		exportSnapshot: null,
		headlineTitle: 'Therapy details',
		loading: false,
		loadingActive: true,
		loadingComplete: true,
		collection: 'therapy',
		countCollection: undefined,
		columns: [{ data: 'subType', numOfObj: false }],
		totalCountCache: new Map(),
		filteredCountCache: new Map(),
		loadTablePageInParallel: async ({ loadRows, loadTotal, loadFiltered }) => ({
			rows: await loadRows(),
			total: await loadTotal(),
			filtered: await loadFiltered()
		}),
		fetchTableRows: async (_getRows, pageRequest, filter) => {
			calls.push({ type: 'rows', request: pageRequest, filter });
			return [{ therapyID: '1' }];
		},
		getTableCount: async (collection, filter, columnFilters) => {
			calls.push({ type: 'count', collection, filter, columnFilters });
			return 1;
		},
		getTableData: () => {},
		prepareTableRows: (rows) => rows,
		destroyed: false,
		tableData: [],
		fetchAllTableRows: async ({ baseRequest, pageSize, fetchPage }) =>
			fetchPage({ ...baseRequest, offset: 0, limit: pageSize })
	});
	vm.runInContext(
		transpile(
			functions +
				'\nglobalThis.harness = { fetchServerPage, getExportContext, getExportTableData };'
		),
		context
	);
	await context.harness.fetchServerPage(request);
	await context.harness.getExportContext();
	await context.harness.getExportTableData(() => {});
	assert.equal(calls.length, 5);
	for (const call of calls) {
		assert.deepEqual(JSON.parse(call.filter), { operand: 'AND', children: [scope, active] });
	}
	const rowCalls = calls.filter(({ type }) => type === 'rows');
	assert.equal(rowCalls[0].request, request);
	assert.equal(rowCalls[1].request.offset, 0);
	assert.equal(rowCalls[1].request.limit, 1000);
	// The export page is fetched from the export snapshot, so its request is a copy.
	assert.deepEqual(rowCalls[1].request.columnFilters, request.columnFilters);
	assert.equal(rowCalls[1].request.sortField, request.sortField);
	assert.equal(rowCalls[1].request.sortDirection, request.sortDirection);
	assert.deepEqual(
		calls.filter(({ type }) => type === 'count').at(-1).columnFilters,
		request.columnFilters
	);

	context.filterActive = false;
	calls.length = 0;
	await context.harness.fetchServerPage(request);
	for (const call of calls) {
		assert.deepEqual(JSON.parse(call.filter), { operand: 'AND', children: [scope] });
	}
});
