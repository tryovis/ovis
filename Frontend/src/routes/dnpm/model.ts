import { tumorboardColumns } from '../tumorboard/columns';

export const mtbFilter = JSON.stringify({
	operand: 'OR',
	// Onkostar stores the board code as `mtb`; the Würzburg extension uses `MTB`.
	children: ['MTB', 'mtb'].map((value) => ({
		system: 'tumorBoard',
		key: 'type',
		type: 'EQUALS',
		value
	}))
});
export const therapyHistoryFilter = JSON.stringify({
	system: 'dnpm',
	key: 'eventType',
	type: 'EQUALS',
	value: 'therapyLine'
});
export const recommendationFilter = JSON.stringify({
	system: 'dnpm',
	key: 'eventType',
	type: 'EQUALS',
	value: 'recommendation'
});
export const labels = {
	de: {
		recommendationsTitle: 'Empfehlungen',
		recommendationsDescription:
			'Eine Zeile je DNPM-Einzelempfehlung. Studien und empfohlene Wirkstoffe stammen aus der DNPM-Dokumentation. Kostenübernahme: letzter dokumentierter Status mit Follow-up-Datum.',
		recommendationDate: 'Empf.-Datum',
		priority: 'Priorität',
		category: 'Kategorie',
		recommendedSubstances: 'Empf. Wirkstoffe',
		recommendedStudies: 'Studienempfehlungen',
		costCoverage: 'Kostenübernahme',
		costCoverageDate: 'KÜ-Datum',
		costCoverageDateTooltip:
			'Datum des Follow-ups mit dem zuletzt dokumentierten Kostenübernahmestatus',
		followUps: 'Verlauf',
		showHistory: 'Anzeigen',
		followUpDate: 'Follow-up',
		application: 'Antrag gestellt',
		requestDate: 'Antragsdatum',
		decisionDate: 'Antwortdatum',
		rejectionReason: 'Ablehnungsgrund',
		requestStage: 'Antragsstadium',
		implementation: 'Umsetzung',
		implementationReason: 'Grund der Nichtumsetzung',
		therapyStatus: 'Therapiestatus',
		close: 'Schließen',
		noFollowUps: 'Keine zugeordneten DNPM-Follow-ups dokumentiert.',
		conflictingStatus:
			'Widersprüchliche Kostenstatus am gleichen Datum. Bitte die einzelnen Follow-ups prüfen.',
		therapyHistoryTitle: 'Therapieanamnese',
		therapyHistoryDescription:
			'Dokumentierte Therapielinien aus DNPM Klinik/Anamnese für die aktuelle Patientenauswahl. Jede Zeile entspricht einem gespeicherten Eintrag.',
		therapyStart: 'Beginn',
		therapyLineNumber: 'Linie',
		therapyLineNumberTooltip: 'In DNPM dokumentierte Nummer der Therapielinie',
		therapyEnd: 'Ende',
		therapySubstances: 'Wirkstoffe',
		categoryTitle: 'Verteilung der erweiterten MTB-Informationen',
		timeTitle: 'Zeitliche Abläufe: Molekulare Tumorboards',
		legend: '„–“: keine Angabe für diesen Eintrag.',
		disabled: 'Die DNPM-Ansicht ist nicht aktiviert.',
		context:
			'Einwilligung MV: erste dokumentierte Zustimmung und letzter dokumentierter Status bis zum TB-Datum. Ein Widerruf ändert das Erstzustimmungsdatum nicht.',
		error: 'Die Übersicht konnte nicht geladen werden.',
		retry: 'Erneut laden',
		recommendationValue: 'MTB-Empfehlung (Freitext)',
		targetValue: 'Target gefunden?',
		counselingValue: 'Molekulare Aufklärung',
		consentFirstDate: 'Einwilligung MV Datum',
		consentStatus: 'Einwilligung MV Status',
		geneticsValue: 'Humangenetische Beratung empfohlen'
	},
	en: {
		recommendationsTitle: 'Recommendations',
		recommendationsDescription:
			'One row per DNPM recommendation. Studies and recommended substances come from DNPM documentation. Coverage shows the latest documented status and follow-up date.',
		recommendationDate: 'Rec. date',
		priority: 'Priority',
		category: 'Category',
		recommendedSubstances: 'Rec. substances',
		recommendedStudies: 'Study recommendations',
		costCoverage: 'Cost coverage',
		costCoverageDate: 'Cov. date',
		costCoverageDateTooltip:
			'Date of the follow-up with the latest documented cost coverage status',
		followUps: 'History',
		showHistory: 'View',
		followUpDate: 'Follow-up',
		application: 'Application submitted',
		requestDate: 'Application date',
		decisionDate: 'Response date',
		rejectionReason: 'Rejection reason',
		requestStage: 'Application stage',
		implementation: 'Implementation',
		implementationReason: 'Reason for non-implementation',
		therapyStatus: 'Treatment status',
		close: 'Close',
		noFollowUps: 'No linked DNPM follow-ups documented.',
		conflictingStatus:
			'Conflicting coverage statuses on the same date. Please check the individual follow-ups.',
		therapyHistoryTitle: 'Treatment history',
		therapyHistoryDescription:
			'Documented treatment lines from DNPM clinical history for the current patient selection. Each row represents one stored entry.',
		therapyStart: 'Start',
		therapyLineNumber: 'Line',
		therapyLineNumberTooltip: 'Treatment line number documented in DNPM',
		therapyEnd: 'End',
		therapySubstances: 'Substances',
		categoryTitle: 'Distribution of extended MTB information',
		timeTitle: 'Timeline: Molecular tumour boards',
		legend: '“–”: no value recorded for this entry.',
		disabled: 'The DNPM view is not enabled.',
		context:
			'MV consent: first documented consent and latest documented status up to the board date. Withdrawal does not change the first consent date.',
		error: 'The overview could not be loaded.',
		retry: 'Retry',
		recommendationValue: 'MTB recommendation (free text)',
		targetValue: 'Target found?',
		counselingValue: 'Molecular counseling',
		consentFirstDate: 'MV consent date',
		consentStatus: 'MV consent status',
		geneticsValue: 'Genetic counseling recommended'
	}
};
export function therapyHistoryColumns(t: (key: string) => string, language: string) {
	const text = labels[language === 'de' ? 'de' : 'en'];
	return [
		...tumorboardColumns(t).slice(0, 2),
		{ data: 'lineNumber', header: text.therapyLineNumber, tooltip: text.therapyLineNumberTooltip },
		{ data: 'startDate', header: text.therapyStart, tooltip: text.therapyStart, date: true },
		{ data: 'endDate', header: text.therapyEnd, tooltip: text.therapyEnd, date: true },
		{ data: 'substances', header: text.therapySubstances, tooltip: text.therapySubstances }
	];
}
export const extraFields = [
	['originalRecommendation', 'recommendationValue'],
	['dnpmTargetFound', 'targetValue'],
	['molecularCounseling', 'counselingValue'],
	['dnpmMvFirstConsentDate', 'consentFirstDate'],
	['dnpmMvConsentStatus', 'consentStatus'],
	['dnpmHumanGeneticRecommendation', 'geneticsValue']
] as const;
const shortHeaders: Record<string, Record<string, string>> = {
	de: {
		originalRecommendation: 'Empf.',
		dnpmTargetFound: 'Target',
		molecularCounseling: 'Mol.Aufkl.',
		dnpmMvFirstConsentDate: 'MV-Dat.',
		dnpmMvConsentStatus: 'MV-Stat.',
		dnpmHumanGeneticRecommendation: 'Empf. humang.'
	},
	en: {
		originalRecommendation: 'Recomm.',
		dnpmTargetFound: 'Target?',
		molecularCounseling: 'Mol. couns.',
		dnpmMvFirstConsentDate: 'MV date',
		dnpmMvConsentStatus: 'MV status',
		dnpmHumanGeneticRecommendation: 'Gen. couns.'
	}
};
export function overviewColumns(t: (key: string) => string, language: string) {
	const text = labels[language === 'de' ? 'de' : 'en'];
	const short = shortHeaders[language === 'de' ? 'de' : 'en'];
	const base = tumorboardColumns(t);
	return [
		...[
			...base.slice(0, 2),
			{
				data: 'icd10',
				header: 'ICD-10',
				tooltip: language === 'de' ? 'ICD-10 der Tumordiagnose' : 'Tumour diagnosis ICD-10'
			},
			{
				data: 'histology',
				displayValue: (value: string) => value.match(/^\s*(\d{4}(?:\/\d)?)(?=\s|$)/)?.[1] ?? '',
				header: language === 'de' ? 'Histologie' : 'Histology',
				tooltip:
					language === 'de'
						? 'Histologie der Tumordiagnose (ICD-O-Code und Bezeichnung)'
						: 'Tumour diagnosis histology (ICD-O code and description)'
			},
			...base.slice(2)
		]
			.filter(
				(column) =>
					!['type', 'praepost', 'presentationMode', 'tbInternal', 'recommendation'].includes(
						column.data
					)
			)
			.map((column) => ({
				...column,
				header: short[column.data] ?? column.header,
				headerTooltip: column.tooltip ?? column.header,
				chartLabel: column.header,
				className: 'dnpm-base'
			})),
		...extraFields.map(([data, header]) => ({
			data,
			header: short[data] ?? text[header],
			chartLabel: text[header],
			tooltip: text[header],
			headerTooltip: text[header],
			date: data === 'dnpmMvFirstConsentDate',
			className: 'dnpm-extra'
		}))
	];
}

// Use the same field names and labels in both diagrams and in the details table.
// Identifiers, dates, intervals and free text are not categorical groupings.
export function mtbChartOptions(t: (key: string) => string, language: string) {
	return overviewColumns(t, language)
		.filter(
			(column) =>
				![
					'patID',
					'tumorID',
					'icd10',
					'histology',
					'tumorBoardOccurrenceDate',
					'tumorBoardDaysSinceDiagnosis',
					'dnpmMvFirstConsentDate',
					'originalRecommendation'
				].includes(column.data)
		)
		.map((column) => ({ label: column.chartLabel, value: column.data }));
}
