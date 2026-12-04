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
			'Eine Zeile je DNPM-Einzelempfehlung. Studien und empfohlene Wirkstoffe stammen aus der DNPM-Dokumentation. Kostenübernahme: letzter dokumentierter Status mit Follow-up-Datum. Alle Follow-ups sind über „Verlauf“ einsehbar.',
		recommendationDate: 'Empf.-Datum',
		priority: 'Priorität',
		category: 'Kategorie',
		recommendedSubstances: 'Empf. Wirkstoffe',
		recommendedStudies: 'Studienempfehlungen',
		costCoverage: 'Kostenübernahme',
		costCoverageDate: 'Stand vom',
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
		legend:
			'Rote Überschrift: im Münchner Schema nicht vorhanden; Rückfrage in Würzburg. „–“: keine Angabe für diesen Eintrag.',
		disabled: 'Die DNPM-Ansicht ist nicht aktiviert.',
		context:
			'Einwilligung MV: erste dokumentierte Zustimmung und letzter dokumentierter Status bis zum TB-Datum. Ein Widerruf ändert das Erstzustimmungsdatum nicht.',
		error: 'Die Übersicht konnte nicht geladen werden.',
		retry: 'Erneut laden',
		recommendationValue: 'MTB-Empfehlung (Freitext)',
		rationaleValue: 'Rationale Therapieempfehlung',
		rationaleTooltip:
			'In Frau Hofers Mail ausdrücklich gewünscht, aber ohne Beispiel-Screenshot. Im Münchner Schema nicht vorhanden. Würzburger Import: dk_ukw_tb_mol.rationaletherempfehlung. Bedeutung und Beispiel in Würzburg erfragen; separat vom MTB-Empfehlungstext.',
		nctValue: 'NCT-MASTER',
		nctTooltip:
			'Im Münchner Schema nicht vorhanden. Würzburger Import: dk_ukw_tb_mol.empfnctmaster. Befüllung und Bedeutung in Würzburg bestätigen lassen.',
		targetValue: 'Target gefunden?',
		counselingValue: 'Molekulare Aufklärung',
		counselingTooltip:
			'Im Würzburger SQL bereits über dk_ukw_tb_mol.mol_aufklaer angebunden (Ja/Nein). Noch klären, ob damit eine MTB-Einwilligung gemeint ist. Unabhängig von der MV-Einwilligung.',
		consentFirstDate: 'Einwilligung MV Datum',
		consentStatus: 'Einwilligung MV Status',
		consentFirstDateTooltip:
			'Datum der ersten dokumentierten Zustimmung zur Teilnahme am Modellvorhaben',
		geneticsValue: 'Humangenetische Beratung empfohlen'
	},
	en: {
		recommendationsTitle: 'Recommendations',
		recommendationsDescription:
			'One row per DNPM recommendation. Studies and recommended substances come from DNPM documentation. Coverage shows the latest documented status and follow-up date. All follow-ups are available under “History”.',
		recommendationDate: 'Rec. date',
		priority: 'Priority',
		category: 'Category',
		recommendedSubstances: 'Rec. substances',
		recommendedStudies: 'Study recommendations',
		costCoverage: 'Cost coverage',
		costCoverageDate: 'As of',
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
		legend:
			'Red heading: absent from the Munich schema; clarification with Würzburg needed. “–”: no value recorded for this entry.',
		disabled: 'The DNPM view is not enabled.',
		context:
			'MV consent: first documented consent and latest documented status up to the board date. Withdrawal does not change the first consent date.',
		error: 'The overview could not be loaded.',
		retry: 'Retry',
		recommendationValue: 'MTB recommendation (free text)',
		rationaleValue: 'Rationale therapy recommendation',
		rationaleTooltip:
			'Explicitly requested in Ms Hofer’s email, without a screenshot. Absent from the Munich schema. Würzburg import: dk_ukw_tb_mol.rationaletherempfehlung. Request clarification and an example; separate from the MTB recommendation text.',
		nctValue: 'NCT-MASTER',
		nctTooltip:
			'Absent from the Munich schema. Würzburg import: dk_ukw_tb_mol.empfnctmaster. Confirm actual documentation and meaning with Würzburg.',
		targetValue: 'Target found?',
		counselingValue: 'Molecular counseling',
		counselingTooltip:
			'Already mapped in Würzburg SQL through dk_ukw_tb_mol.mol_aufklaer (yes/no). Confirm whether it refers to MTB consent. Distinct from MV consent.',
		consentFirstDate: 'MV consent date',
		consentStatus: 'MV consent status',
		consentFirstDateTooltip:
			'Date of the first documented consent to participation in the model project',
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
	['rationaleTherapyRecommendation', 'rationaleValue'],
	['nctMaster', 'nctValue'],
	['dnpmTargetFound', 'targetValue'],
	['molecularCounseling', 'counselingValue'],
	['dnpmMvFirstConsentDate', 'consentFirstDate'],
	['dnpmMvConsentStatus', 'consentStatus'],
	['dnpmHumanGeneticRecommendation', 'geneticsValue']
] as const;
const shortHeaders: Record<string, Record<string, string>> = {
	de: {
		originalRecommendation: 'Empf.',
		rationaleTherapyRecommendation: 'Rat.Empf.',
		nctMaster: 'NCT-M.',
		dnpmTargetFound: 'Target',
		molecularCounseling: 'Mol.Aufkl.',
		dnpmMvFirstConsentDate: 'MV-Dat.',
		dnpmMvConsentStatus: 'MV-Stat.',
		dnpmHumanGeneticRecommendation: 'Empf. humang.'
	},
	en: {
		originalRecommendation: 'Recomm.',
		rationaleTherapyRecommendation: 'Rat. rec.',
		nctMaster: 'NCT-M.',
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
			tooltip: data === 'dnpmMvFirstConsentDate' ? text.consentFirstDateTooltip : text[header],
			headerClass: ['nctMaster', 'rationaleTherapyRecommendation'].includes(data)
				? 'dnpm-schema-missing'
				: '',
			headerTooltip:
				text[header] +
				'. ' +
				(data === 'rationaleTherapyRecommendation'
					? text.rationaleTooltip
					: data === 'nctMaster'
					? text.nctTooltip
					: data === 'molecularCounseling'
					? text.counselingTooltip
					: data === 'dnpmMvFirstConsentDate'
					? text.consentFirstDateTooltip
					: text[header]),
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
