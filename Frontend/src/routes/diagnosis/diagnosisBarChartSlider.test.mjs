import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('./DiagnosisBarChart.svelte', import.meta.url), 'utf8')
	.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
const ast = ts.createSourceFile('DiagnosisBarChart.ts', source, ts.ScriptTarget.Latest, true);
const names = [
	'createBarChart', 'refreshDiagnosisChart', 'setSlider', 'destroySlider',
	'mergeColorsToLabels', 'mergeCountsToLabels', 'redrawDiagnosisBarChartTable',
	'destroyDiagnosisBarChartTable'
];
const code = ts.transpileModule(ast.statements.filter(node =>
	ts.isFunctionDeclaration(node) && names.includes(node.name?.text)
).map(node => node.getText(ast)).join('\n'), {
	compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
}).outputText;

function fixture() {
	let categories = Array.from({ length: 67 }, (_, index) => String(1960 + index));
	let query = { operand: 'OR', children: [] };
	const charts = [];
	const sliderElement = {};
	const ctx = vm.createContext({
		chartLoadToken: 0, selectedGender: false,
		selectedFeature: { value: 'ICD_ICD10Group', label: 'ICD' },
		selectedAbscissa: { value: 'years', label: 'Year' },
		selectedAbscissaChanged: false, showTop5: false, filterActive: true,
		filter: '', sliderFilter: null, mounted: false, sliderChanged: false,
		leftSlider: 0, rightSlider: 0, tableRenderKey: 0, diagnosisBarChartTable: null,
		slider: null, tableShownRows: 8, sortingIndex: 4, sortingIndexWithoutLongText: 3,
		colorPalette: ['green'], $t: key => key, tick: async () => {},
		getDiagnosisBarChart: async () => ({
			category: [...categories],
			groups: [{ label: 'C30-C39', gender: null, count: categories.map(() => 1), description: '' }]
		}),
		dataPasser: { getAstAPI: () => query }, addUserFilter: async value => value,
		createTable: () => ({ destroy() {} }), createDiagnosisBarChartTableClickHandlers: () => ({}),
		barChart: { getContext: () => ({}) }, chartInstance: null,
		document: { body: {}, getElementById: () => sliderElement },
		getComputedStyle: () => ({ getPropertyValue: () => 'black' }),
		Chart: class { constructor(_canvas, config) { charts.push(config); } destroy() {} },
		noUiSlider: { create(element, options) {
			assert.ok(options.range.max > 0);
			element.noUiSlider = {
				on(_event, handler) { element.change = handler; },
				destroy() { delete element.noUiSlider; }
			};
		} }
	});
	vm.runInContext(code, ctx);
	return {
		ctx,
		labels: () => Array.from(charts.at(-1).data.labels),
		async refresh(nextCategories, filtered = false) {
			categories = nextCategories;
			query = filtered
				? { operand: 'OR', children: [{ key: 'tumorID', system: 'diagnosis', type: 'EQUALS', value: 't1' }] }
				: { operand: 'OR', children: [] };
			await ctx.refreshDiagnosisChart();
		},
		async move(left, right) {
			sliderElement.change([String(left), String(right)], 0);
			sliderElement.change([String(left), String(right)], 1);
			await ctx.createBarChart();
		}
	};
}

const years = Array.from({ length: 67 }, (_, index) => String(1960 + index));

test('filter reset restores recent years after a single-year cohort collapsed the slider', async () => {
	const h = fixture();
	await h.refresh(years);
	assert.deepEqual(h.labels(), years.slice(-16));
	await h.refresh(['2024'], true);
	assert.deepEqual(h.labels(), ['2024']);
	await h.refresh(years);
	assert.deepEqual(h.labels(), years.slice(-16));
	assert.equal(h.ctx.minSliderLabel, '2011');
	assert.equal(h.ctx.maxSliderLabel, '2026');
});

test('moving the slider and refreshing the same cohort preserve the selected range', async () => {
	const h = fixture();
	await h.refresh(years);
	await h.move(10, 20);
	assert.deepEqual(h.labels(), years.slice(10, 21));
	await h.refresh(years);
	assert.deepEqual(h.labels(), years.slice(10, 21));
});

test('filter reset recovers from empty results and disabling filters expands the time range', async () => {
	const h = fixture();
	await h.refresh(years);
	await h.refresh([], true);
	await h.refresh(years);
	assert.deepEqual(h.labels(), years.slice(-16));
	await h.refresh(['2024'], true);
	h.ctx.filterActive = false;
	await h.refresh(years, true);
	assert.deepEqual(h.labels(), years.slice(-16));
});

test('a late filtered response cannot collapse the slider after a newer reset', async () => {
	const h = fixture();
	await h.refresh(years);
	let resolveOld;
	let markStarted;
	const started = new Promise(resolve => { markStarted = resolve; });
	h.ctx.getDiagnosisBarChart = () => new Promise(resolve => {
		resolveOld = resolve;
		markStarted();
	});
	const oldRefresh = h.refresh(['2024'], true);
	await started;
	h.ctx.getDiagnosisBarChart = async () => ({
		category: [...years],
		groups: [{ label: 'C30-C39', gender: null, count: years.map(() => 1), description: '' }]
	});
	await h.refresh(years);
	resolveOld({ category: ['2024'], groups: [{ label: 'C30-C39', gender: null, count: [1] }] });
	await oldRefresh;
	assert.deepEqual(h.labels(), years.slice(-16));
	assert.equal(h.ctx.sliderFilter, h.ctx.filter);
});
