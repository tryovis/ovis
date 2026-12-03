import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {
	addChartQueryItem, createLensHarness, chartHandler
} from './routes/patient-cohort/patientCohortFilterHarness.mjs';
import { getDiagnosisBarChartClickFilterTarget } from './routes/diagnosis/diagnosisBarChartFilterTarget.js';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const transpile = (source) => ts.transpileModule(source, {
	compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
}).outputText;
const { filterPieLegend } = await import(`data:text/javascript;base64,${Buffer.from(
	transpile(read('./lib/chartLegendFilter.ts'))
).toString('base64')}`);

// Execute the actual component handlers, including the production query insertion helper.
function handlers(path, bindings = []) {
	const source = read(path).match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
	const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
	const declarations = new Map();
	let legend;
	let plot;
	function visit(node) {
		if (ts.isFunctionDeclaration(node) && bindings.includes(node.name?.text))
			declarations.set(node.name.text, node.getText(ast));
		if (ts.isVariableDeclaration(node) && bindings.includes(node.name.getText(ast)))
			declarations.set(node.name.getText(ast), `const ${node.getText(ast)};`);
		if (ts.isPropertyAssignment(node) && node.name.getText(ast) === 'onClick') {
			if (node.parent.parent.name?.getText(ast) === 'legend') legend = node.initializer.getText(ast);
			else plot = node.initializer.getText(ast);
		}
		ts.forEachChild(node, visit);
	}
	visit(ast);
	assert.ok(legend, `missing legend filter: ${path}`);
	for (const binding of bindings) assert.ok(declarations.has(binding), binding);
	return new vm.Script(transpile([
		...declarations.values(), `globalThis.legendClick = ${legend};`,
		plot ? `globalThis.plotClick = ${plot};` : ''
	].join('\n')));
}

function fixture(extra = {}, restricted = true) {
	const h = createLensHarness({ restricted, assignedFilter: null });
	const ctx = vm.createContext({
		addChartQueryItem, dataPasser: h.dataPasser, get: (store) => store,
		userStore: { currentFilter: null }, reloadOnly: h.reloadOnly,
		copyFilterValue() {}, filterPieLegend, getDiagnosisBarChartClickFilterTarget,
		...extra
	});
	return { h, ctx };
}
const values = (h, key) => h.query()[0].find((row) => row.key === key)?.values.map(({ value }) => value);
function clickPie(handler, index) {
	const chart = { options: { onClick: handler }, getDatasetMeta: () => ({ data: [{}, {}, {}, {}, {}, {}] }) };
	filterPieLegend(null, { index, text: 'Translated legend' }, { chart });
}

for (const restricted of [false, true]) {
	for (const [file, key, value] of [
		['PatientCohortGenderChart.svelte', 'gender', 'w'],
		['PatientCohortDeathChart.svelte', 'vitalState', 'Verstorben: Ja'],
		['PatientCohortDeathChart.svelte', 'vitalState', null]
	]) {
		test(`pie legend writes raw ${key}=${value} without hiding (${restricted})`, () => {
			const h = createLensHarness({ restricted, assignedFilter: null });
			const plot = chartHandler(`./${file}`, h, [value]);
			const source = read(`./routes/patient-cohort/${file}`);
			assert.match(source, /onClick: filterPieLegend/);
			clickPie(plot, 0);
			clickPie(plot, 0);
			assert.deepEqual(values(h, key), [value ?? '-']);
			assert.equal(h.reloads.length, 2);
			assert.deepEqual(h.reloads.at(-1), h.query());
		});
	}
}

test('pie legend ignores invalid indexes without reloading or changing visibility', () => {
	let clicks = 0;
	for (const index of [undefined, -1, 0.5, 99]) clickPie(() => clicks++, index);
	assert.equal(clicks, 0);
});

const category = handlers('./components/GenericCategoryChart.svelte', ['addItem']);
test('generic category legend shares null, Top 5 Other and fixed-scope filtering with segments', () => {
	for (const [index, labels, expected] of [
		[0, ['-'], [['status', 'EQUALS', null]]],
		[0, ['positive'], [['status', 'EQUALS', 'positive']]],
		[5, ['A', 'B', 'C', 'D', 'E', 'Other'], ['A', 'B', 'C', 'D', 'E'].map((v) => ['!status', 'NEQUALS', v])]
	]) {
		const inserted = [];
		let scoped = 0;
		const { h, ctx } = fixture({
			initialDropdownValue: 'status', collection: 'molecularMarker', fixedFilter: 'scope',
			applyFixedFilterSelection: (_passer, scope) => { assert.equal(scope, 'scope'); scoped++; return true; },
			addChartQueryItem: (_passer, item) => inserted.push([item.key, item.type, item.values[0].value]),
			inputArray: { label: labels }, fullInput: { label: labels }, showTop5StoreValue: true,
			chartConfig: { data: { labels } }
		});
		category.runInContext(ctx);
		clickPie(ctx.plotClick, index);
		assert.deepEqual(inserted, expected);
		assert.equal(scoped, expected.length);
		assert.equal(h.reloads.length, 1);
	}
});

const diagnosis = handlers('./routes/diagnosis/DiagnosisBarChart.svelte', ['addItem']);
test('consolidated diagnosis legend filters only its feature, with correct vital-status system', () => {
	for (const [feature, key, value, system] of [
		['ICD_ICD10_3', 'ICD_ICD10_3', 'C34', 'diagnosis'],
		['VitalState', 'vitalState', 'am Leben', 'patient']
	]) {
		const { h, ctx } = fixture({
			requestedSelectedFeature: { value: feature },
			inputArray: { groups: [{ label: value, gender: 'm' }, { label: value, gender: 'w' }] }
		});
		diagnosis.runInContext(ctx);
		ctx.legendClick(null, { text: value });
		assert.deepEqual(values(h, key), [value]);
		assert.equal(h.query()[0].length, 1);
		assert.equal(h.query()[0][0].system, system);
		assert.equal(h.reloads.length, 1);
	}
});

test('diagnosis Other legend excludes top labels once across gender stacks', () => {
	const { h, ctx } = fixture({ requestedSelectedFeature: { value: 'ICD_ICD10_3' },
		inputArray: { groups: ['C34', 'C34', 'C32', 'Sonstige'].map((label) => ({ label })) } });
	diagnosis.runInContext(ctx);
	ctx.legendClick(null, { text: 'Sonstige' });
	assert.deepEqual(values(h, '!ICD_ICD10_3'), ['C34', 'C32']);
	assert.equal(h.query()[0][0].type, 'NEQUALS');
	assert.equal(h.reloads.length, 1);
});

const stacked = handlers('./components/GenericStackedBarChart.svelte', ['addItem']);
test('stacked legends select status/complication grade without choosing a bar category', () => {
	for (const collection of ['therapy', 'molecularMarker', 'supplementary']) {
		const { h, ctx } = fixture({ collection, datasets: [{ label: '2' }, { label: 'Other' }],
			OTHER_LABEL: 'Other', otherFilterValues: new Set(['10', '11']) });
		stacked.runInContext(ctx);
		ctx.legendClick(null, { datasetIndex: 0 });
		ctx.legendClick(null, { datasetIndex: 1 });
		const key = collection === 'therapy' ? 'complication_grade' : 'status';
		assert.deepEqual(values(h, key), ['2', '10', '11']);
		assert.equal(h.query()[0].length, 1);
		assert.equal(h.query()[0][0].system, collection);
		assert.equal(h.reloads.length, 2);
	}
});

const time = handlers('./components/GenericTimeChart.svelte', ['buildDatasets']);
test('time and median legends select the original category and ignore pending data', () => {
	const { h, ctx } = fixture({ collection: 'progress', initialDropdownValue: 'overallAssessment',
		updating: false, input_vector: [{ label: 'Median response', date: 1, count: 2 }],
		colorPalette: ['#ffffff'], hoverColorPalette: ['#ffffff'],
		selectedDimensionType: 'indicatorActivated', $t: (key) => key, initialDatediff: true,
		findMedianBalancePoint: () => 1, hexToRgba: () => '#ffffff'
	});
	time.runInContext(ctx);
	const datasets = vm.runInContext('buildDatasets()', ctx);
	assert.equal(datasets.length, 2);
	const legend = { chart: { data: { datasets } } };
	ctx.legendClick(null, { datasetIndex: 0 }, legend);
	ctx.legendClick(null, { datasetIndex: 1 }, legend);
	assert.deepEqual(values(h, 'overallAssessment'), ['Median response']);
	assert.equal(h.reloads.length, 2);
	ctx.updating = true;
	ctx.legendClick(null, { datasetIndex: 0 }, legend);
	assert.equal(h.reloads.length, 2);
});
