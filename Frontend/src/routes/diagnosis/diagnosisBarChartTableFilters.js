import { getDiagnosisBarChartClickFilterTarget } from './diagnosisBarChartFilterTarget.js';
import { getDiagnosisChartDateRange } from './diagnosisDateRange.js';

export function createDiagnosisBarChartTableClickHandlers(
	feature,
	abscissaKey,
	genderWise,
	select
) {
	const equals = (target, value) =>
		select({
			id: '-',
			...target,
			name: target.key,
			type: 'EQUALS',
			values: [{ name: String(value ?? '-'), value: value ?? null, queryBindId: '-' }]
		});
	const selectFeature = (row) =>
		equals(getDiagnosisBarChartClickFilterTarget(feature), row[feature]);
	const handlers = {
		[feature]: selectFeature,
		[feature + 'Text']: selectFeature
	};
	// Totals and counts are display values, not filter fields.
	if (abscissaKey) {
		handlers.category = (row) => {
			if (abscissaKey !== 'diagnosisDate') {
				return equals({ key: abscissaKey, system: 'diagnosis' }, row.category);
			}
			const range = getDiagnosisChartDateRange(row.category);
			if (!range) return;
			select({
				id: '-',
				key: 'diagnosisDate',
				name: 'diagnosisDate',
				system: 'diagnosis',
				type: 'BETWEEN',
				values: [{ name: row.category, value: range, queryBindId: '-' }]
			});
		};
	}
	if (genderWise) {
		handlers.gender = (row) => equals({ key: 'gender', system: 'patient' }, row.gender);
	}
	return handlers;
}
