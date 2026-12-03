// Enrich existing TB rows; never multiply them by recommendations or consent history.
// Repeated status values collapse; original TB columns and source records are retained.
const clean = (value) =>
	value == null || String(value).trim() === '' ? null : String(value).trim();
const id = (value) => clean(value);
const time = (value) => {
	if (value == null || value === '') return null;
	const stamp = new Date(value).getTime();
	return Number.isFinite(stamp) ? stamp : null;
};
const ordered = (events) =>
	[...events].sort(
		(a, b) =>
			(time(a.dnpmOccurrenceDate) ?? Infinity) - (time(b.dnpmOccurrenceDate) ?? Infinity) ||
			String(a.sourceID).localeCompare(String(b.sourceID), undefined, { numeric: true })
	);
const join = (values) => [...new Set(values.map(clean).filter(Boolean))].join('\n') || null;
const summarize = (events, field) =>
	join(
		ordered(events)
			.filter((e) => clean(e[field]))
			.map((e) => clean(e[field]))
	);
// Only explicit positive labels establish a first consent date. Unresolved source
// codes stay visible as statuses but are never interpreted as consent.
const consentStatus = (value) => {
	const label = clean(value);
	if (['ja', 'zugestimmt'].includes(label?.toLowerCase())) return 'zugestimmt';
	if (label?.toLowerCase() === 'nein') return 'nicht zugestimmt';
	return label;
};

export function createDnpmTumorboardEnricher(
	events = [],
	{ enabled = false, molecularMarkers = [] } = {}
) {
	const reportsByTumor = new Map();
	for (const marker of molecularMarkers) {
		const tumor = id(marker.tumorID);
		if (!tumor) continue;
		if (!reportsByTumor.has(tumor)) reportsByTumor.set(tumor, []);
		reportsByTumor.get(tumor).push(marker);
	}
	const byPatient = new Map();
	for (const event of events) {
		const patient = id(event.patID);
		if (!patient) continue;
		if (!byPatient.has(patient)) byPatient.set(patient, []);
		byPatient.get(patient).push(event);
	}
	return (board) => {
		const result = { ...board, dnpmCoverageVersion: 3 };
		const cutoff = time(board.tumorBoardOccurrenceDate);
		// Reuse diagnosis OE, not the differently defined legacy UKW referrer text.
		result.organizationalUnit = clean(board.organizationalUnit);
		const sourceIDs = new Set(
			String(board.sourceIDs ?? '')
				.split(',')
				.map(id)
				.filter(Boolean)
		);
		const patientEvents = byPatient.get(id(board.patID)) ?? [];
		const scoped = patientEvents.filter(
			(e) => id(e.tumorID) === id(board.tumorID) && id(board.tumorID) != null
		);
		const linked = new Map();
		// Follow only explicit TB/parent/recommendation references within this patient and tumour.
		let changed = true;
		while (changed) {
			changed = false;
			for (const event of scoped) {
				const key = `${event.eventType}:${event.sourceID}`;
				if (linked.has(key)) continue;
				if (
					[event.tumorBoardID, event.parentSourceID, event.recommendationID].some(
						(ref) => id(ref) && sourceIDs.has(id(ref))
					)
				) {
					linked.set(key, event);
					sourceIDs.add(id(event.sourceID));
					changed = true;
				}
			}
		}
		const plans = [...linked.values()].filter((e) => e.eventType === 'plan');
		const ukw = board.sourceForm === 'dk_ukw_tb_basisdaten';
		const canLink = enabled && clean(board.sourceIDs) != null;
		const missing = new Set();
		for (const field of ['nctMaster', 'rationaleTherapyRecommendation', 'molecularCounseling']) {
			if (!ukw && !clean(board[field])) missing.add(field);
		}
		if (!Object.hasOwn(board, 'organizationalUnit')) missing.add('organizationalUnit');
		result.dnpmTargetFound = summarize(plans, 'target');
		result.dnpmHumanGeneticRecommendation = join([
			clean(board.humanGeneticConsultation),
			summarize(plans, 'humanGeneticRecommendation')
		]);
		if (!canLink) missing.add('dnpmTargetFound');
		if (!canLink && !ukw && !clean(board.humanGeneticConsultation))
			missing.add('dnpmHumanGeneticRecommendation');
		// The screenshot's recommendation is dk_tumorkonferenz.empfehlung.
		// Keep it separate from structured therapy codes and DNPM protocol excerpts.
		result.originalRecommendation = clean(board.originalRecommendation);
		const reportDates = (reportsByTumor.get(id(board.tumorID)) ?? [])
			.filter((marker) => !id(marker.patID) || id(marker.patID) === id(board.patID))
			.map((marker) => time(marker.molecularMarkerOccurrenceDate))
			.filter((date) => date != null && cutoff != null && date <= cutoff)
			.sort((a, b) => a - b)
			.map((date) => new Date(date).toISOString().slice(0, 10));
		result.dnpmMolecularReportDates =
			[...new Set(reportDates)].map((date) => date.split('-').reverse().join('.')).join(', ') ||
			null;
		// Consent is explicitly patient context as documented up to this TB date, not a claim
		// that the consent was recorded at this meeting. Undated/future states are excluded.
		const consentEvents = ordered(
			patientEvents.filter(
				(e) =>
					['consent', 'consentHistory'].includes(e.eventType) &&
					(id(e.tumorID) == null || id(e.tumorID) === id(board.tumorID)) &&
					time(e.dnpmOccurrenceDate) != null &&
					cutoff != null &&
					time(e.dnpmOccurrenceDate) <= cutoff
			)
		);
		// One MV summary per TB row. Identification consents are separate permissions
		// and must not change the MV status or its first documented positive date.
		const mv = consentEvents.filter((event) => clean(event.sequencingConsent));
		const firstConsent = mv.find(
			(event) => consentStatus(event.sequencingConsent) === 'zugestimmt'
		);
		result.dnpmMvFirstConsentDate = firstConsent ? time(firstConsent.dnpmOccurrenceDate) : null;
		const latestDate = time(mv.at(-1)?.dnpmOccurrenceDate);
		const latestStatuses = new Map(
			mv
				.filter((event) => time(event.dnpmOccurrenceDate) === latestDate)
				.map((event) => {
					const status = consentStatus(event.sequencingConsent);
					return [status.toLowerCase(), status];
				})
		);
		// A source ID is not evidence of chronology within the same day.
		result.dnpmMvConsentStatus =
			latestStatuses.size > 1
				? 'Unklar (widersprüchliche Angaben)'
				: [...latestStatuses.values()][0] ?? null;
		for (const field of ['dnpmMvFirstConsentDate', 'dnpmMvConsentStatus']) {
			if (!enabled || cutoff == null) missing.add(field);
		}
		result.dnpmMissingFields = [...missing];
		return result;
	};
}
