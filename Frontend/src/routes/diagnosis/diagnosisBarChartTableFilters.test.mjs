import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import moment from 'moment';
import { createLensHarness } from '../../testhelpers/lensHarness.mjs';
import { createDiagnosisBarChartTableClickHandlers } from './diagnosisBarChartTableFilters.js';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const transpile = (source) =>
	ts.transpileModule(source, {
		compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
	}).outputText;
const { addChartQueryItem } = await import(
	`data:text/javascript;base64,${Buffer.from(transpile(read('../../tableFilterItems.ts'))).toString(
		'base64'
	)}`
);
function extract(path, names) {
	const raw = read(path);
	const source = path.endsWith('.svelte') ? raw.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1] : raw;
	const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
	const found = new Map();
	function visit(node) {
		if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text))
			found.set(node.name.text, node.getText(ast));
		if (ts.isVariableDeclaration(node) && names.includes(node.name.getText(ast)))
			found.set(node.name.getText(ast), `const ${node.getText(ast)};`);
		ts.forEachChild(node, visit);
	}
	visit(ast);
	for (const name of names) assert.ok(found.has(name), name);
	return transpile(
		[...found.values(), ...names.map((name) => `globalThis.${name} = ${name};`)].join('\n')
	);
}
const chartCode = extract('./DiagnosisBarChart.svelte', ['createBarChart', 'addItem']);
const cellCode = extract('../../tableBuilder.ts', ['bindCellClickHandler']);

// Run the real table setup and cell binding, stopping only when rendering starts.
async function fixture({
	restricted = false,
	feature = 'VitalState',
	axis = 'none',
	category = null,
	label = 'am Leben',
	genderWise = false
} = {}) {
	const catalogue = JSON.parse(read('../../../../Backend/MongoDB/ovis-catalogue.json'));
	if (restricted)
		for (const group of catalogue) for (const field of group.childCategories) field.criteria = [];
	const lens = createLensHarness(catalogue);
	const stop = new Error('table captured');
	let table;
	let reloads = 0;
	const ctx = vm.createContext({
		chartLoadToken: 0,
		selectedGender: genderWise,
		selectedFeature: { value: feature },
		selectedAbscissa: { value: axis },
		abscissaKey: null,
		showTop5: false,
		filter: '{}',
		getDiagnosisBarChart: async () => ({
			category: [category],
			groups: [{ label, gender: genderWise ? 'm' : null, count: [7], description: 'Description' }]
		}),
		redrawDiagnosisBarChartTable: async () => {},
		tableShownRows: 8,
		sortingIndex: 4,
		sortingIndexWithoutLongText: 3,
		createTable: (...args) => {
			table = args;
			throw stop;
		},
		createDiagnosisBarChartTableClickHandlers,
		addChartQueryItem,
		dataPasser: lens.dataPasser,
		get: (store) => store,
		userStore: { currentFilter: null },
		copyFilterValue() {},
		reloadOnly: () => reloads++,
		moment,
		console: { log() {} }
	});
	vm.runInContext(chartCode + '\n' + cellCode, ctx);
	await assert.rejects(ctx.createBarChart(), (error) => error === stop);
	const row = table[3][0];
	const columns = table[4];
	return {
		lens,
		row,
		columns,
		reloads: () => reloads,
		click(key) {
			const colIndex = columns.findIndex((col) => col.data === key);
			assert.ok(colIndex >= 0, `missing column ${key}`);
			const cell = { closest: () => ({}) };
			const dt = { settings: () => [{ aoColumns: columns }], row: () => ({ data: () => row }) };
			ctx.bindCellClickHandler(
				() => dt,
				cell,
				row[key],
				colIndex,
				table[0],
				table[1],
				table[8],
				undefined,
				table[9]?.cellClickHandlers
			);
			cell.onclick();
		}
	};
}

for (const restricted of [false, true]) {
	test(`cohort total and count remain display-only (${restricted})`, async () => {
		const h = await fixture({ restricted });
		assert.equal(h.row.category, 'Total');
		h.click('category');
		h.click('count');
		h.click('gender');
		assert.deepEqual(h.lens.query(), [[]]);
		assert.equal(h.reloads(), 0);
	});
	test(`vital status and its description select patient.vitalState (${restricted})`, async () => {
		const h = await fixture({ restricted });
		h.click('VitalState');
		h.click('VitalStateText');
		const rows = h.lens.query()[0];
		assert.equal(rows.length, 1);
		assert.equal(rows[0].system, 'patient');
		assert.equal(rows[0].key, 'vitalState');
		assert.deepEqual(
			rows[0].values.map(({ value }) => value),
			['am Leben']
		);
		assert.equal(h.reloads(), 2);
	});
	test(`surgery and gender cells keep their respective filter targets (${restricted})`, async () => {
		const h = await fixture({
			restricted,
			feature: 'previousTherapy_surgery',
			label: 'true',
			genderWise: true
		});
		h.click('previousTherapy_surgery');
		h.click('gender');
		assert.deepEqual(
			h.lens.query()[0].map(({ key, system }) => [key, system]),
			[
				['previousTherapy_surgery', 'diagnosis'],
				['gender', 'patient']
			]
		);
		assert.equal(h.reloads(), 2);
	});
}

test('entity axis stays separate when it is also the selected feature', async () => {
	const h = await fixture({
		axis: 'ICD_ICD10_3',
		category: 'C34',
		feature: 'ICD_ICD10_3',
		label: 'C32'
	});
	assert.equal(h.row.category, 'C34');
	assert.equal(h.row.ICD_ICD10_3, 'C32');
	h.click('category');
	h.click('ICD_ICD10_3');
	assert.deepEqual(
		h.lens.query()[0][0].values.map(({ value }) => value),
		['C34', 'C32']
	);
});

for (const [axis, category, start, end] of [
	['years', '2026', '2026-01-01', '2026-12-31'],
	['quarters', '2026-Q2', '2026-04-01', '2026-06-30'],
	['months', '2026-02', '2026-02-01', '2026-02-28'],
	['weeks', '2026-W01', '2026-01-04', '2026-01-10']
]) {
	test(`${axis} table cell selects the whole chart bucket`, async () => {
		const h = await fixture({ axis, category });
		h.click('category');
		const row = h.lens.query()[0][0];
		assert.equal(row.key, 'diagnosisDate');
		assert.equal(row.type, 'BETWEEN');
		assert.deepEqual(row.values[0].value, { min: Date.parse(start), max: Date.parse(end) });
		assert.equal(h.reloads(), 1);
	});
}
