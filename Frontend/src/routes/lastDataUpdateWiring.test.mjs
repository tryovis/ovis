import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

// The footer timestamp logic is covered by $lib/lastDataUpdate.test.mjs. What only
// the layout can get wrong is calling it on the right events, so this checks that
// each call site still sits in its own branch of the layout script.
const layout = fs.readFileSync(new URL('./+layout.svelte', import.meta.url), 'utf8');
const script = layout.match(/<script lang="ts">([\s\S]*?)<\/script>/)[1];
const source = ts.createSourceFile('layout.ts', script, ts.ScriptTarget.Latest, true);

function find(node, predicate) {
	let found;
	const visit = (child) => {
		if (found) return;
		if (predicate(child)) {
			found = child;
			return;
		}
		ts.forEachChild(child, visit);
	};
	visit(node);
	return found;
}

function callsIn(node, name) {
	const found = [];
	const visit = (child) => {
		if (ts.isCallExpression(child) && child.expression.getText(source) === name) found.push(child);
		ts.forEachChild(child, visit);
	};
	visit(node);
	return found;
}

function callbackOf(statement) {
	assert.ok(statement, 'call found');
	const [callback] = statement.arguments;
	assert.ok(callback, 'call passes a callback');
	return callback;
}

function assignedCallback(name) {
	const assignment = find(
		source,
		(node) =>
			ts.isBinaryExpression(node) &&
			ts.isIdentifier(node.left) &&
			node.left.text === name &&
			ts.isCallExpression(node.right)
	);
	return callbackOf(assignment?.right);
}

function subscribedCallback(name) {
	return callbackOf(
		find(source, (node) => ts.isCallExpression(node) && node.expression.getText(source) === name)
	);
}

function functionDeclaration(name) {
	return find(source, (node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
}

function branchContaining(node, name, condition) {
	return find(
		node,
		(candidate) =>
			ts.isIfStatement(candidate) &&
			candidate.expression.getText(source).includes(condition) &&
			callsIn(candidate.thenStatement, name).length === 1
	);
}

test('the footer renders the store value', () => {
	assert.match(layout, /\{\$lastUpdate \?\? '—'\}/);
});

test('starting a session refreshes the timestamp', () => {
	assert.equal(callsIn(functionDeclaration('runInitLogic'), 'lastUpdate.refresh').length, 1);
});

test('polling refreshes the timestamp only while signed in', () => {
	const poll = assignedCallback('cataloguePollingInterval');
	assert.ok(
		branchContaining(poll, 'lastUpdate.refresh', 'get(authStore)'),
		'the 30 second poll refreshes inside the signed-in branch'
	);
});

test('logging out clears the timestamp', () => {
	const onAuthChange = subscribedCallback('authStore.subscribe');
	assert.ok(
		branchContaining(onAuthChange, 'lastUpdate.clear', '!authValue'),
		'the auth subscription clears the timestamp when the session ends'
	);
});

test('destroying the layout clears the timestamp so a late response cannot land', () => {
	assert.equal(callsIn(subscribedCallback('onDestroy'), 'lastUpdate.clear').length, 1);
});
