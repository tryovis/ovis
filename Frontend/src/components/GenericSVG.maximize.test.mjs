import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const component = fs.readFileSync(new URL('./GenericSVG.svelte', import.meta.url), 'utf8');
const script = component.match(/<script lang="ts">([\s\S]*?)<\/script>/)[1];
const parsed = ts.createSourceFile('GenericSVG.ts', script, ts.ScriptTarget.Latest, true);
const functions = parsed.statements.filter(
	(node) => ts.isFunctionDeclaration(node) && ['handleMaximized', 'maximize'].includes(node.name?.text)
);
const executable = ts.transpileModule(functions.map((node) => node.getText(parsed)).join('\n'), {
	compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
}).outputText;

test('body maps preserve the requested maximize state and restore dimensions and table rows', () => {
	const events = [];
	const rows = [];
	const context = vm.createContext({
		maxStoreValue: false,
		SVGWidth: 600, SVGHeight: 700,
		maxSVGWidth: 1600, maxSVGHeight: 760,
		currentSVGWidth: 600, currentSVGHeight: 700,
		tableShownRowsMin: 10, tableShownRowsMax: 20,
		mapTable: {},
		dispatch: (name, detail) => events.push([name, { ...detail }]),
		changeRowCount: (_, count) => rows.push(count),
		setTimeout: (callback) => callback()
	});
	vm.runInContext(executable, context);
	for (const maximized of [true, true, false, false, true, false]) {
		context.handleMaximized({ detail: { headlineMaximize: maximized } });
		assert.equal(context.maxStoreValue, maximized);
		assert.deepEqual(events.at(-1), ['maximized', {
			maxStoreValue: maximized, headlineMaximize: maximized
		}]);
		assert.equal(context.currentSVGWidth, maximized ? 1600 : 600);
		assert.equal(context.currentSVGHeight, maximized ? 760 : 700);
		assert.equal(rows.at(-1), maximized ? 20 : 10);
	}
	context.mapTable = null;
	context.handleMaximized({ detail: { headlineMaximize: true } });
	assert.equal(context.maxStoreValue, true);
	assert.equal(rows.length, 6, 'maximizing before the table loads must not access it');
});
