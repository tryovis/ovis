import { dataUrl, graphqlFetch } from './gql-url';

export async function getDnpmRecommendations(
	continueFromID: string | null | undefined,
	limit: number,
	filter: string | null
) {
	const response = await graphqlFetch(dataUrl, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			query: `query getDnpmRecommendations($continueFromID: String, $limit: Int, $filter: String) {
    getDnpm(continueFromID: $continueFromID, limit: $limit, filter: $filter) {
     _id sourceID patID tumorID dnpmOccurrenceDate priority recommendationCategory
     substances studyRecommendations latestCostCoverageStatus latestCostCoverageDate
     costCoverageConflict followUpCount dnpmRecommendationVersion
     followUps {
      sourceID dnpmOccurrenceDate datePrecision costCoverageApplication costCoverageStatus
      costCoverageReason costCoverageReasonNote costCoverageStage
      costCoverageRequestDate costCoverageDecisionDate
      implementation implementationReason status
     }
    }
   }`,
			variables: { continueFromID, limit, filter }
		})
	});
	if (!response.ok) throw new Error('DNPM recommendations request failed');
	const result = await response.json();
	if (result.errors?.length || !Array.isArray(result.data?.getDnpm))
		throw new Error('DNPM recommendations unavailable');
	return formatDates(result.data.getDnpm, ['dnpmOccurrenceDate', 'latestCostCoverageDate']);
}

// Display the imported DNPM rows as-is. Do not reconstruct lines from therapies,
// substitute dates, or attach them to a board based on dates or other heuristics.
export async function getDnpmTherapyHistory(
	continueFromID: string | null | undefined,
	limit: number,
	filter: string | null
) {
	const response = await graphqlFetch(dataUrl, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			query: `query getDnpmTherapyHistory($continueFromID: String, $limit: Int, $filter: String) {
    getDnpm(continueFromID: $continueFromID, limit: $limit, filter: $filter) {
     _id sourceID patID tumorID lineNumber startDate endDate substances
    }
   }`,
			variables: { continueFromID, limit, filter }
		})
	});
	if (!response.ok) throw new Error('DNPM treatment history request failed');
	const result = await response.json();
	if (result.errors?.length || !Array.isArray(result.data?.getDnpm))
		throw new Error('DNPM treatment history unavailable');
	return formatDates(result.data.getDnpm, ['startDate', 'endDate']);
}

export async function getDnpmOverview(
	continueFromID: string | null | undefined,
	limit: number,
	filter: string | null
) {
	const response = await graphqlFetch(dataUrl, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			query: `query getDnpmOverview($continueFromID: String, $limit: Int, $filter: String) {
    getTumorBoard(continueFromID: $continueFromID, limit: $limit, filter: $filter) {
     _id patID tumorID icd10 histology tumorBoardOccurrenceDate tumorBoardDaysSinceDiagnosis
     originalRecommendation
     rationaleTherapyRecommendation nctMaster dnpmTargetFound molecularCounseling
     dnpmHumanGeneticRecommendation dnpmMvFirstConsentDate dnpmMvConsentStatus
     dnpmCoverageVersion dnpmMissingFields
    }
   }`,
			variables: { continueFromID, limit, filter }
		})
	});
	if (!response.ok) throw new Error('DNPM overview request failed');
	const result = await response.json();
	if (result.errors?.length || !Array.isArray(result.data?.getTumorBoard))
		throw new Error('DNPM overview unavailable');
	return formatDates(result.data.getTumorBoard, [
		'tumorBoardOccurrenceDate',
		'dnpmMvFirstConsentDate'
	]);
}

function formatDates(rows: Record<string, unknown>[], fields: string[]) {
	return rows.map((row) => {
		const formatted = { ...row };
		for (const field of fields) {
			formatted[field] =
				row[field] == null
					? null
					: new Date(row[field] as number).toLocaleDateString('de-DE', {
							day: '2-digit',
							month: '2-digit',
							year: 'numeric',
							timeZone: 'UTC'
					  });
		}
		return formatted;
	});
}
