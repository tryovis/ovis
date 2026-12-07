// Local built frontend, synthetic API responses; no clinical system is accessed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createDnpmRecommendationEnricher } from '../../Backend/MongoDB/Preprocessing/dnpmRecommendations.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.OVIS_PLAYWRIGHT_MODULE || 'playwright');
const { parse, valueFromASTUntyped } = require('../../Backend/Apollo/node_modules/graphql');
const base = process.env.OVIS_TEST_URL || 'http://127.0.0.1:5198';
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname));
const disabled = process.env.OVIS_TEST_DNPM_DISABLED === 'true';
const performanceDiagnostics = process.env.OVIS_TEST_PERFORMANCE === 'true';
const out = path.resolve(process.env.OVIS_TEST_OUTPUT || 'dnpm-recommendations-results');
fs.mkdirSync(out, { recursive: true });
const common = { patID: 'SYN-P1', tumorID: 'SYN-T1', gender: 'w' };
const events = [
	{
		...common,
		_id: 'r1',
		sourceID: 'r1',
		eventType: 'recommendation',
		dnpmOccurrenceDate: Date.UTC(2026, 0, 1),
		priority: 1,
		recommendationCategory: 'Studienempfehlung',
		studiesAll: 'DNPM Trial One; NCT001\nDNPM Trial Two; NCT002',
		substances: 'DNPM A / B'
	},
	{
		...common,
		_id: 'r2',
		sourceID: 'r2',
		eventType: 'recommendation',
		dnpmOccurrenceDate: Date.UTC(2026, 0, 2),
		priority: 2,
		recommendationCategory: 'Therapieempfehlung',
		substances: null,
		study: null
	},
	{
		...common,
		_id: 'f1',
		sourceID: 'f1',
		eventType: 'followUp',
		recommendationID: 'r1',
		dnpmOccurrenceDate: Date.UTC(2026, 1, 1),
		costCoverageStatus: 'beantragt',
		costCoverageApplication: 'Ja'
	},
	{
		...common,
		_id: 'f2',
		sourceID: 'f2',
		eventType: 'followUp',
		recommendationID: 'r1',
		dnpmOccurrenceDate: Date.UTC(2026, 2, 1),
		costCoverageStatus: 'abgelehnt',
		costCoverageReason: 'Synthetic reason <script>bad()</script>'
	},
	{
		...common,
		_id: 'th',
		sourceID: 'th',
		eventType: 'therapyLine',
		lineNumber: 1,
		startDate: Date.UTC(2025, 0, 1),
		substances: 'THERAPY ONLY'
	}
];
const rows = events.map(createDnpmRecommendationEnricher(events));
const requests = [],
	errors = [];
const catalogueRequests = [];
let failRecommendations = false;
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
	currentFilter: JSON.stringify({ operand: 'OR', children: [] }),
	keycloakTokens: {
		access_token: 'synthetic-token',
		refresh_token: 'synthetic-refresh',
		expires_in: 36000,
		timestamp: Date.now()
	}
};
function matches(row, node) {
	if (!node || node.children?.length === 0) return true;
	if (node.children)
		return node.operand === 'OR'
			? node.children.some((n) => matches(row, n))
			: node.children.every((n) => matches(row, n));
	assert.equal(node.type, 'EQUALS');
	return String(row[node.key]) === String(node.value);
}
function matching(args) {
	const result = rows.filter(
		(row) =>
			matches(row, args.filter ? JSON.parse(args.filter) : null) &&
			(args.columnFilters || []).every(({ field, value }) =>
				String(row[field] ?? '')
					.toLowerCase()
					.includes(String(value).toLowerCase())
			)
	);
	if (args.sortField)
		result.sort(
			(a, b) =>
				((a[args.sortField] ?? '') < (b[args.sortField] ?? '') ? -1 : 1) *
				(args.sortDirection === 'desc' ? -1 : 1)
		);
	return result;
}
const boards = ['mtb', 'MTB', 'credos'].map((type, i) => ({
	_id: 'board' + i,
	patID: 'MTB-P' + i,
	tumorID: 'MTB-T' + i,
	type,
	histology: '8140/3 – Adenokarzinom',
	tumorBoardOccurrenceDate: Date.UTC(2026, 0, 1)
}));
function respond(name, args) {
	const matchingBoards = boards.filter((row) =>
		matches(row, args.filter ? JSON.parse(args.filter) : null)
	);
	if (name === 'getTumorBoard') return matchingBoards;
	if (name === 'getTableCount' && args.collection === 'tumorBoard') return matchingBoards.length;

	if (name === 'getPlatformConfiguration')
		return {
			colorTheme: 'CCCMunich',
			colorPalette: stored.colorPalette,
			systemLanguage: 'de',
			source: 'SYNTHETIC',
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
				userFilter: [],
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
	if (name === 'getCategoryChart') return { label: ['zugestimmt', 'widerrufen'], count: [8, 2] };
	if (name === 'getTableCount') return args.collection === 'dnpm' ? matching(args).length : 0;
	if (name === 'getDnpm')
		return matching(args).slice(args.offset ?? 0, (args.offset ?? 0) + (args.limit ?? 100));
	return [];
}
function selection(value, set) {
	if (Array.isArray(value)) return value.map((v) => selection(v, set));
	if (value == null || typeof value !== 'object' || !set) return value;
	return Object.fromEntries(
		set.selections
			.filter((f) => f.kind === 'Field')
			.map((f) => [
				f.alias?.value ?? f.name.value,
				selection(value[f.name.value] ?? null, f.selectionSet)
			])
	);
}
const browser = await chromium.launch({
	headless: true,
	...(process.env.OVIS_CHROMIUM ? { executablePath: process.env.OVIS_CHROMIUM } : {})
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'de-DE' });
page.on('pageerror', (error) => errors.push(error.message));
await page.addInitScript(
	({ value, diagnostics }) => {
		localStorage.setItem('loggedInUser', JSON.stringify(value));
		if (diagnostics) localStorage.setItem('ovis.performance', '1');
	},
	{ value: stored, diagnostics: performanceDiagnostics }
);
async function mockRoute(route) {
	const request = route.request(),
		url = new URL(request.url());
	if (url.origin !== new URL(base).origin) return route.abort();
	if (url.pathname.includes('/api/keycloak/')) {
		if (performanceDiagnostics) await new Promise((resolve) => setTimeout(resolve, 120));
		return route.fulfill({
			json: { active: true, preferred_username: stored.currentUser, ...stored.keycloakTokens }
		});
	}
	if (url.pathname === '/api/catalogue') {
		catalogueRequests.push({ validator: (await request.allHeaders())['if-none-match'] ?? null });
		const etag = 'W/"synthetic-catalogue"';
		const headers = { etag, 'server-timing': 'catalogue_auth;dur=2, catalogue_source;dur=3' };
		if (request.headers()['if-none-match'] === etag)
			return route.fulfill({ status: 304, headers });
		const body = Buffer.from(JSON.stringify({
				data: [],
				revision: 'synthetic-dnpm',
				source: 'fixture',
				timestamp: Date.now(),
				size: 0
			}));
		// Route interception supplies decoded bytes. Actual HTTP gzip is covered by catalogueDelivery.mjs.
		return route.fulfill({ body, headers: {
			...headers, 'content-type': 'application/json',
			'content-length': String(body.length), 'x-ovis-catalogue-bytes': String(body.length)
		} });
	}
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
				requests.push({ name, args });
				if (performanceDiagnostics && name === 'getTableCount')
					await new Promise((resolve) => setTimeout(resolve, 240));
				if (failRecommendations && name === 'getDnpm' && args.filter.includes('recommendation'))
					return route.fulfill({ json: { errors: [{ message: 'Synthetic failure' }] } });
				data[field.alias?.value ?? name] = selection(respond(name, args), field.selectionSet);
			}
		return route.fulfill({ json: { data } });
	}
	return route.continue();
}
await page.route('**/*', mockRoute);

async function readPerformanceReport(target, reason) {
	await target.waitForFunction(() => JSON.parse(window.ovisPerformance.json()).entries.some((entry) => entry.phase === 'content.first-table-draw'));
	const report = await target.evaluate(() => JSON.parse(window.ovisPerformance.json()));
	assert.equal(report.reason, reason);
	assert.ok(report.entries.some((entry) => entry.phase === 'session.ready'));
	assert.ok(report.entries.some((entry) => entry.phase.endsWith('.count') && entry.durationMs >= 220));
	assert.ok(report.entries.some((entry) => entry.phase.endsWith('.rows') && entry.status === 'ok'));
	const serialized = JSON.stringify(report);
	for (const sensitive of [stored.currentUser, 'synthetic-token', 'synthetic-refresh', 'SYN-P1', 'MTB-P0', 'synthetic-password'])
		assert.ok(!serialized.includes(sensitive), sensitive);
	fs.writeFileSync(path.join(out, `performance-${reason}.json`), JSON.stringify(report, null, 2));
	return report;
}
try {
	await page.goto(base + '/dnpm');
	const accept = page.getByRole('button', { name: /^(Akzeptieren|Accept)$/ });
	await accept.waitFor({ timeout: 1500 }).catch(() => {});
	if (await accept.isVisible()) await accept.click();
	if (disabled) {
		await page.getByText('Die DNPM-Ansicht ist nicht aktiviert.').waitFor();
		assert.equal(
			await page.locator('#generic_dnpmRecommendationTable, #generic_dnpmOverviewTable').count(),
			0
		);
		assert.equal(await page.locator('a[href$="/dnpm"]').count(), 0);
		assert.ok(!requests.some((r) => r.name === 'getDnpm' || r.name === 'getTumorBoard'));
	} else {
		const overview = page.locator('#generic_dnpmOverviewTable');
		await overview.getByText('MTB-P0', { exact: true }).first().waitFor({ state: 'attached' });
		if (performanceDiagnostics) {
			const initial = await readPerformanceReport(page, 'page-load');
			const catalogue = initial.entries.find((entry) => entry.phase === 'catalogue.fetch-and-decode');
			assert.equal(catalogue.httpStatus, 200);
			assert.equal(catalogue.status, 'ok');
			assert.equal(catalogue.serverAuthMs, 2);
			assert.ok(catalogue.transferBytes > 0 && catalogue.decodedBytes > 0);
			await page.waitForFunction(() => JSON.parse(window.ovisPerformance.json()).entries.some((entry) => entry.phase === 'catalogue.fetch-and-decode' && entry.httpStatus === 304 && entry.status === 'ok'), null, { timeout: 35000 });
			await readPerformanceReport(page, 'page-load');
			assert.equal(await overview.locator('tbody tr').count(), 2);
		}
		assert.equal(await overview.locator('tbody tr').count(), 2);
		assert.ok(!(await overview.innerText()).includes('MTB-P2'));
		assert.equal(await overview.locator('thead tr').first().locator('th').count(), 12);
		assert.doesNotMatch(await overview.locator('thead').innerText(), /NCT-M|Rat\.Empf/);
		const histology = overview.locator('tbody tr').first().locator('td').nth(3);
		assert.equal(await histology.innerText(), '8140/3');
		assert.equal(await histology.locator('.tooltiptext').textContent(), '8140/3 – Adenokarzinom');
		const table = page.locator('#generic_dnpmRecommendationTable');
		await table.getByText('abgelehnt', { exact: true }).first().waitFor({ state: 'attached' });
		await page.locator('#generic_dnpmTherapyHistoryTable').waitFor();
		assert.equal(await table.locator('tbody tr').count(), 2);
		assert.ok((await table.innerText()).includes('abgelehnt'));
		assert.ok(!(await table.innerText()).includes('THERAPY ONLY'));
		assert.equal(await table.getByRole('button', { name: /Anzeigen/ }).count(), 0);
		assert.equal(await page.locator('#dnpm-history-title').count(), 0);
		const filter = table.locator('thead input').nth(6);
		await filter.fill('DNPM Trial');
		await filter.dispatchEvent('change');
		await page.waitForFunction(
			() => document.querySelectorAll('#generic_dnpmRecommendationTable tbody tr').length === 1
		);
		await filter.fill('');
		await filter.dispatchEvent('change');
		await page.waitForFunction(
			() => document.querySelectorAll('#generic_dnpmRecommendationTable tbody tr').length === 2
		);
		await filter.blur();
		await page.keyboard.press('Escape');
		for (const width of [1920, 1600, 1280]) {
			await page.setViewportSize({ width, height: width === 1920 ? 1080 : 800 });
			await page.waitForTimeout(600);
			await page.screenshot({ path: path.join(out, `recommendations-${width}.png`) });
			const fits = await page.locator('.dnpm-tables').evaluate((el) => {
				const bottom = el.getBoundingClientRect().bottom;
				return [...el.querySelectorAll('.dataTables_info,.dataTables_paginate')].every(
					(item) => item.getBoundingClientRect().bottom <= bottom + 2
				);
			});
			assert.ok(fits, `Recommendation pagination fits at ${width}`);
			const panels = await page.locator('.dnpm-tables > div').evaluateAll((elements) =>
				elements.map((el) => {
					const r = el.getBoundingClientRect();
					return { x: r.x, y: r.y, right: r.right, width: r.width };
				})
			);
			assert.ok(Math.abs(panels[0].y - panels[1].y) < 2, 'Tables share a row');
			assert.ok(panels[0].right <= panels[1].x + 2, 'Tables sit side by side');
			assert.ok(
				Math.abs(panels[0].width / panels[1].width - 2) < 0.1,
				'Recommendations get 50%, therapy history 25%'
			);
			const overflow = await page
				.locator('.dnpm-tables .data-table, .pie-chart')
				.evaluateAll((elements) =>
					elements.map((el) => ({ width: el.clientWidth, scroll: el.scrollWidth }))
				);
			assert.ok(
				overflow.every((el) => el.scroll <= el.width + 2),
				`No horizontal panel scrolling at ${width}: ${JSON.stringify(overflow)}`
			);
			const chart = await page.locator('.pie-chart').boundingBox();
			const root = await page.locator('[data-testid="tumorboard-overview"]').boundingBox();
			assert.ok(chart.x + chart.width <= root.x + root.width + 2, 'Chart stays inside the page');
			assert.ok(Math.abs(chart.width / root.width - 0.25) < 0.02, 'Chart gets 25%');
		}
		for (const selector of [
			'.dnpm-tables > div:first-child',
			'.dnpm-tables > div:last-child',
			'.pie-chart'
		]) {
			const panel = page.locator(selector);
			const toggle = panel.locator('.icons-container button').last();
			const normal = await panel.boundingBox();
			await toggle.click();
			await page.waitForTimeout(300);
			const maximized = await panel.boundingBox();
			assert.ok(maximized.width > normal.width * 1.5, 'Maximizing expands the panel');
			await toggle.click();
			await page.waitForTimeout(300);
			const restored = await panel.boundingBox();
			assert.ok(
				Math.abs(restored.width - normal.width) < 2,
				'Restoring preserves panel proportions'
			);
		}
		await page
			.locator('#generic_dnpmTherapyHistoryTable tbody')
			.getByText('THERAPY ONLY', { exact: true })
			.waitFor({ state: 'attached' });
		await table.getByText('abgelehnt', { exact: true }).first().waitFor({ state: 'attached' });
		failRecommendations = true;
		await page.reload();
		await page.getByRole('alert').getByText('Die Übersicht konnte nicht geladen werden.').waitFor();
		failRecommendations = false;
		await page.getByRole('button', { name: 'Erneut laden', exact: true }).click();
		await table.getByText('abgelehnt', { exact: true }).first().waitFor({ state: 'attached' });
		assert.ok(!requests.some((r) => ['getStudyOverview', 'getAllTherapies'].includes(r.name)));
	}
	if (performanceDiagnostics && !disabled) {
		const loginPage = await browser.newPage();
		loginPage.on('pageerror', (error) => errors.push(error.message));
		await loginPage.route('**/*', mockRoute);
		await loginPage.goto(base + '/dnpm');
		await loginPage.waitForFunction(() => !!window.ovisPerformance);
		await loginPage.evaluate(() => window.ovisPerformance.enable());
		await loginPage.locator('form input[type="text"]').fill(stored.currentUser);
		await loginPage.locator('form input[type="password"]').fill('synthetic-password');
		await loginPage.locator('form button[type="submit"]').click();
		await loginPage.locator('#generic_dnpmOverviewTable').getByText('MTB-P0', { exact: true }).first().waitFor({ state: 'attached' });
		const loginReport = await readPerformanceReport(loginPage, 'login');
		assert.ok(loginReport.entries.some((entry) => entry.phase === 'login.keycloak' && entry.durationMs >= 110));
		assert.ok(loginReport.entries.some((entry) => entry.phase === 'login.user-profile' && entry.status === 'ok'));
		await loginPage.evaluate(() => window.ovisPerformance.disable());
		await loginPage.reload();
		await loginPage.locator('#generic_dnpmOverviewTable').getByText('MTB-P0', { exact: true }).first().waitFor({ state: 'attached' });
		assert.deepEqual(await loginPage.evaluate(() => JSON.parse(window.ovisPerformance.json()).entries), []);
		await loginPage.close();
	}
	assert.deepEqual(errors, []);
	fs.writeFileSync(
		path.join(out, 'report.json'),
		JSON.stringify({ disabled, passed: true, requests: requests.length }, null, 2)
	);
	console.log(JSON.stringify({ disabled, passed: true, requests: requests.length }));
} catch (error) {
	if (performanceDiagnostics) fs.writeFileSync(path.join(out, 'performance-failure.json'), JSON.stringify({ catalogueRequests, report: await page.evaluate(() => JSON.parse(window.ovisPerformance.json())) }, null, 2));
	await page.screenshot({ path: path.join(out, 'failure.png') });
	console.error(
		JSON.stringify({ errors, text: (await page.locator('body').innerText()).slice(0, 3500) })
	);
	throw error;
} finally {
	await browser.close();
}
