// Local demo checks and screenshots for the Würzburg concept document.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.OVIS_PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.OVIS_TEST_URL || 'http://127.0.0.1:5197';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
const out = path.resolve(process.env.OVIS_TEST_OUTPUT || 'dnpm-concept-results');
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.OVIS_CHROMIUM });
const page = await browser.newPage({ viewport: { width: 1560, height: 960 } });
const errors = [];
let variantUrl;
page.on('pageerror', error => errors.push({ route: page.url(), message: error.message, stack: error.stack }));
page.on('request', request => { if (/\/variantStore\.[^/]+\.js$/.test(request.url())) variantUrl = request.url(); });
const headers = table => table.locator('thead tr').first().locator('th').allInnerTexts();
async function ready(table) {
  await table.locator('tbody td:not([colspan])').first().waitFor({ timeout: 45000 });
  await page.waitForTimeout(1400);
}
async function shot(selector, name) {
  await page.locator(selector).screenshot({ path: path.join(out, name + '.png') });
}
async function excerpt(panel, name, height = 360) {
  const box = await panel.boundingBox();
  await page.screenshot({ path: path.join(out, name + '.png'), clip: { ...box, height: Math.min(box.height, height) } });
}
async function navigate(route) {
  // Client-side navigation preserves the deliberately switched variant in the CCP UI check.
  await page.evaluate(route => {
    const link = document.createElement('a'); link.href = route;
    document.body.append(link); link.click(); link.remove();
  }, route);
  await page.waitForURL(base + route);
  await page.waitForTimeout(1400);
}
try {
  await page.goto(base + '/dnpm');
  const notice = page.getByRole('button', { name: /^(Akzeptieren|Accept)$/ });
  await notice.waitFor({ timeout: 2500 }).catch(() => {});
  if (await notice.isVisible()) await notice.click();
  await ready(page.locator('#generic_dnpmOverviewTable'));
  await shot('[data-testid="tumorboard-overview"]', 'ovis-mtb-overview');
  await shot('.therapy-history-table', 'ovis-therapy-history');
  await shot('.table-chart', 'ovis-mtb-details');

  await page.goto(base + '/patient-cohort');
  await page.getByRole('button', { name: 'Krankheitshistorie', exact: true }).click();
  let table = page.locator('#generic_patientCohortHistoryTable');
  await ready(table);
  assert.deepEqual((await headers(table)).slice(-2), ['I/E', 'OE']);
  const response = await page.request.post(base + '/graphql', {
    headers: { 'x-ovis-graphql-request': '1' },
    data: { query: '{ getPatientCohortHistoryTable(limit:20, sortField:"diagnosisDate", sortDirection:"desc") { tumorID internal organizationalUnit } }' }
  });
  const result = await response.json();
  assert.ok(!result.errors, JSON.stringify(result.errors));
  const byTumor = new Map(result.data.getPatientCohortHistoryTable.map(row => [row.tumorID, row]));
  const rows = await table.locator('tbody tr').evaluateAll(rows => rows.map(row => [...row.cells].map(cell => (cell.querySelector('.tooltiptext') ?? cell).textContent.trim())));
  for (const row of rows) {
    const source = byTumor.get(row[1]); assert.ok(source);
    assert.equal(row.at(-2), source.internal || '-');
    assert.equal(row.at(-1), source.organizationalUnit || '-');
  }
  const historyPanel = table.locator('xpath=ancestor::div[contains(@class,"box_level2")]').first();
  await historyPanel.screenshot({ path: path.join(out, 'ovis-diagnosis-history.png') });
  const maximizeHistory = historyPanel.locator('button').filter({ has: page.locator('img[alt="Toggle"]') }).last();
  await maximizeHistory.click(); await ready(table);
  await excerpt(historyPanel, 'ovis-diagnosis-history-expanded');
  await maximizeHistory.click(); await ready(table);
  for (const [index, value] of [[8, 'Andere Einrichtung'], [9, 'M3HAEM']]) {
    await table.locator('thead input').nth(index).fill(value);
    await table.locator('thead input').nth(index).dispatchEvent('change');
    await ready(table);
    const values = await table.locator('tbody tr').evaluateAll((rows, index) => rows.map(row => (row.cells[index].querySelector('.tooltiptext') ?? row.cells[index]).textContent), index);
    assert.ok(values.length && values.every(text => text.includes(value)));
    await table.locator('thead input').nth(index).fill('');
    await table.locator('thead input').nth(index).dispatchEvent('change');
    await ready(table);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(1300);
  await page.screenshot({ path: path.join(out, 'history-1280.png') });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(1400);
  await page.goto(base + '/diagnosis');
  table = page.locator('#generic_diagnosisHistologyTable'); await ready(table);
  assert.ok((await headers(table)).includes('Patho.'));
  await shot('.histology-table', 'ovis-histology');
  await page.screenshot({ path: path.join(out, 'ovis-diagnosis-page.png') });
  await page.setViewportSize({ width: 1560, height: 960 });
  await page.waitForTimeout(1400);
  await page.goto(base + '/molecular-marker');
  table = page.locator('#generic_molecularMarkerTable'); await ready(table);
  await excerpt(page.locator('.table-chart'), 'ovis-molecular');

  // Same production UI against synthetic demo data, with its variant store set to CCP.
  // This checks presentation scope, not a live CCP backend or authentication.
  assert.ok(variantUrl, 'The built variant store module is discoverable');
  await page.evaluate(async url => {
    const module = await import(url);
    const store = Object.values(module).find(value => value?.subscribe && value?.set);
    if (!store) throw new Error('Variant store not found');
    store.set({ importMode: 'ccp', isCCP: true, loginEnabled: true });
  }, variantUrl);
  await navigate('/dnpm');
  assert.equal(await page.locator('[data-testid="tumorboard-overview"]').count(), 0);
  assert.ok(await page.getByText('Erweiterte MTB-Informationen sind im CCP-Modus nicht verfügbar.').isVisible());
  assert.equal(await page.locator('a[href="/dnpm"]').count(), 0);
  await navigate('/patient-cohort');
  table = page.locator('#generic_patientCohortHistoryTable'); await ready(table);
  assert.ok(!(await headers(table)).some(header => ['I/E', 'OE'].includes(header)));
  await navigate('/diagnosis');
  table = page.locator('#generic_diagnosisHistologyTable'); await ready(table);
  assert.ok(!(await headers(table)).some(header => ['I/E', 'Patho.'].includes(header)));
  await page.screenshot({ path: path.join(out, 'ccp-diagnosis.png') });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ historyRowsChecked: rows.length, sourceFieldsPreserved: true, columnSearch: true, ccpUiExcluded: true, browserErrors: errors, screenshots: out }));
} catch (error) {
  await page.screenshot({ path: path.join(out, 'failure.png') });
  console.error(error); process.exitCode = 1;
} finally { await browser.close(); }
