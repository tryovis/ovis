// Runs against a local built frontend with synthetic, intercepted API responses only.
// See the Onkostar SQL README for environment variables and execution instructions.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDnpmTumorboardEnricher } from '../../Backend/MongoDB/Preprocessing/dnpmTumorboard.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.OVIS_PLAYWRIGHT_MODULE || 'playwright');
const { parse, valueFromASTUntyped } = require(process.env.OVIS_GRAPHQL_MODULE || 'graphql');
const base = process.env.OVIS_TEST_URL || 'http://127.0.0.1:5197';
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname));
const out = path.resolve(process.env.OVIS_TEST_OUTPUT || 'dnpm-results');
fs.mkdirSync(out, { recursive: true });
const errors = [],
	requests = [],
	cases = [],
	blockedOrigins = [];
const assigned = {
	operand: 'AND',
	children: [{ system: 'patient', key: 'gender', type: 'EQUALS', value: 'w' }]
};
const stored = {
	currentUser: 'synthetic-dnpm-test',
	currentRole: 'user',
	currentLanguage: 'de',
	currentTheme: false,
	primaryColorRGB: { r: 0, g: 128, b: 80 },
	primaryColor: '#008050',
	colorPalette: ['#008050', '#229966', '#55bb99', '#9acdb7'],
	paletteName: 'CCCMunich',
	darkMode: false,
	chartShowTop5: false,
	chartHideNullValues: false,
	pseudonymization: false,
	currentFilter: JSON.stringify(assigned),
	keycloakTokens: {
		access_token: 'synthetic-local-token',
		refresh_token: 'synthetic-local-refresh',
		expires_in: 36000,
		timestamp: Date.now()
	}
};

const common = {
	patID: 'SYN-P1',
	tumorID: 'SYN-T1',
	gender: 'w',
	isTumor: true,
	type: 'MTB',
	presentationMode: 'Erstvorstellung',
	praepost: 'Prä',
	tbInternal: 'Intern',
	tumorBoardDaysSinceDiagnosis: 42
};
const enrichment = createDnpmTumorboardEnricher(
	[
		{
			patID: 'SYN-P1',
			tumorID: 'SYN-T1',
			sourceID: '20',
			tumorBoardID: '10',
			eventType: 'plan',
			dnpmOccurrenceDate: '2026-09-15',
			target: 'Target A',
			humanGeneticRecommendation: 'Ja',
			recommendationText: 'Synthetischer DNPM-Protokollauszug.'
		},
		{
			patID: 'SYN-P1',
			tumorID: 'SYN-T1',
			sourceID: '21',
			tumorBoardID: '10',
			eventType: 'plan',
			dnpmOccurrenceDate: '2026-09-16',
			target: 'Target B'
		},
		{
			patID: 'SYN-P1',
			tumorID: null,
			sourceID: '30',
			eventType: 'consentHistory',
			dnpmOccurrenceDate: '2026-08-01',
			sequencingConsent: 'zugestimmt'
		},
		{
			patID: 'SYN-P1',
			tumorID: null,
			sourceID: '31',
			eventType: 'consentHistory',
			dnpmOccurrenceDate: '2026-09-01',
			sequencingConsent: 'widerrufen'
		},
		{
			patID: 'SYN-P1',
			tumorID: null,
			sourceID: '32',
			eventType: 'consentHistory',
			dnpmOccurrenceDate: '2026-10-01',
			sequencingConsent: 'FUTURE'
		}
	],
	{ enabled: true }
);
const records = [
	{
		...common,
		_id: 'SYN-NON-MTB',
		type: 'pre-therapeutic',
		recommendation: 'EXCLUDED NON-MTB',
		tumorBoardOccurrenceDate: Date.UTC(2026, 8, 22)
	},
	enrichment({
		...common,
		_id: 'SYN-TB1',
		sourceIDs: '10',
		sourceForm: 'dk_tumorkonferenz',
		tumorBoardOccurrenceDate: Date.UTC(2026, 8, 15),
		recommendation: 'Synthetische MTB-Empfehlung.'
	}),
	enrichment({
		...common,
		_id: 'SYN-TB2',
		sourceIDs: '11',
		sourceForm: 'dk_tumorkonferenz',
		tumorBoardOccurrenceDate: Date.UTC(2026, 8, 20),
		recommendation: '<img src=x onerror=alert(1)>'
	}),
	enrichment({
		...common,
		_id: 'SYN-EXCLUDED',
		sourceIDs: '12',
		patID: 'EXCLUDED',
		gender: 'm',
		tumorBoardOccurrenceDate: Date.UTC(2026, 8, 21)
	})
];
let failDnpm = false,
	emptyDnpm = false;
function matches(row, node) {
	if (!node || (node.children && !node.children.length)) return true;
	if (node.children)
		return node.operand === 'OR'
			? node.children.some((n) => matches(row, n))
			: node.children.every((n) => matches(row, n));
	assert.equal(node.type, 'EQUALS');
	return String(row[node.key]) === String(node.value);
}
function matchingRows(args) {
	const rows = emptyDnpm
		? []
		: records.filter(
				(row) =>
					matches(row, args.filter ? JSON.parse(args.filter) : null) &&
					(args.columnFilters || []).every(({ field, value }) =>
						String(row[field] ?? '')
							.toLowerCase()
							.includes(String(value).toLowerCase())
					)
		  );
	if (args.sortField)
		rows.sort((a, b) => {
			const l = a[args.sortField] ?? '',
				r = b[args.sortField] ?? '';
			return (l < r ? -1 : l > r ? 1 : 0) * (args.sortDirection === 'desc' ? -1 : 1);
		});
	return rows;
}
function respond(name, args) {
	if (name === 'getPlatformConfiguration')
		return {
			colorTheme: 'CCCMunich',
			colorPalette: stored.colorPalette,
			systemLanguage: 'de',
			source: 'TEST',
			documents: []
		};
	if (name === 'getUser')
		return [
			{
				_id: stored.currentUser,
				role: 'user',
				status: 'active',
				language: 'de',
				firstLogin: Date.now(),
				darkMode: false,
				userFilter: [stored.currentFilter],
				filter: stored.currentFilter
			}
		];
	if (name === 'getLastMetaData') return { executedAt: Date.now() };
	if (name.startsWith('update') || name === 'recordUsageEvents') return { acknowledged: true };
	if (name === 'getQuicktoolsCountOverview')
		return ['patient', 'diagnosis', 'therapy', 'progress'].map((collection) => ({
			collection,
			count: 1
		}));
	if (name === 'getCategoryChart') {
		const counts = new Map();
		for (const row of matchingRows(args)) {
			const value = row[args.selectedType] ?? '';
			counts.set(value, (counts.get(value) ?? 0) + 1);
		}
		return { label: [...counts.keys()], count: [...counts.values()] };
	}
	if (name === 'getTableCount') return matchingRows(args).length;
	if (name === 'getTumorBoard')
		return matchingRows(args).slice(args.offset ?? 0, (args.offset ?? 0) + (args.limit ?? 100));
	return [];
}
function completeSelection(value, selection) {
	if (Array.isArray(value)) return value.map((v) => completeSelection(v, selection));
	if (value == null || typeof value !== 'object' || !selection) return value;
	return Object.fromEntries(
		selection.selections
			.filter((f) => f.kind === 'Field')
			.map((f) => [
				f.alias?.value ?? f.name.value,
				Object.hasOwn(value, f.name.value)
					? completeSelection(value[f.name.value], f.selectionSet)
					: null
			])
	);
}
const browser = await chromium.launch({
	headless: true,
	...(process.env.OVIS_CHROMIUM ? { executablePath: process.env.OVIS_CHROMIUM } : {})
});
const context = await browser.newContext({
	viewport: { width: 1900, height: 1050 },
	timezoneId: 'Europe/Berlin',
	locale: 'de-DE',
	acceptDownloads: true
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror', (e) => errors.push(e.stack));
page.on('dialog', (d) => {
	errors.push(d.message());
	void d.dismiss();
});
await page.addInitScript((value) => {
	localStorage.setItem('loggedInUser', JSON.stringify(value));
	Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
}, stored);
await page.route('**/*', async (route) => {
	const request = route.request(),
		url = new URL(request.url());
	if (url.origin !== new URL(base).origin) {
		blockedOrigins.push(url.origin);
		return route.abort();
	}
	if (url.pathname.includes('/api/keycloak/'))
		return route.fulfill({
			json: { active: true, preferred_username: stored.currentUser, ...stored.keycloakTokens }
		});
	if (url.pathname === '/api/catalogue')
		return route.fulfill({
			json: {
				data: [],
				revision: 'synthetic-dnpm-1',
				source: 'synthetic fixture',
				timestamp: Date.now(),
				size: 0
			}
		});
	if (url.pathname.endsWith('/graphql')) {
		const body = request.postDataJSON(),
			data = {};
		for (const def of parse(body.query).definitions)
			for (const field of def.selectionSet?.selections ?? []) {
				const name = field.name.value;
				const args = Object.fromEntries(
					(field.arguments ?? []).map((a) => [
						a.name.value,
						valueFromASTUntyped(a.value, body.variables)
					])
				);
				if (name === 'getTumorBoard' && failDnpm)
					return route.fulfill({ json: { errors: [{ message: 'Synthetic backend error' }] } });
				const response = respond(name, args);
				requests.push({ name, args, response });
				data[field.alias?.value ?? name] = completeSelection(response, field.selectionSet);
			}
		return route.fulfill({ json: { data } });
	}
	if (url.pathname.startsWith('/api/')) {
		errors.push(`Unmocked API: ${url.pathname}`);
		return route.abort();
	}
	return route.continue();
});

const tableID = 'generic_dnpmOverviewTable';
async function checkTable() {
	await page.locator('#' + tableID + '_info').waitFor();
	await page.waitForTimeout(350);
	const request = requests.filter((r) => r.name === 'getTumorBoard').at(-1);
	const filter = JSON.parse(request.args.filter);
	assert.ok(matches(records[1], filter));
	assert.ok(
		!matches(records[0], filter),
		'Non-MTB rows excluded even for the same patient and tumor'
	);
	assert.ok(!matches({ ...records[1], gender: 'm' }, filter), 'Assigned cohort retained');
	const rows = await page
		.locator('#' + tableID + ' tbody tr:not(:has(td.dataTables_empty))')
		.count();
	assert.equal(rows, request.response.length);
	assert.ok(
		!(await page.locator('[data-testid="tumorboard-overview"]').innerText()).includes('EXCLUDED')
	);
	return rows;
}
try {
	await page.goto(base + '/dnpm');
	const accept = page.getByRole('button', { name: 'Akzeptieren', exact: true });
	await accept.waitFor();
	await accept.click();
	assert.equal(await checkTable(), 2);
	assert.equal(await page.locator('.table-chart table').count(), 1);
	assert.equal(await page.locator('.table-chart .tabs').count(), 0);
	const headers = await page
		.locator('#' + tableID + ' thead tr')
		.nth(0)
		.locator('th')
		.allTextContents();
	assert.deepEqual(headers.slice(0, 7), [
		'PID',
		'TID',
		'TB-Datum',
		'TsD',
		'Präsentationsmodus',
		'Intern/Extern',
		'Empfehlung'
	]);
	assert.equal(headers.length, 17);
	assert.ok(
		!headers.some((h) => /Pathologie|Therapielinie|Wirkstoff|Protokollauszug/.test(h)),
		'No duplicated pathology, therapy or recommendation columns'
	);
	assert.equal(await page.locator('.column-groups').count(), 0);
	assert.equal(await page.locator('#' + tableID + ' tbody img').count(), 0);
	const firstRow = page
		.locator('#' + tableID + ' tbody tr')
		.filter({ hasText: 'Synthetische MTB-Empfehlung.' });
	const secondRow = page.locator('#' + tableID + ' tbody tr').filter({ hasText: '<img' });
	assert.equal(await firstRow.locator('td').count(), 17);
	assert.equal(
		await firstRow
			.locator('td')
			.nth(11)
			.evaluate((cell) => (cell.querySelector('.tooltiptext') ?? cell).textContent.trim()),
		'15.9.2026: Target A\n16.9.2026: Target B'
	);
	assert.equal((await secondRow.locator('td').nth(11).innerText()).trim(), '-');
	assert.ok(!(await firstRow.innerText()).includes('FUTURE'));
	assert.equal(await firstRow.locator('td').nth(14).innerText(), '01.08.2026');
	assert.equal(
		await firstRow
			.locator('td')
			.nth(15)
			.evaluate((cell) => (cell.querySelector('.tooltiptext') ?? cell).textContent.trim()),
		'widerrufen'
	);
	assert.equal(headers[14], 'Einwilligung MV Datum');
	assert.equal(headers[15], 'Einwilligung MV Status');
	assert.ok(
		await firstRow
			.locator('td')
			.nth(7)
			.evaluate((el) => el.classList.contains('dnpm-unmapped'))
	);
	assert.ok(
		!(await secondRow
			.locator('td')
			.nth(11)
			.evaluate((el) => el.classList.contains('dnpm-unmapped'))),
		'Empty supported value is not an unmapped field'
	);
	await page.screenshot({ path: path.join(out, 'dnpm-overview-left.png'), fullPage: true });
	await page.locator('.table-chart .data-table').evaluate((el) => {
		el.scrollLeft = el.scrollWidth;
	});
	await page.screenshot({ path: path.join(out, 'dnpm-overview-right.png'), fullPage: true });
	cases.push(
		'MTB columns omit Art and Prae/Post, retain Intern/Extern, one column header row, no duplicate domain tables'
	);
	cases.push(
		'1:n plan summaries stay in two TB rows; MV shows one first-consent date and latest status; future consent excluded'
	);
	// The flat header keeps normal server-side sorting and column filters.
	await page.locator('.table-chart .data-table').evaluate((el) => {
		el.scrollLeft = 0;
	});
	await page
		.locator('#' + tableID + ' thead tr')
		.nth(0)
		.locator('th')
		.nth(2)
		.click();
	await checkTable();
	assert.equal(
		requests.filter((r) => r.name === 'getTumorBoard').at(-1).args.sortField,
		'tumorBoardOccurrenceDate'
	);
	const filterInput = page.locator('#' + tableID + ' thead input').nth(6);
	await filterInput.fill('Synthetische MTB-Empfehlung');
	await filterInput.press('Enter');
	await page.waitForTimeout(700);
	assert.equal(await checkTable(), 1);
	await filterInput.fill('');
	await filterInput.press('Enter');
	await page.waitForTimeout(700);
	assert.equal(await checkTable(), 2);
	cases.push('Sorting and column filters work with a single header row');
	await page.locator('.table-chart .icons-container button').last().click();
	assert.ok(!(await page.locator('.bar-chart').isVisible()));
	await page.locator('.table-chart .icons-container button').last().click();
	assert.ok(await page.locator('.bar-chart').isVisible());
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.screenshot({ path: path.join(out, 'dnpm-overview-compact.png'), fullPage: true });
	cases.push('Maximize/restore and compact viewport');
	emptyDnpm = true;
	await page.reload();
	await checkTable();
	assert.ok(await page.locator('#' + tableID + ' td.dataTables_empty').isVisible());
	assert.equal(await page.locator('.load-error').count(), 0);
	emptyDnpm = false;
	failDnpm = true;
	await page.reload();
	await page.locator('.load-error').waitFor();
	failDnpm = false;
	await page.getByRole('button', { name: 'Erneut laden', exact: true }).click();
	assert.equal(await checkTable(), 2);
	assert.equal(await page.locator('.load-error').count(), 0);
	cases.push('Empty results distinct from backend failure; retry recovers');
	for (const request of requests.filter((r) =>
		['getCategoryChart', 'getTimeChart'].includes(r.name)
	)) {
		const filter = JSON.parse(request.args.filter);
		assert.ok(matches(records[1], filter));
		assert.ok(!matches(records[0], filter), 'Diagram excludes non-MTB');
		assert.ok(!matches({ ...records[1], gender: 'm' }, filter), 'Diagram retains assigned cohort');
	}
	assert.deepEqual(errors, []);
	console.log(JSON.stringify({ cases, errors, blockedOrigins }, null, 2));
} catch (error) {
	await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
	throw error;
} finally {
	fs.writeFileSync(
		path.join(out, 'report.json'),
		JSON.stringify({ cases, errors, requests, blockedOrigins }, null, 2)
	);
	await browser.close();
}
