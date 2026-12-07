<script lang="ts">
	import GenericTable from '../../components/GenericTable.svelte';
	import { maxStore } from '../../store/maxStore';
	import { t, locale, locales } from '../../store/languageStore';
	import { getDiagnosisHistologyTable } from '../../graphQl/gql-diagnosis';
	import { variantStore } from '../../store/variantStore';

	let sortingIndex = 5;

	let columns = [
		{ data: 'patID' , header: $t("PID"), tooltip: "Patienten-Identifikationsnummer" },
		{ data: 'tumorID', header: $t('TID'), tooltip: $t('tumorID') },
		{ data: 'ICDO_histologyCode', header: 'Code', tooltip: `<a target="_blank" href="https://www.dimdi.de/dynamic/de/klassifikationen/icd/icd-o-3/icd03rev2html/">${$t("histologyCodeLong")}</a>` },
		{ data: 'ICDO_histologyCodeText', header: 'Text', tooltip: $t('codeDescription') },
		{ data: 'ICDO_grading', header: $t('gradingShort'), tooltip: $t('grading') },
		{ data: 'ICDO_source', header: $t('sourceShort'), tooltip: $t('source') },
		{ data: 'ICDO_histologyDate', header: $t('date'), tooltip: $t('histologyDate'), date: true, className: 'histology-date', headerClass: 'histology-date' },
		{ data: 'ICDO_Nb', header: 'N(b)', tooltip: $t('positiveLymphNodes'), ovis: false, ccp: true },
		{ data: 'ICDO_Nu', header: 'N(u)', tooltip: $t('examinedLymphNodes'), ovis: false, ccp: true },
		{ data: 'ICDO_sNb', header: 'sN(b)', tooltip: $t('positiveSentinelNodes'), ovis: false, ccp: true },
		{ data: 'ICDO_sNu', header: 'sN(u)', tooltip: $t('examinedSentinelNodes'), ovis: false, ccp: true },
		{ data: 'ICDO_mixedTumor', header: 'Mix', tooltip: $t('mixedTumor') },
		{ data: 'pathologyLocation', header: $t('pathologyLocationShort'), tooltip: $t('pathologyLocation'), ccp: false },
		{ data: 'pathologyInstitute', header: $t('pathologyInstituteShort'), tooltip: $t('pathologyInstitute'), ccp: false },
	];
	const columnWidths: Record<string, number> = {
		patID: 8, tumorID: 8, ICDO_histologyCode: 12, ICDO_histologyCodeText: 11,
		ICDO_grading: 7, ICDO_source: 8, ICDO_histologyDate: 22,
		ICDO_mixedTumor: 7, pathologyLocation: 7, pathologyInstitute: 10
	};
	$: tableColumns = columns.map(column => ({
		...column,
		headerTooltip: column.data === 'ICDO_histologyCode' ? $t('histologyCodeLong') : column.tooltip,
		width: !$variantStore.isCCP && columnWidths[column.data] ? `${columnWidths[column.data]}%` : undefined
	}));

	let maximizeDiagnosisHistologyTable: boolean;
	maxStore.subscribe((value: any) => {
		({ maximizeDiagnosisHistologyTable } = value);
	});

	function handleMaximized(event: any) {
		maximizeDiagnosisHistologyTable = event.detail.headlineMaximize;
		maxStore.update((storeValues) => {
			storeValues.maximizeDiagnosisHistologyTable = !storeValues.maximizeDiagnosisHistologyTable;
			return storeValues; // Return the updated values
		});
	}
</script>

<GenericTable
	columns={tableColumns}
	collection="histology"
	getTableData={getDiagnosisHistologyTable}
	sortingIndex={sortingIndex}
	tableIdName={"diagnosisHistologyTable"}
	headlineTitle={$t("histologyDetails")}
	loadingActive={true}
	maxStoreValue={maximizeDiagnosisHistologyTable}
	on:maximized={handleMaximized}
/>
