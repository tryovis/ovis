import {
	getNavigationAvailability,
	type NavigationConfig
} from '../../config/navigation-availability';
import { datasets, type Dataset } from './model';

// The Onkostar additions are not part of the CCP interface, including discovered
// fields in the configurable export catalogue.
const onkostarOnlyFields: Record<string, readonly string[]> = {
	diagnosis: ['internal', 'organizationalUnit'],
	histology: ['pathologyLocation', 'pathologyInstitute'],
	tumorBoard: [
		'originalRecommendation', 'organizationalUnit', 'referrer',
		'humanGeneticConsultation', 'pathologyReport', 'therapyProposals',
		'rationaleTherapyRecommendation', 'molecularAnalysis', 'nctMaster',
		'targetabilityAndTargeting', 'freeTextsAndRemarks', 'molecularCounseling'
	]
};

/** A dataset follows the page or navigation group that presents its records. */
export function getAvailableExportDatasets(
	config: NavigationConfig,
	isCCP: boolean,
	catalog: readonly Dataset[] = datasets,
	hasBioMaterialData = true
): Dataset[] {
	const navigation = getNavigationAvailability(config, isCCP, hasBioMaterialData);
	if (!navigation.export) return [];
	const enabled: Record<string, boolean> = {
		patient: navigation['patient-cohort'] || navigation['patient-single'],
		diagnosis: navigation.diagnosis,
		diagnostic: navigation.diagnosis,
		histology: navigation.diagnosis,
		tnm: navigation.tnm,
		metastasis: navigation.tnm,
		therapy: navigation['therapy-general'],
		radiation: navigation['therapy-radiation'],
		progress: navigation.progress,
		tumorBoard: navigation.tumorboard,
		dnpm: navigation.dnpm,
		consultation: navigation.consultation,
		status: navigation.status,
		molecularMarker: navigation.molecular,
		bioMaterial: navigation['bio-material'],
		studyPatient: navigation.study,
		study: navigation.study,
		kaplanMeier: navigation.survival,
		followUp: navigation.survival,
		supplementary: navigation.supplementary
	};
	return catalog.filter((dataset) => enabled[dataset.id]).map((dataset) =>
		isCCP ? {
			...dataset,
			fields: dataset.fields.filter((field) =>
				!onkostarOnlyFields[dataset.id]?.includes(field.id) &&
				!(dataset.id === 'tumorBoard' && field.id.startsWith('dnpm'))
			)
		} : dataset
	);
}
