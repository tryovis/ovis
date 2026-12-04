import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const component = fs.readFileSync(new URL('./GenericSVG.svelte', import.meta.url), 'utf8');
const script = component.match(/<script lang="ts">([\s\S]*?)<\/script>/)[1];
const parsed = ts.createSourceFile('GenericSVG.ts', script, ts.ScriptTarget.Latest, true);
const functions = parsed.statements.filter(
	(node) => ts.isFunctionDeclaration(node) && ['dynamicSVG', 'setCatalog', 'refreshSvgData'].includes(node.name?.text)
);
const executable = ts.transpileModule(functions.map((node) => node.getText(parsed)).join('\n'), {
	compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
}).outputText;
const reactiveLoad = parsed.statements.find(node =>
	ts.isLabeledStatement(node) && node.statement.getText(parsed).includes('loadedSvgPath')
);
const reactiveExecutable = ts.transpileModule(
	`globalThis.runReactiveLoad = () => { ${reactiveLoad.statement.getText(parsed)} };`,
	{ compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }
).outputText;

async function loadMap(type, values) {
	const context = vm.createContext({
		loadToken: 0,
		refreshRevision: 0,
		filterRefreshing: false,
		mounted: false,
		svgHost: {},
		loadedSvgPath: '',
		exportLoading: false,
		filterActive: true,
		dataPasser: { getAstAPI: () => ({ operand: 'OR', children: [] }) },
		addUserFilter: async value => value,
		loadedPaths: [],
		loadInlineSvg: async source => {
			context.loadToken++;
			context.loadedPaths.push(source);
		},
		SVGType: type,
		currentLevel: 1,
		currentSVG: `/svg/${type === 'patient' ? 'patientWorldMaps' : type === 'therapy' ? 'radiationMap' : 'diagnosisBodymap'}/level1.svg`,
		currentCatalog: '',
		oldSVG_level2: '',
		oldSVG_level3: '',
		filter: '{}',
		publicAssetPath: (path) => path,
		replaceUmlauts: (label) => label,
		getDiagnosisBarChart: async ({ group }) => ({
			groups: (values[group] ?? []).map((label) => ({ label }))
		}),
		getPatientCohortMapChart: async (group) => (values[group] ?? []).map((label) => ({ label })),
		getTherapyRadiationMap: async (group) => (values[group] ?? []).map((label) => ({ label }))
	});
	vm.runInContext(executable + '\n' + reactiveExecutable, context);
	await context.dynamicSVG();
	return context;
}

for (const [group, diagnosis] of [['C81-C96', 'C81'], ['D00-D09', 'D09']]) {
	test(`single ${diagnosis} selection reaches full ICD codes even without a detail SVG`, async () => {
		const map = await loadMap('diagnosis', { ICD_ICD10Group: [group], ICD_ICD10_3: [diagnosis] });
		assert.equal(map.currentSVG, `/svg/diagnosisBodymap/level3_${diagnosis}.svg`);
		assert.equal(map.currentLevel, 3);
		assert.equal(map.currentCatalog, 'ICD_ICD10');
	});
}

test('D00-D09 selection reaches its individual diagnoses even without a group SVG', async () => {
	const map = await loadMap('diagnosis', { ICD_ICD10Group: ['D00-D09'], ICD_ICD10_3: ['D01', 'D09'] });
	assert.equal(map.currentSVG, '/svg/diagnosisBodymap/level2_D00-D09.svg');
	assert.equal(map.currentLevel, 2);
	assert.equal(map.currentCatalog, 'ICD_ICD10_3');
});

test('existing detail maps keep their parent for back navigation', async () => {
	const map = await loadMap('diagnosis', { ICD_ICD10Group: ['C30-C39'], ICD_ICD10_3: ['C34'] });
	assert.equal(map.currentSVG, '/svg/diagnosisBodymap/level3_C34.svg');
	assert.equal(map.oldSVG_level2, '/svg/diagnosisBodymap/level2_C30-C39.svg');
	assert.equal(map.currentLevel, 3);
	assert.equal(map.currentCatalog, 'ICD_ICD10');
});

test('empty results retain the overview and its matching aggregation', async () => {
	for (const [type, catalog] of [['diagnosis', 'ICD_ICD10Group'], ['patient', 'countryCode'], ['therapy', 'radiation_supArea']]) {
		const map = await loadMap(type, {});
		assert.equal(map.currentLevel, 1);
		assert.equal(map.currentCatalog, catalog);
	}
});

test('geographic drill-down reaches postal codes for a county without a map', async () => {
	const map = await loadMap('patient', { countryCode: ['DE'], state: ['Sachsen'], county: ['Dresden'] });
	assert.equal(map.currentSVG, '/svg/patientWorldMaps/level4_Dresden.svg');
	assert.equal(map.currentLevel, 4);
	assert.equal(map.currentCatalog, 'postalCode');
	assert.equal(map.oldSVG_level2, '/svg/patientWorldMaps/level2_DE.svg');
	assert.equal(map.oldSVG_level3, '/svg/patientWorldMaps/level3_Sachsen.svg');
});

test('a country without a map still reaches its state table', async () => {
	const map = await loadMap('patient', { countryCode: ['IS'], state: ['State A', 'State B'] });
	assert.equal(map.currentSVG, '/svg/patientWorldMaps/level2_IS.svg');
	assert.equal(map.currentCatalog, 'state');
});

test('radiation selection reaches subareas independently of SVG availability', async () => {
	const map = await loadMap('therapy', { radiation_supArea: ['9'] });
	assert.equal(map.currentSVG, '/svg/radiationMap/level2_9.svg');
	assert.equal(map.currentLevel, 2);
	assert.equal(map.currentCatalog, 'radiation_subArea');
});

for (const [type, values, directory, catalog] of [
	['diagnosis', { ICD_ICD10Group: ['C64-C68'], ICD_ICD10_3: ['C67'] }, 'diagnosisBodymap', 'ICD_ICD10Group'],
	['patient', { countryCode: ['DE'], state: ['Bayern'], county: ['Muenchen'] }, 'patientWorldMaps', 'countryCode'],
	['therapy', { radiation_supArea: ['9'] }, 'radiationMap', 'radiation_supArea']
]) {
	test(`${type} filter removal resets the detail map and aggregation to the overview`, async () => {
		const results = structuredClone(values);
		const map = await loadMap(type, results);
		assert.ok(map.currentLevel > 1);
		map.mounted = true;
		map.loadedSvgPath = map.currentSVG;
		for (const key of Object.keys(results)) delete results[key];
		results[catalog] = type === 'diagnosis' ? ['C30-C39', 'C64-C68']
			: type === 'patient' ? ['DE', 'AT'] : ['8', '9'];
		await map.refreshSvgData();
		assert.equal(map.currentSVG, `/svg/${directory}/level1.svg`);
		assert.equal(map.currentLevel, 1);
		assert.equal(map.currentCatalog, catalog);
		assert.equal(map.oldSVG_level2, '');
		assert.equal(map.oldSVG_level3, '');
		assert.deepEqual(Array.from(map.loadedPaths), [map.currentSVG]);
		assert.equal(map.loadedSvgPath, map.currentSVG, 'reactive loader must not launch a duplicate request');
	});
}

test('removing the individual diagnosis filter keeps the remaining group map', async () => {
	const results = { ICD_ICD10Group: ['C64-C68'], ICD_ICD10_3: ['C67'] };
	const map = await loadMap('diagnosis', results);
	map.mounted = true;
	map.dataPasser.getAstAPI = () => ({ key: 'ICD_ICD10Group', system: 'diagnosis', type: 'EQUALS', value: 'C64-C68' });
	results.ICD_ICD10_3 = ['C64', 'C67'];
	await map.refreshSvgData();
	assert.equal(map.currentSVG, '/svg/diagnosisBodymap/level2_C64-C68.svg');
	assert.equal(map.currentCatalog, 'ICD_ICD10_3');
	assert.equal(map.oldSVG_level2, '');
});

test('unchanged filters preserve manual map navigation while refreshing counts', async () => {
	const map = await loadMap('diagnosis', { ICD_ICD10Group: ['C64-C68'], ICD_ICD10_3: ['C67'] });
	map.filter = JSON.stringify(map.dataPasser.getAstAPI());
	await map.refreshSvgData();
	assert.equal(map.currentSVG, '/svg/diagnosisBodymap/level3_C67.svg');
	assert.deepEqual(Array.from(map.loadedPaths), [map.currentSVG]);
});

test('a late detail response cannot restore the bladder map after a newer filter reset', async () => {
	const map = await loadMap('diagnosis', { ICD_ICD10Group: ['C64-C68'], ICD_ICD10_3: ['C67'] });
	map.mounted = true;
	map.dataPasser.getAstAPI = () => ({ key: 'ICD_ICD10_3', system: 'diagnosis', type: 'EQUALS', value: 'C67' });
	let finishOld;
	let markStarted;
	const started = new Promise(resolve => { markStarted = resolve; });
	map.getDiagnosisBarChart = async ({ group }) => {
		if (group === 'ICD_ICD10Group') return { groups: [{ label: 'C64-C68' }] };
		return new Promise(resolve => { finishOld = resolve; markStarted(); });
	};
	const oldRefresh = map.refreshSvgData();
	// Older code never resolves the navigation again; also let the regression fail
	// normally there instead of leaving a pending test waiting for this request.
	await Promise.race([started, oldRefresh]);
	assert.equal(typeof finishOld, 'function');
	map.dataPasser.getAstAPI = () => ({ operand: 'OR', children: [] });
	map.getDiagnosisBarChart = async () => ({ groups: [{ label: 'C30-C39' }, { label: 'C64-C68' }] });
	await map.refreshSvgData();
	finishOld({ groups: [{ label: 'C67' }] });
	await oldRefresh;
	assert.equal(map.currentSVG, '/svg/diagnosisBodymap/level1.svg');
	assert.equal(map.currentCatalog, 'ICD_ICD10Group');
	assert.deepEqual(Array.from(map.loadedPaths), [map.currentSVG]);
});

test('reactive navigation cannot interrupt a pending filter reset with the previous filter', async () => {
	const map = await loadMap('diagnosis', { ICD_ICD10Group: ['C64-C68'], ICD_ICD10_3: ['C67'] });
	map.mounted = true;
	let finishFilter;
	map.addUserFilter = () => new Promise(resolve => { finishFilter = resolve; });
	map.getDiagnosisBarChart = async () => ({ groups: [{ label: 'C30-C39' }, { label: 'C64-C68' }] });
	const reset = map.refreshSvgData();
	map.runReactiveLoad();
	assert.equal(map.loadedPaths.length, 0);
	finishFilter({ operand: 'OR', children: [] });
	await reset;
	map.runReactiveLoad();
	assert.equal(map.currentSVG, '/svg/diagnosisBodymap/level1.svg');
	assert.deepEqual(Array.from(map.loadedPaths), [map.currentSVG]);
	assert.equal(map.filterRefreshing, false);
});

test('failed navigation lookup can be retried for the same filter', async () => {
	const map = await loadMap('diagnosis', { ICD_ICD10Group: ['C64-C68'], ICD_ICD10_3: ['C67'] });
	map.mounted = true;
	map.getDiagnosisBarChart = async () => { throw new Error('Temporary request failure'); };
	await map.refreshSvgData();
	assert.equal(map.loadedPaths.length, 0);
	assert.equal(map.filterRefreshing, false);
	map.getDiagnosisBarChart = async () => ({ groups: [] });
	await map.refreshSvgData();
	assert.equal(map.currentSVG, '/svg/diagnosisBodymap/level1.svg');
});
