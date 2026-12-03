import { sanitizeDate } from './clinicalDates.mjs';

const text = (value) =>
	value == null || String(value).trim() === '' ? null : String(value).trim();
const timestamp = (value) => sanitizeDate(value)?.getTime() ?? null;
const scope = (row, sourceID) =>
	JSON.stringify([text(row.patID), text(row.tumorID), text(sourceID)]);
const fields = [
	'costCoverageApplication',
	'costCoverageStatus',
	'costCoverageReason',
	'costCoverageReasonNote',
	'costCoverageStage',
	'implementation',
	'implementationReason',
	'status'
];

// All inputs are DNPM documents. Never join the study/UTMS or therapy collections.
// One recommendation remains one row; follow-ups require an explicit reference
// and the same patient/tumour scope, including unassigned patient-level records.
export function createDnpmRecommendationEnricher(events = []) {
	const byRecommendation = new Map();
	for (const row of events) {
		if (row.eventType !== 'followUp' || !text(row.recommendationID) || !text(row.patID)) continue;
		const key = scope(row, row.recommendationID);
		const followUp = {
			sourceID: text(row.sourceID),
			dnpmOccurrenceDate: timestamp(row.dnpmOccurrenceDate),
			datePrecision: text(row.datePrecision),
			costCoverageRequestDate: timestamp(row.costCoverageRequestDate),
			costCoverageDecisionDate: timestamp(row.costCoverageDecisionDate),
			costCoverageRequestDatePrecision: text(row.costCoverageRequestDatePrecision),
			costCoverageDecisionDatePrecision: text(row.costCoverageDecisionDatePrecision),
			...Object.fromEntries(fields.map((field) => [field, text(row[field])]))
		};
		if (!byRecommendation.has(key)) byRecommendation.set(key, []);
		byRecommendation.get(key).push(followUp);
	}
	return (row) => {
		if (row.eventType !== 'recommendation') return row;
		const followUps = [...(byRecommendation.get(scope(row, row.sourceID)) ?? [])].sort(
			(a, b) =>
				(b.dnpmOccurrenceDate ?? -Infinity) - (a.dnpmOccurrenceDate ?? -Infinity) ||
				String(a.sourceID).localeCompare(String(b.sourceID), undefined, { numeric: true })
		);
		// A newer empty status is not a documented decision. Undated records remain
		// visible in the history but cannot establish a latest dated status.
		const datedStatus = followUps.filter(
			(item) => item.costCoverageStatus && item.dnpmOccurrenceDate != null
		);
		const latestCostCoverageDate = datedStatus[0]?.dnpmOccurrenceDate ?? null;
		const latest = datedStatus.filter((item) => item.dnpmOccurrenceDate === latestCostCoverageDate);
		const statuses = new Set(latest.map((item) => item.costCoverageStatus));
		const studyParts = [row.study, row.studyNct, row.studySetting, row.studyLocation]
			.map(text)
			.filter(Boolean);
		return {
			...row,
			// The source's complete study list takes precedence over its single-entry fields.
			// Preserve raw JSON for export; its undocumented structure is not guessed.
			studyRecommendations: text(row.studiesAll) ?? (studyParts.join(' · ') || null),
			latestCostCoverageStatus: [...statuses].join(' / ') || null,
			latestCostCoverageDate,
			costCoverageConflict: statuses.size > 1,
			followUpCount: followUps.length,
			followUps,
			dnpmRecommendationVersion: 1
		};
	};
}
