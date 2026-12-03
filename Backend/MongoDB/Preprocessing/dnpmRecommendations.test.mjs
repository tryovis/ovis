import assert from 'node:assert/strict';
import test from 'node:test';
import { createDnpmRecommendationEnricher } from './dnpmRecommendations.mjs';

const recommendation = (sourceID, extra = {}) => ({
	eventType: 'recommendation',
	sourceID,
	patID: 'p1',
	tumorID: 't1',
	substances: null,
	study: null,
	...extra
});
const followUp = (sourceID, recommendationID, date, status, extra = {}) => ({
	eventType: 'followUp',
	sourceID,
	recommendationID,
	patID: 'p1',
	tumorID: 't1',
	dnpmOccurrenceDate: date,
	costCoverageStatus: status,
	...extra
});

test('recommendations retain DNPM studies and substances independently of treatment records', () => {
	const rows = [
		recommendation('r1', {
			substances: 'DNPM A / B',
			studiesAll: 'Study One; NCT001\nStudy Two; NCT002',
			study: 'old single study'
		}),
		recommendation('r2'),
		{
			eventType: 'therapyLine',
			patID: 'p1',
			tumorID: 't1',
			recommendationID: 'r2',
			substances: 'ACTUAL THERAPY',
			study: 'UTMS STUDY'
		},
		followUp('f1', 'r1', '2026-01-01', 'beantragt'),
		followUp('f2', 'r1', '2026-02-01', 'abgelehnt', { costCoverageReason: 'Grund A' }),
		followUp('f3', 'r2', '2026-03-01', 'bewilligt')
	];
	const enrich = createDnpmRecommendationEnricher(rows);
	const output = rows.map(enrich);
	assert.equal(output.length, rows.length);
	assert.equal(output[0].studyRecommendations, rows[0].studiesAll);
	assert.equal(output[0].substances, 'DNPM A / B');
	assert.equal(output[1].substances, null);
	assert.equal(output[1].studyRecommendations, null);
	assert.equal(output[0].latestCostCoverageStatus, 'abgelehnt');
	assert.equal(output[0].latestCostCoverageDate, Date.UTC(2026, 1, 1));
	assert.deepEqual(
		output[0].followUps.map((r) => r.sourceID),
		['f2', 'f1']
	);
	assert.equal(output[1].followUpCount, 1);
	assert.equal(output[1].latestCostCoverageStatus, 'bewilligt');
	assert.equal(output[2], rows[2]);
});

test('only explicit same-patient same-tumour recommendation references attach follow-ups', () => {
	const r = recommendation('r1');
	const rows = [
		r,
		followUp('valid', 'r1', '2026-01-01', 'ok'),
		followUp('patient', 'r1', '2026-01-01', 'wrong', { patID: 'p2' }),
		followUp('tumour', 'r1', '2026-01-01', 'wrong', { tumorID: 't2' }),
		followUp('no-tumour', 'r1', '2026-01-01', 'wrong', { tumorID: null }),
		followUp('no-link', null, '2026-01-01', 'wrong', { priority: 1 }),
		followUp('wrong-link', 'r2', '2026-01-01', 'wrong')
	];
	assert.deepEqual(
		createDnpmRecommendationEnricher(rows)(r).followUps.map((f) => f.sourceID),
		['valid']
	);
	const unassigned = recommendation('r3', { tumorID: null });
	const linked = followUp('patient-scoped', 'r3', null, 'unknown', { tumorID: null });
	assert.equal(createDnpmRecommendationEnricher([unassigned, linked])(unassigned).followUpCount, 1);
});

test('latest recorded status handles empty/undated follow-ups and same-date conflicts', () => {
	const r = recommendation('r1');
	const rows = [
		r,
		followUp('a', 'r1', '2026-01-01', 'abgelehnt'),
		followUp('b', 'r1', '2026-01-01', 'bewilligt'),
		followUp('c', 'r1', '2026-02-01', ' '),
		followUp('d', 'r1', null, 'undatiert'),
		followUp('e', 'r1', '2026-02-30', 'invalid')
	];
	const result = createDnpmRecommendationEnricher(rows)(r);
	assert.equal(result.costCoverageConflict, true);
	assert.equal(result.latestCostCoverageStatus, 'abgelehnt / bewilligt');
	assert.equal(result.latestCostCoverageDate, Date.UTC(2026, 0, 1));
	assert.equal(result.followUpCount, 5);
	const onlyUndated = createDnpmRecommendationEnricher([r, rows[4]])(r);
	assert.equal(onlyUndated.latestCostCoverageStatus, null);
	assert.equal(onlyUndated.latestCostCoverageDate, null);
});

test('single DNPM study fields remain available without guessing raw JSON formats', () => {
	const r = recommendation('r', {
		study: 'Trial',
		studyNct: 'NCT001',
		studyLocation: 'Ort',
		studySetting: 'extern',
		studiesJson: '{"unknown":"shape"}',
		substancesJson: '["X"]'
	});
	const result = createDnpmRecommendationEnricher([])(r);
	assert.equal(result.studyRecommendations, 'Trial · NCT001 · extern · Ort');
	assert.equal(result.studiesJson, r.studiesJson);
	assert.equal(result.substances, null);
	assert.deepEqual(result.followUps, []);
});
