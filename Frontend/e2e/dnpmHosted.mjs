// End-to-end check of compose.dnpm-demo.yaml: no mocked browser/API responses.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.OVIS_PLAYWRIGHT_MODULE || 'playwright');
const { parse, valueFromASTUntyped } = require('../../Backend/Apollo/node_modules/graphql');
const base = process.env.OVIS_TEST_URL || 'http://localhost:5197';
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname));
const out = path.resolve(process.env.OVIS_TEST_OUTPUT || 'dnpm-hosted-results');
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
	headless: true,
	executablePath: process.env.OVIS_CHROMIUM
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
const layoutChecks = [];
const diagramChecks = [];
const histologyChecks = [];
const therapyHistoryChecks = [];
page.on('pageerror', (error) => errors.push(error.message));
async function acceptNotice() {
	const accept = page.getByRole('button', { name: /^(Akzeptieren|Accept)$/ });
	await accept.waitFor({ timeout: 2000 }).catch(() => {});
	if (await accept.isVisible()) await accept.click();
}
async function tableState(selector = '.table-chart') {
	return page.locator(selector).evaluate((panel) => {
		const rect = panel.getBoundingClientRect();
		const style = getComputedStyle(panel);
		const table = panel.querySelector('table');
		const controls = [...panel.querySelectorAll('.dataTables_info, .dataTables_paginate')];
		return {
			rows: table.querySelectorAll('tbody tr:not(:has(td.dataTables_empty))').length,
			info: panel.querySelector('.dataTables_info')?.textContent,
			panel: [rect.x, rect.y, rect.width, rect.height],
			style: [style.padding, style.margin, style.backgroundColor, style.borderRadius],
			controlsBottom: Math.max(...controls.map((el) => el.getBoundingClientRect().bottom)),
			contentBottom: panel.closest('.content-view').getBoundingClientRect().bottom
		};
	});
}
async function stableState(selector = '.table-chart') {
	await page.waitForTimeout(900);
	const first = await tableState(selector);
	await page.waitForTimeout(650);
	const second = await tableState(selector);
	assert.deepEqual(second, first, 'Table rows and controls stay stable while idle');
	assert.ok(second.controlsBottom <= second.contentBottom, 'Pagination fits in the viewport');
	return second;
}
async function toggleTable(selector = '.table-chart') {
	await page
		.locator(selector + ' button')
		.filter({ has: page.locator('img[alt="Toggle"]') })
		.last()
		.click();
}
async function checkDiagrams(meetings) {
	const category = page.locator('.pie-chart select').first();
	const values = await category
		.locator('option')
		.evaluateAll((options) => options.map((option) => option.value));
	assert.ok(values.includes('dnpmMvConsentStatus'));
	assert.ok(
		!values.some((value) =>
			[
				'type',
				'praepost',
				'presentationMode',
				'tbInternal',
				'recommendation',
				'originalRecommendation'
			].includes(value)
		)
	);
	assert.equal(await page.locator('.bar-chart').count(), 0, 'The extended page has no time chart');
	assert.equal(await category.inputValue(), 'dnpmMvConsentStatus');
	for (const field of values) {
		const responsePromise = page.waitForResponse((response) => {
			if (!response.url().endsWith('/graphql')) return false;
			const query = response.request().postDataJSON()?.query ?? '';
			return query.includes('getCategoryChart(') && query.includes(`selectedType: ${field}`);
		});
		await category.selectOption(field);
		const response = await responsePromise,
			result = await response.json();
		assert.ok(!result.errors, JSON.stringify(result.errors));
		const body = response.request().postDataJSON();
		const queryField = parse(body.query).definitions[0].selectionSet.selections[0];
		const filter = JSON.parse(
			valueFromASTUntyped(
				queryField.arguments.find((arg) => arg.name.value === 'filter').value,
				body.variables
			)
		);
		assert.ok(
			filter.operand === 'AND' &&
				filter.children.some(
					(node) => node.system === 'tumorBoard' && node.key === 'type' && node.value === 'MTB'
				)
		);
		const count = result.data.getCategoryChart.count.reduce((sum, count) => sum + count, 0);
		assert.equal(count, meetings.length);
		diagramChecks.push({ name: 'getCategoryChart', field, count });
	}
	await category.selectOption('dnpmMvConsentStatus');
	await toggleTable('.pie-chart');
	assert.ok(!(await page.locator('.table-chart').isVisible()));
	assert.ok(!(await page.locator('.therapy-history-table').isVisible()));
	await toggleTable('.pie-chart');
	assert.ok(await page.locator('.table-chart').isVisible());
	assert.ok(await page.locator('.therapy-history-table').isVisible());
}
async function checkTherapyHistory(sourceRows) {
	await page.getByRole('button', { name: 'Therapieanamnese', exact: true }).click();
	const selector = '.therapy-history-table';
	const table = page.locator('#generic_dnpmTherapyHistoryTable');
	await table.locator('tbody td').first().waitFor();
	assert.deepEqual(await table.locator('thead tr').first().locator('th').allInnerTexts(), [
		'PID',
		'TID',
		'Linie',
		'Beginn',
		'Ende',
		'Wirkstoffe'
	]);
	const normal = await stableState(selector);
	await toggleTable(selector);
	const maximized = await stableState(selector);
	assert.ok(maximized.rows > normal.rows);
	assert.ok(!(await page.locator('.pie-chart').isVisible()));
	assert.ok(!(await page.locator('.table-chart').isVisible()));
	const displayed = [];
	const next = page.locator('#generic_dnpmTherapyHistoryTable_next');
	while (true) {
		displayed.push(
			...(await table
				.locator('tbody tr')
				.evaluateAll((rows) =>
					rows.map((row) =>
						[...row.cells].map((cell) =>
							(cell.querySelector('.tooltiptext') ?? cell).textContent.trim()
						)
					)
				))
		);
		if (await next.evaluate((el) => el.classList.contains('disabled'))) break;
		await next.click();
		await stableState(selector);
	}
	const lines = sourceRows.filter((row) => row.eventType === 'therapyLine');
	for (const [scope, expectedCount] of [
		[{ system: 'diagnosis', key: 'tumorID', type: 'EQUALS', value: 3463 }, 3],
		[{ system: 'patient', key: 'patID', type: 'EQUALS', value: '12345902' }, 6],
		[{ system: 'patient', key: 'patID', type: 'EQUALS', value: 'missing-patient' }, 0]
	]) {
		const scoped = await page.request.post(base + '/graphql', {
			headers: { 'x-ovis-graphql-request': '1' },
			data: {
				query:
					'query($filter:String){getDnpm(limit:200,filter:$filter){sourceID eventType} getTableCount(collection:dnpm,filter:$filter)}',
				variables: {
					filter: JSON.stringify({
						operand: 'AND',
						children: [
							{ system: 'dnpm', key: 'eventType', type: 'EQUALS', value: 'therapyLine' },
							scope
						]
					})
				}
			}
		});
		const result = await scoped.json();
		assert.ok(!result.errors, JSON.stringify(result.errors));
		assert.equal(result.data.getDnpm.length, expectedCount, JSON.stringify(scope));
		assert.equal(result.data.getTableCount, expectedCount);
		assert.ok(result.data.getDnpm.every((row) => row.eventType === 'therapyLine'));
	}
	for (const [field, value, expectedCount] of [
		['lineNumber', '2', 10],
		['startDate', '01.03.2024', 1],
		['endDate', '20.06.2024', 1],
		['endDate', '-', 10],
		[
			'substances',
			'Pembrolizumab',
			lines.filter((row) => row.substances === 'Pembrolizumab').length
		]
	]) {
		const response = await page.request.post(base + '/graphql', {
			headers: { 'x-ovis-graphql-request': '1' },
			data: {
				query:
					'query($filter:String,$columnFilters:[TableColumnFilter!]){getDnpm(limit:200,filter:$filter,columnFilters:$columnFilters){sourceID} getTableCount(collection:dnpm,filter:$filter,columnFilters:$columnFilters)}',
				variables: {
					filter: JSON.stringify({
						system: 'dnpm',
						key: 'eventType',
						type: 'EQUALS',
						value: 'therapyLine'
					}),
					columnFilters: [{ field, value }]
				}
			}
		});
		const result = await response.json();
		assert.ok(!result.errors, JSON.stringify(result.errors));
		assert.equal(result.data.getDnpm.length, expectedCount, `${field}/${value}`);
		assert.equal(result.data.getTableCount, expectedCount, `${field}/${value} count`);
	}
	assert.equal(displayed.length, 30);
	const date = (value) =>
		value == null
			? '-'
			: new Date(value).toLocaleDateString('de-DE', {
					day: '2-digit',
					month: '2-digit',
					year: 'numeric',
					timeZone: 'UTC'
			  });
	const expected = lines.map((row) => [
		row.patID ?? '-',
		row.tumorID ?? '-',
		row.lineNumber == null ? '-' : String(row.lineNumber),
		date(row.startDate),
		date(row.endDate),
		row.substances ?? '-'
	]);
	const sorted = (rows) => rows.map((row) => JSON.stringify(row)).sort();
	assert.deepEqual(
		sorted(displayed),
		sorted(expected),
		'Every source line appears once, with its own dates and substances'
	);
	const tumorFilter = table.locator('thead input').nth(1);
	await tumorFilter.fill('3463');
	await tumorFilter.dispatchEvent('change');
	await page.waitForTimeout(900);
	assert.equal(
		(await stableState(selector)).rows,
		3,
		'Column filtering retains all three documented lines for this tumour'
	);
	assert.match(
		await page.locator('#generic_dnpmTherapyHistoryTable_info').innerText(),
		/filtered from 30/
	);
	await table.locator('thead tr').first().locator('th').nth(2).click();
	await stableState(selector);
	assert.deepEqual(
		await table.locator('tbody tr').evaluateAll(rows => rows.map(row => (row.cells[2].querySelector('.tooltiptext') ?? row.cells[2]).textContent.trim())),
		['1', '2', '3']
	);
	await toggleTable(selector);
	await stableState(selector);
	await page.locator(selector).screenshot({ path: path.join(out, 'therapy-history-lines.png') });
	await toggleTable(selector);
	await stableState(selector);
	await tumorFilter.fill('');
	await tumorFilter.dispatchEvent('change');
	await page.waitForTimeout(900);
	await stableState(selector);
	await page.screenshot({ path: path.join(out, 'therapy-history-max.png'), fullPage: true });
	await toggleTable(selector);
	assert.deepEqual(
		await stableState(selector),
		normal,
		'Restoring the therapy table restores its original row count'
	);
	therapyHistoryChecks.push({
		sourceLines: lines.length,
		normalRows: normal.rows,
		maximizedRows: maximized.rows,
		filteredRows: 3
	});
}
async function checkLayout(route, viewport) {
	await page.setViewportSize(viewport);
	await page.goto(base + route);
	await acceptNotice();
	await page.locator('.table-chart tbody tr td:not([colspan])').first().waitFor({ timeout: 45000 });
	const normal = await stableState();
	if (route === '/dnpm') {
		const width = await page.locator('.table-chart .data-table').evaluate((el) => ({
			available: el.clientWidth,
			used: Math.max(el.scrollWidth, el.querySelector('table').scrollWidth)
		}));
		assert.ok(
			width.used <= width.available + 1,
			`All MTB columns fit at ${viewport.width}px: ${JSON.stringify(width)}`
		);
	}
	const upperPanel = route === '/dnpm' ? '.therapy-history-table' : '.bar-chart';
	assert.ok(await page.locator(upperPanel).isVisible());
	if (route === '/dnpm') {
		assert.equal(await page.locator('.bar-chart').count(), 0);
		await stableState(upperPanel);
		const boxes = await page.locator('.therapy-history-table, .pie-chart').evaluateAll((els) =>
			els.map((el) => {
				const r = el.getBoundingClientRect();
				return { x: r.x, y: r.y, width: r.width, height: r.height };
			})
		);
		assert.equal(boxes[0].y, boxes[1].y);
		assert.ok(boxes[0].x < boxes[1].x && boxes[0].width > boxes[1].width);
	}
	assert.ok(await page.locator('.pie-chart').isVisible());
	await page.screenshot({
		path: path.join(out, `${route.slice(1)}-${viewport.width}.png`),
		fullPage: true
	});
	await toggleTable();
	const maximized = await stableState();
	assert.ok(maximized.rows > normal.rows, 'Maximizing increases the number of visible rows');
	assert.ok(!(await page.locator(upperPanel).isVisible()));
	assert.ok(!(await page.locator('.pie-chart').isVisible()));
	await toggleTable();
	const restored = await stableState();
	assert.deepEqual(restored, normal, 'Restoring gives the original row count and panel dimensions');
	await toggleTable();
	assert.deepEqual(await stableState(), maximized, 'Repeated maximize stays stable');
	await toggleTable();
	layoutChecks.push({ route, viewport, normalRows: normal.rows, maximizedRows: maximized.rows });
	return normal;
}
try {
	const api = await page.request.post(base + '/graphql', {
		headers: { 'x-ovis-graphql-request': '1' },
		data: {
			query:
				'{ getTumorBoard(limit:100) { tumorID type tumorBoardOccurrenceDate presentationMode tbInternal recommendation originalRecommendation rationaleTherapyRecommendation nctMaster molecularCounseling dnpmHumanGeneticRecommendation dnpmMvFirstConsentDate dnpmMvConsentStatus dnpmTargetFound } getDnpm(limit:200) { sourceID eventType patID tumorID lineNumber startDate endDate substances } }'
		}
	});
	assert.ok(api.ok());
	const result = await api.json();
	assert.ok(!result.errors, JSON.stringify(result.errors));
	assert.equal(result.data.getTumorBoard.length, 43);
	assert.equal(result.data.getDnpm.length, 125);
	const meetings = result.data.getTumorBoard
		.filter((row) => row.tumorID === '3463' && row.type === 'MTB')
		.sort((a, b) => a.tumorBoardOccurrenceDate - b.tumorBoardOccurrenceDate);
	assert.equal(meetings.length, 2);
	assert.deepEqual(
		meetings.map((row) => row.dnpmMvConsentStatus),
		['zugestimmt', 'widerrufen']
	);
	assert.ok(meetings.every((row) => row.dnpmMvFirstConsentDate === Date.UTC(2024, 5, 15)));

	for (const viewport of [
		{ width: 1920, height: 1080 },
		{ width: 1280, height: 800 }
	]) {
		const original = await checkLayout('/tumorboard', viewport);
		const extended = await checkLayout('/dnpm', viewport);
		assert.deepEqual(
			extended.panel,
			original.panel,
			'Same grid and panel dimensions as Tumorboard'
		);
		assert.deepEqual(extended.style, original.style, 'Same panel styling as Tumorboard');
	}
	await page.setViewportSize({ width: 1920, height: 1080 });
	await page.goto(base + '/dnpm');
	const table = page.locator('#generic_dnpmOverviewTable');
	await table.locator('tbody tr').first().waitFor({ timeout: 45000 });
	assert.equal(await page.title(), 'Erweiterte MTB-Informationen · OVis');
	assert.equal(await page.locator('.wide-layout, .dnpm-page').count(), 0);
	await checkDiagrams(result.data.getTumorBoard.filter((row) => row.type === 'MTB'));
	await checkTherapyHistory(result.data.getDnpm);
	await toggleTable();
	await stableState();
	assert.match(await page.locator('#generic_dnpmOverviewTable_info').innerText(), /of 30 entries/);
	assert.ok(
		(
			await table.locator('thead input').evaluateAll((inputs) => inputs.map((input) => input.value))
		).every((value) => value === ''),
		'No editable column filter needed for MTB scope'
	);
	const rows = [];
	const next = page.locator('#generic_dnpmOverviewTable_next');
	while (true) {
		rows.push(
			...(await table
				.locator('tbody tr')
				.evaluateAll((rows) =>
					rows.map((row) =>
						[...row.cells].map((cell) =>
							(cell.querySelector('.tooltiptext') ?? cell).textContent.trim()
						)
					)
				))
		);
		if (await next.evaluate((el) => el.classList.contains('disabled'))) break;
		await next.click();
		await stableState();
	}
	assert.equal(rows.length, 30, 'All 30 MTB records are reachable through normal pagination');
	assert.equal(new Set(rows.map((row) => [row[0], row[1], row[4]].join('|'))).size, 30);
	assert.ok(
		rows.some((row) => row[1] === '3463' && row[11] === '15.06.2024' && row[12] === 'zugestimmt')
	);
	assert.ok(
		rows.some((row) => row[1] === '3463' && row[11] === '15.06.2024' && row[12] === 'widerrufen')
	);
	assert.equal(await table.locator('thead tr').first().locator('th').count(), 14);
	const redHeader = table.locator('thead tr').first().locator('th.dnpm-schema-missing');
	assert.deepEqual(await redHeader.allInnerTexts(), ['Rat.Empf.', 'NCT-M.']);
	for (const header of await redHeader.all()) {
		assert.match(await header.getAttribute('title'), /Münchner Schema nicht vorhanden/);
		assert.equal(await header.evaluate((el) => getComputedStyle(el).color), 'rgb(180, 35, 24)');
	}
	assert.ok(!(await table.locator('thead tr').first().innerText()).includes('Mol.Bef.-Dat.'));
	assert.ok(!(await table.locator('thead tr').first().innerText()).match(/Int\/Ext|Zuw\./));
	assert.deepEqual(
		(await table.locator('thead tr').first().locator('th').allInnerTexts()).slice(6, 8),
		['Empf.', 'Rat.Empf.']
	);
	assert.ok(
		result.data.getTumorBoard
			.filter((row) => row.type === 'MTB')
			.every((row) => [null, undefined, 'Ja', 'Nein'].includes(row.molecularCounseling))
	);
	assert.ok(rows.every((row) => row[6].length > 80));
	assert.ok(
		result.data.getTumorBoard.every((row) =>
			/^(HO|CH|ST|OP)(,(HO|CH|ST|OP))*$/.test(row.recommendation)
		)
	);
	assert.ok(
		result.data.getTumorBoard
			.filter((row) => row.type === 'MTB')
			.every((row) => [null, 'Ja', 'Nein'].includes(row.dnpmHumanGeneticRecommendation))
	);
	assert.ok(
		result.data.getTumorBoard
			.filter((row) => row.type === 'MTB')
			.every((row) =>
				[null, 'Target gefunden', 'Kein Target gefunden'].includes(row.dnpmTargetFound)
			)
	);
	assert.equal(await page.locator('.column-groups').count(), 0);
	assert.equal(await table.locator('td.dnpm-unmapped').count(), 0);
	assert.ok(
		(
			await table
				.locator('tbody td')
				.evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell).boxShadow))
		).every((shadow) => !shadow.includes('231, 160, 165'))
	);
	await page.screenshot({ path: path.join(out, 'dnpm-hosted-left.png'), fullPage: true });
	await page.locator('.table-chart .data-table').evaluate((el) => {
		el.scrollLeft = el.scrollWidth;
	});
	await page.screenshot({ path: path.join(out, 'dnpm-hosted-right.png'), fullPage: true });
	const histologyResponse = await page.request.post(base + '/graphql', {
		headers: { 'x-ovis-graphql-request': '1' },
		data: {
			query:
				'{ getDiagnosisHistologyTable(limit:30, sortField:"pathologyInstitute", sortDirection:"desc") { tumorID ICDO_source pathologyInstitute pathologyLocation } }'
		}
	});
	const histologyResult = await histologyResponse.json();
	assert.ok(!histologyResult.errors, JSON.stringify(histologyResult.errors));
	assert.ok(
		histologyResult.data.getDiagnosisHistologyTable.some(
			(row) => row.pathologyInstitute && row.pathologyLocation
		)
	);
	for (const viewport of [
		{ width: 1920, height: 1080 },
		{ width: 1280, height: 800 }
	]) {
		await page.setViewportSize(viewport);
		await page.goto(base + '/diagnosis');
		const histology = page.locator('#generic_diagnosisHistologyTable');
		await histology.locator('tbody tr td:not([colspan])').first().waitFor({ timeout: 45000 });
		await page.waitForTimeout(1600);
		const headings = await histology.locator('thead tr').first().locator('th').allInnerTexts();
		assert.deepEqual(headings.slice(7, 10), ['Mix', 'I/E', 'Patho.']);
		const measure = () =>
			page.locator('.histology-table .data-table').evaluate((el) => ({
				available: el.clientWidth,
				used: Math.max(el.scrollWidth, el.querySelector('table').scrollWidth),
				rows: el.querySelectorAll('tbody tr').length
			}));
		const normal = await measure();
		if (viewport.width >= 1920) {
			assert.ok(normal.used <= normal.available + 1, 'Histology fits the wider dashboard panel');
			const diagnostics = await page.locator('.diagnostic-table .data-table').evaluate((el) => ({
				available: el.clientWidth,
				used: Math.max(el.scrollWidth, el.querySelector('table').scrollWidth)
			}));
			assert.ok(
				diagnostics.used <= diagnostics.available + 1,
				'Diagnostics retains room for all columns'
			);
		}
		await page.screenshot({
			path: path.join(out, `histology-${viewport.width}.png`),
			fullPage: true
		});
		const toggle = page
			.locator('.histology-table button')
			.filter({ has: page.locator('img[alt="Toggle"]') });
		await toggle.click();
		await page.waitForTimeout(1600);
		const maximized = await measure();
		assert.ok(
			maximized.used <= maximized.available + 1,
			'Histology origin fits the maximized table'
		);
		assert.ok(maximized.rows > normal.rows);
		await page.screenshot({
			path: path.join(out, `histology-max-${viewport.width}.png`),
			fullPage: true
		});
		await toggle.click();
		await page.waitForTimeout(1600);
		assert.deepEqual(
			await measure(),
			normal,
			'Histology table restores its original size and row count'
		);
		histologyChecks.push({ viewport, normal, maximized });
	}
	assert.deepEqual(errors, []);
	console.log(
		JSON.stringify({
			url: base + '/dnpm',
			tumorboards: 43,
			molecularBoards: rows.length,
			dnpmSourceRecords: 125,
			layoutChecks,
			diagramChecks,
			histologyChecks,
			therapyHistoryChecks,
			browserErrors: errors
		})
	);
} catch (error) {
	await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
	console.error(
		JSON.stringify({
			browserErrors: errors,
			visibleText: (await page.locator('body').innerText()).slice(0, 1800)
		})
	);
	throw error;
} finally {
	await browser.close();
}
