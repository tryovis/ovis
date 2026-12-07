<script lang="ts">
	import DiagnosisBarChart from './DiagnosisBarChart.svelte';
	import DiagnosisDiagnosticTable from './DiagnosisDiagnosticTable.svelte';
	import DiagnosisHistologyTable from './DiagnosisHistologyTable.svelte';
	import DiagnosisBodymap from './DiagnosisBodymap.svelte';
	import { maxStore } from '../../store/maxStore';
	import { onMount } from 'svelte';
	import { variantStore } from '../../store/variantStore.js';

	let isCCP: boolean;
	variantStore.subscribe((value: any) => {
		({ isCCP } = value);
	});
	
    // Access the store variables
    let maximizeDiagnosisBarChart: boolean;
    let maximizeDiagnosisBodymap: boolean;
    let maximizeDiagnosisDiagnosticTable: boolean;
    let maximizeDiagnosisHistologyTable: boolean;

	maxStore.subscribe((value: any) => {
        ({ maximizeDiagnosisBarChart, maximizeDiagnosisBodymap, maximizeDiagnosisDiagnosticTable, maximizeDiagnosisHistologyTable } = value);
    });

	        //Bei betreten der Seite alle Maximierungen zurücksetzen
	onMount(async () => {
		maxStore.update((storeValues) => {
          storeValues.maximizeDiagnosisBarChart = false;
          storeValues.maximizeDiagnosisBodymap = false;
          storeValues.maximizeDiagnosisDiagnosticTable = false;
          storeValues.maximizeDiagnosisHistologyTable = false;
          return storeValues; 
        });
       });
</script>


<div class:diagnosis-standard={!isCCP} class:grid-container-diagnosis-page="{!isCCP && !maximizeDiagnosisBarChart && !maximizeDiagnosisBodymap && !maximizeDiagnosisDiagnosticTable && !maximizeDiagnosisHistologyTable }" class:grid-container-diagnosis-page-ccp="{isCCP && !maximizeDiagnosisBarChart && !maximizeDiagnosisBodymap && !maximizeDiagnosisDiagnosticTable && !maximizeDiagnosisHistologyTable}">


	<div class="diagnosis-bar-control-panel box_style box_level2" style="display: {!maximizeDiagnosisBodymap && !maximizeDiagnosisDiagnosticTable && !maximizeDiagnosisHistologyTable  ? 'block' : 'none'}">
		<DiagnosisBarChart />
	</div>
	<div class="bodymap box_style box_level2" style="display: {!maximizeDiagnosisBarChart && !maximizeDiagnosisDiagnosticTable && !maximizeDiagnosisHistologyTable  ? 'block' : 'none'}">
		<DiagnosisBodymap />
	</div>
	<div class="histology-table box_style box_level2" style="display: {!maximizeDiagnosisBarChart && !maximizeDiagnosisBodymap && !maximizeDiagnosisDiagnosticTable   ? 'block' : 'none'}">
		<DiagnosisHistologyTable />
	</div>
	{#if !isCCP}
	<div class="diagnostic-table box_style box_level2" style="display: {!maximizeDiagnosisBarChart && !maximizeDiagnosisBodymap && !maximizeDiagnosisHistologyTable  ? 'block' : 'none'}">
		<DiagnosisDiagnosticTable />
	</div>
	{/if}
</div>

<style>
	.grid-container-diagnosis-page {
		overflow: hidden;
		min-width: 0;
		min-height: 0;
		display: grid;
		position: relative;
		height: 100%;
		grid-template-columns: 36% 24% 39%;
		grid-template-rows: minmax(0, 55fr) minmax(0, 45fr);
		grid-template-areas:
			'diagnosis-bar-control-panel diagnosis-bar-control-panel bodymap'
			'histology-table diagnostic-table bodymap';
	}

	.grid-container-diagnosis-page-ccp {
		overflow: hidden;
		min-width: 0;
		min-height: 0;
			display: grid;
			position: relative;
			height: 100%;
			grid-template-columns: 60% 39%;
			grid-template-rows: minmax(0, 55fr) minmax(0, 45fr);
			grid-template-areas:
				'diagnosis-bar-control-panel  bodymap'
				'histology-table bodymap';
	}

	.diagnosis-bar-control-panel {
		grid-area: diagnosis-bar-control-panel;
	}

	.bodymap {
		grid-area: bodymap;		
		
	}

	.histology-table {
		grid-area: histology-table;
	}
	.histology-table :global(th.histology-date),
	.histology-table :global(td.histology-date) {
		min-width: 10ch;
		white-space: nowrap;
		padding-left: 4px;
		padding-right: 8px;
	}
	.diagnosis-standard :global(.histology-table table.dataTable),
	.diagnosis-standard :global(.diagnostic-table table.dataTable) {
		width: 100% !important;
		table-layout: fixed;
	}
	.diagnosis-standard .histology-table,
	.diagnosis-standard .diagnostic-table {
		container-type: inline-size;
	}
	.diagnosis-standard :global(.histology-table table.dataTable) {
		font-size: clamp(10px, 2.3cqw, 13px);
	}
	.diagnosis-standard :global(.diagnostic-table table.dataTable) {
		font-size: clamp(10px, 3.3cqw, 13px);
	}
	.diagnosis-standard :global(.dataTables_paginate) {
		white-space: normal;
	}
	.diagnosis-standard :global(.histology-table table.dataTable th),
	.diagnosis-standard :global(.diagnostic-table table.dataTable th) {
		padding: 6px 12px 6px 4px;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.diagnosis-standard :global(.histology-table table.dataTable td:not(.histology-date)),
	.diagnosis-standard :global(.diagnostic-table table.dataTable td) {
		padding: 6px 4px;
	}
	.diagnosis-standard :global(table.dataTable th.sorting::before),
	.diagnosis-standard :global(table.dataTable th.sorting::after) {
		right: 2px;
	}
	.diagnostic-table {
		grid-area: diagnostic-table;
	}

    .diagnosis-bar-control-panel,
    .bodymap,
    .histology-table,
    .diagnostic-table {
        min-width: 0;
        min-height: 0;
    }

</style>
