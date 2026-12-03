import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDnpmTumorboardEnricher } from '../../MongoDB/Preprocessing/dnpmTumorboard.mjs';

const demo = JSON.parse(readFileSync(new URL('./omock.json', import.meta.url), 'utf8'));
const diagnoses = new Map(demo.diagnosis.map((row) => [String(row.tumorID), row]));
const patients = new Set(demo.patient.map((row) => String(row.patID)));
const boards = new Map(
	demo.tumorBoard.filter((row) => row.sourceIDs).map((row) => [row.sourceIDs, row])
);
const enrich = createDnpmTumorboardEnricher(demo.dnpm, {
	enabled: true,
	molecularMarkers: demo.molecularMarker
});
const enriched = new Map(
	[...boards].map(([id, board]) => [
		id,
		enrich({
			...board,
			organizationalUnit: diagnoses.get(String(board.tumorID)).organizationalUnit,
			patID: diagnoses.get(String(board.tumorID)).patID
		})
	])
);

test('bundled DNPM source records reference existing demo patients, tumours and boards', () => {
	assert.equal(demo.tumorBoard.filter((row) => row.type === 'MTB').length, 30);
	assert.equal(demo.tumorBoard.length, 43);
	assert.equal(demo.dnpm.length, 125);
	assert.equal(new Set(demo.dnpm.map((row) => row.sourceID)).size, demo.dnpm.length);
	for (const board of demo.tumorBoard.filter((row) => row.type === 'MTB')) {
		assert.ok(
			new Date(board.tumorBoardOccurrenceDate) >=
				new Date(diagnoses.get(String(board.tumorID)).diagnosisDate)
		);
		assert.ok(
			demo.dnpm.some((row) => row.eventType === 'plan' && row.tumorBoardID === board.sourceIDs)
		);
	}
	for (const row of demo.dnpm) {
		assert.ok(patients.has(String(row.patID)));
		if (row.tumorID != null)
			assert.equal(String(diagnoses.get(String(row.tumorID))?.patID), String(row.patID));
		if (row.tumorBoardID)
			assert.equal(String(boards.get(row.tumorBoardID)?.tumorID), String(row.tumorID));
		if (row.parentSourceID)
			assert.ok(
				demo.dnpm.some(
					(parent) => parent.sourceID === row.parentSourceID && parent.patID === row.patID
				)
			);
	}
});

test('therapy history examples are separate source rows, including repeated patients and missing values', () => {
	const lines = demo.dnpm.filter((row) => row.eventType === 'therapyLine');
	assert.equal(lines.length, 30);
	assert.equal(new Set(lines.map((row) => row.sourceID)).size, 30);
	assert.ok(lines.every((row) => row.sourceTable === 'dk_dnpm_therapielinie'));
	assert.equal(lines.filter((row) => row.tumorID === 3463).length, 3);
	assert.ok(lines.some((row) => row.startDate == null));
	assert.ok(lines.some((row) => row.endDate == null));
	assert.ok(lines.some((row) => row.substances == null));
	assert.ok(lines.every((row) => row.tumorBoardID == null && row.recommendationID == null));
});

test('real omock enrichment shows consent, later withdrawal and the same first date without future leakage', () => {
	assert.equal(enriched.get('900001').dnpmMvConsentStatus, 'zugestimmt');
	assert.equal(enriched.get('900004').dnpmMvConsentStatus, 'widerrufen');
	assert.equal(enriched.get('900002').dnpmMvConsentStatus, 'widerrufen');
	for (const id of ['900001', '900002', '900004'])
		assert.equal(enriched.get(id).dnpmMvFirstConsentDate, Date.UTC(2024, 5, 15));
	assert.equal(enriched.get('900003').dnpmMvFirstConsentDate, Date.UTC(2024, 8, 20));
	assert.equal(enriched.get('900005').dnpmMvFirstConsentDate, null);
	assert.equal(enriched.get('900005').dnpmMvConsentStatus, null);
	assert.equal(enriched.get('900001').dnpmTargetFound, 'Target gefunden');
	assert.equal(enriched.get('900001').dnpmMolecularReportDates, '31.05.2024, 30.06.2024');
	assert.ok([...enriched.values()].every((row) => row.originalRecommendation.length > 80));
	assert.ok(
		[...enriched.values()].every((row) =>
			[null, 'Ja', 'Nein'].includes(row.dnpmHumanGeneticRecommendation)
		)
	);
	assert.ok(
		[...enriched.values()].every((row) =>
			/^(HO|OP|CH|ST)(,(HO|OP|CH|ST))*$/.test(row.recommendation)
		)
	);
	assert.deepEqual(enriched.get('900001').dnpmMissingFields, ['rationaleTherapyRecommendation']);
	assert.ok([...enriched.values()].every((row) => row.rationaleTherapyRecommendation == null));
	assert.ok(enriched.get('900002').dnpmMissingFields.includes('nctMaster'));
	assert.equal(enriched.size, boards.size);
});
