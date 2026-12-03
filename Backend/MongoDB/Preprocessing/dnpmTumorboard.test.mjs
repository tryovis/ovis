import test from 'node:test';
import assert from 'node:assert/strict';
import { createDnpmTumorboardEnricher } from './dnpmTumorboard.mjs';

const board = {
	_id: 'tb1',
	sourceIDs: '10',
	sourceForm: 'dk_tumorkonferenz',
	patID: 'p1',
	tumorID: 't1',
	type: 'MTB',
	tumorBoardOccurrenceDate: '2026-05-15',
	tumorBoardDaysSinceDiagnosis: 42,
	presentationMode: 'Erstvorstellung',
	praepost: 'prae',
	tbInternal: 'Intern',
	recommendation: 'HO,OP',
	originalRecommendation: 'Molekulare Diagnostik empfohlen.'
};
const event = (sourceID, extra = {}) => ({
	sourceID,
	patID: 'p1',
	tumorID: 't1',
	eventType: 'plan',
	dnpmOccurrenceDate: '2026-05-15',
	tumorBoardID: '10',
	...extra
});

test('reuse diagnosis OE without substituting internal/external or legacy referrer text', () => {
	const enrich = createDnpmTumorboardEnricher([], { enabled: true });
	const row = enrich({
		...board,
		organizationalUnit: 'Onkologie, Demo-Klinik',
		referrer: 'Legacy Freitext',
		molecularAnalysis: 'Analyse empfohlen'
	});
	assert.equal(row.organizationalUnit, 'Onkologie, Demo-Klinik');
	assert.ok(!row.dnpmMissingFields.includes('organizationalUnit'));
	const empty = enrich({ ...board, tumorID: 'empty', organizationalUnit: null });
	assert.equal(empty.organizationalUnit, null);
	assert.ok(!empty.dnpmMissingFields.includes('organizationalUnit'));
});

test('one row per existing board; original columns retained and summaries ordered by source date', () => {
	const enrich = createDnpmTumorboardEnricher(
		[
			event('21', {
				dnpmOccurrenceDate: '2026-05-16',
				target: 'Target B',
				recommendationText: 'DNPM B'
			}),
			event('20', {
				dnpmOccurrenceDate: '2026-05-14',
				target: 'Target A',
				recommendationText: 'Original'
			})
		],
		{ enabled: true }
	);
	const rows = [board, { ...board, _id: 'tb2', sourceIDs: '11' }].map(enrich);
	assert.equal(rows.length, 2);
	for (const field of [
		'_id',
		'patID',
		'tumorID',
		'type',
		'tumorBoardOccurrenceDate',
		'tumorBoardDaysSinceDiagnosis',
		'presentationMode',
		'praepost',
		'tbInternal'
	])
		assert.deepEqual(rows[0][field], board[field]);
	assert.equal(rows[0].dnpmTargetFound, 'Target A\nTarget B');
	assert.equal(rows[0].recommendation, 'HO,OP');
	assert.equal(rows[0].originalRecommendation, board.originalRecommendation);
	assert.equal(enrich({ ...board, originalRecommendation: null }).originalRecommendation, null);
	assert.equal(rows[1].dnpmTargetFound, null);
});
test('molecular report dates reuse imported markers without duplicates, future or foreign reports', () => {
	const marker = (date, extra = {}) => ({
		tumorID: 't1',
		patID: 'p1',
		molecularMarkerOccurrenceDate: date,
		...extra
	});
	const enrich = createDnpmTumorboardEnricher([], {
		molecularMarkers: [
			marker('2026-05-10'),
			marker('2026-04-01'),
			marker('2026-05-10'),
			marker('2026-05-16'),
			marker('2026-03-01', { tumorID: 't2' }),
			marker('2026-03-02', { patID: 'p2' }),
			marker(null),
			marker('invalid')
		]
	});
	assert.equal(enrich(board).dnpmMolecularReportDates, '01.04.2026, 10.05.2026');
	assert.equal(enrich({ ...board, tumorID: 'empty' }).dnpmMolecularReportDates, null);
	assert.equal(enrich({ ...board, tumorBoardOccurrenceDate: null }).dnpmMolecularReportDates, null);
});
test('no association based only on same date/tumour, and no cross-patient or cross-tumour references', () => {
	const enrich = createDnpmTumorboardEnricher(
		[
			event('20', { tumorBoardID: 'other', target: 'other board' }),
			event('21', { patID: 'p2', target: 'other patient' }),
			event('22', { tumorID: 't2', target: 'other tumour' }),
			event('23', { tumorBoardID: null, target: 'unassigned' })
		],
		{ enabled: true }
	);
	assert.equal(enrich(board).dnpmTargetFound, null);
});
test('explicit parent references can link subforms; repeated paths do not duplicate text', () => {
	const enrich = createDnpmTumorboardEnricher(
		[
			event('20', { target: 'A', humanGeneticRecommendation: 'Ja' }),
			event('21', { tumorBoardID: null, parentSourceID: '20', target: 'B' }),
			event('20', { target: 'A', humanGeneticRecommendation: 'Ja' })
		],
		{ enabled: true }
	);
	assert.equal(enrich(board).dnpmTargetFound, 'A\nB');
});
test('MV summary uses first positive date and latest status up to TB, excluding foreign and undated records', () => {
	const records = [
		event('50', {
			eventType: 'consent',
			tumorID: null,
			dnpmOccurrenceDate: '2026-05-01',
			sequencingConsent: 'Ja'
		}),
		event('51', {
			eventType: 'consentHistory',
			tumorID: null,
			dnpmOccurrenceDate: '2026-04-01',
			sequencingConsent: 'Nein',
			caseIdentificationConsent: 'Ja'
		}),
		event('52', {
			eventType: 'consentHistory',
			tumorID: null,
			dnpmOccurrenceDate: '2026-05-01',
			sequencingConsent: 'Ja'
		}),
		event('53', {
			eventType: 'consentHistory',
			tumorID: null,
			dnpmOccurrenceDate: '2026-06-01',
			sequencingConsent: 'Widerrufen'
		}),
		event('54', { eventType: 'consentHistory', patID: 'p2', sequencingConsent: 'OTHER' }),
		event('55', { eventType: 'consentHistory', tumorID: 't2', sequencingConsent: 'OTHER' }),
		event('56', {
			eventType: 'consentHistory',
			dnpmOccurrenceDate: null,
			sequencingConsent: 'UNDATED'
		})
	];
	const row = createDnpmTumorboardEnricher(records, { enabled: true })(board);
	assert.equal(row.dnpmMvFirstConsentDate, Date.UTC(2026, 4, 1));
	assert.equal(row.dnpmMvConsentStatus, 'zugestimmt');
	const later = createDnpmTumorboardEnricher(records, { enabled: true })({
		...board,
		tumorBoardOccurrenceDate: '2026-06-15'
	});
	assert.equal(later.dnpmMvFirstConsentDate, row.dnpmMvFirstConsentDate);
	assert.equal(later.dnpmMvConsentStatus, 'Widerrufen');
});

test('withdrawal and re-consent retain the earliest documented positive date', () => {
	const consent = (sourceID, dnpmOccurrenceDate, sequencingConsent) =>
		event(sourceID, {
			eventType: 'consentHistory',
			tumorID: null,
			dnpmOccurrenceDate,
			sequencingConsent
		});
	const records = [
		consent('1', '2026-03-01', 'zugestimmt'),
		consent('2', '2026-04-01', 'widerrufen'),
		consent('3', '2026-05-01', 'zugestimmt')
	];
	const enrich = createDnpmTumorboardEnricher(records, { enabled: true });
	const withdrawn = enrich({ ...board, tumorBoardOccurrenceDate: '2026-04-15' });
	assert.equal(withdrawn.dnpmMvConsentStatus, 'widerrufen');
	assert.equal(withdrawn.dnpmMvFirstConsentDate, Date.UTC(2026, 2, 1));
	assert.equal(enrich(board).dnpmMvFirstConsentDate, withdrawn.dnpmMvFirstConsentDate);
	assert.equal(enrich(board).dnpmMvConsentStatus, 'zugestimmt');
});

test('a withdrawal alone, unknown code, or identification consent cannot invent an MV first-consent date', () => {
	for (const status of ['widerrufen', 'Nein', 'UNKNOWN_CODE', null]) {
		const row = createDnpmTumorboardEnricher(
			[
				event('1', {
					eventType: 'consent',
					sequencingConsent: status,
					caseIdentificationConsent: 'Ja',
					reidentificationConsent: 'Ja'
				})
			],
			{ enabled: true }
		)(board);
		assert.equal(row.dnpmMvFirstConsentDate, null);
		assert.equal(row.dnpmMvConsentStatus, status === 'Nein' ? 'nicht zugestimmt' : status);
	}
});

test('conflicting same-day statuses remain explicitly unclear instead of choosing a source ID', () => {
	const a = event('1', { eventType: 'consent', sequencingConsent: 'zugestimmt' });
	const b = event('999', { eventType: 'consentHistory', sequencingConsent: 'widerrufen' });
	for (const records of [
		[a, b],
		[b, a]
	]) {
		const row = createDnpmTumorboardEnricher(records, { enabled: true })(board);
		assert.equal(row.dnpmMvConsentStatus, 'Unklar (widersprüchliche Angaben)');
	}
	const duplicate = createDnpmTumorboardEnricher([a, { ...b, sequencingConsent: 'Ja' }], {
		enabled: true
	})(board);
	assert.equal(duplicate.dnpmMvConsentStatus, 'zugestimmt');
});
test('unmapped sources differ from supported but unanswered fields; NCT study IDs do not become NCT-MASTER', () => {
	const row = createDnpmTumorboardEnricher([event('20', { target: null, studyNct: 'NCT-123' })], {
		enabled: true
	})(board);
	assert.equal(row.dnpmTargetFound, null);
	assert.ok(!row.dnpmMissingFields.includes('dnpmTargetFound'));
	assert.ok(row.dnpmMissingFields.includes('nctMaster'));
	assert.equal(row.nctMaster, undefined);
	const legacy = createDnpmTumorboardEnricher([])({ ...board, sourceIDs: undefined });
	assert.ok(legacy.dnpmMissingFields.includes('dnpmTargetFound'));
	assert.ok(legacy.dnpmMissingFields.includes('dnpmMvFirstConsentDate'));
	const ukw = createDnpmTumorboardEnricher([])({
		...board,
		sourceForm: 'dk_ukw_tb_basisdaten',
		nctMaster: 'Nein',
		humanGeneticConsultation: 'Ja'
	});
	assert.equal(ukw.nctMaster, 'Nein');
	assert.equal(ukw.dnpmHumanGeneticRecommendation, 'Ja');
	assert.ok(!ukw.dnpmMissingFields.includes('nctMaster'));
});
