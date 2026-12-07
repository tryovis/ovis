<script lang="ts">
	import { onMount } from 'svelte';
	import { maxStore } from '../../store/maxStore';
	import TumorboardChart from './TumorboardChart.svelte';
	import TumorboardTable from './TumorboardTable.svelte';
	import TumorboardTimeChart from './TumorboardTimeChart.svelte';
	import TherapyHistoryTable from '../dnpm/TherapyHistoryTable.svelte';
	import RecommendationTable from '../dnpm/RecommendationTable.svelte';

	export let extended = false;
	$: upperMaximized = extended
		? $maxStore.maximizeDnpmTherapyHistoryTable || $maxStore.maximizeDnpmRecommendationTable
		: $maxStore.maximizeTumorboardTimeChart;

	onMount(() => {
		maxStore.update((values) => ({
			...values,
			maximizeTumorboardChart: false,
			maximizeTumorboardTable: false,
			maximizeDnpmTherapyHistoryTable: false,
			maximizeDnpmRecommendationTable: false,
			maximizeTumorboardTimeChart: false
		}));
	});
</script>

<div
	data-testid="tumorboard-overview"
	class:extended
	class:grid-container-tumorboard={!$maxStore.maximizeTumorboardChart &&
		!$maxStore.maximizeTumorboardTable &&
		!upperMaximized}
>
	{#if extended}
		<div
			class="dnpm-tables"
			class:maximized={upperMaximized}
			style="display: {!$maxStore.maximizeTumorboardChart && !$maxStore.maximizeTumorboardTable
				? 'grid'
				: 'none'}"
		>
			<div
				class="box_style box_level2"
				style="display: {!$maxStore.maximizeDnpmTherapyHistoryTable ? 'block' : 'none'}"
			>
				<RecommendationTable />
			</div>
			<div
				class="box_style box_level2"
				style="display: {!$maxStore.maximizeDnpmRecommendationTable ? 'block' : 'none'}"
			>
				<TherapyHistoryTable />
			</div>
		</div>
	{:else}
		<div
			class="bar-chart box_style box_level2"
			style="display: {!$maxStore.maximizeTumorboardChart && !$maxStore.maximizeTumorboardTable
				? 'block'
				: 'none'}"
		>
			<TumorboardTimeChart {extended} />
		</div>
	{/if}
	<div
		class="pie-chart box_style box_level2"
		style="display: {!$maxStore.maximizeTumorboardTable && !upperMaximized ? 'block' : 'none'}"
	>
		<TumorboardChart {extended} />
	</div>
	<div
		class="table-chart box_style box_level2"
		style="display: {!$maxStore.maximizeTumorboardChart && !upperMaximized ? 'block' : 'none'}"
	>
		<TumorboardTable {extended} />
	</div>
</div>

<style>
	.dnpm-tables {
		grid-area: bar-chart;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		min-width: 0;
		min-height: 0;
	}
	.dnpm-tables > div {
		min-width: 0;
		min-height: 0;
	}
	.dnpm-tables.maximized {
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
	}
	@media (max-width: 1100px) {
		.dnpm-tables:not(.maximized) {
			grid-template-columns: minmax(0, 1fr);
			overflow: auto;
		}
	}
	.grid-container-tumorboard {
		display: grid;
		position: relative;
		height: 100%;
		grid-template-columns: 60% 40%;
		grid-template-rows: 50% 50%;
		grid-template-areas: 'bar-chart pie-chart' 'table-chart table-chart';
	}
	.grid-container-tumorboard.extended {
		grid-template-columns: minmax(0, 3fr) minmax(0, 1fr);
	}
	.extended .pie-chart {
		min-width: 0;
		min-height: 0;
	}
	.extended .pie-chart :global(.headline-row) {
		flex-wrap: wrap;
	}
	.extended .pie-chart :global(.headline-title-container) {
		flex-basis: 100%;
	}
	.extended .pie-chart :global(.dropdown) {
		width: 100%;
		margin-right: 0;
	}
	.extended .pie-chart :global(select) {
		min-width: 0;
		max-width: 100%;
	}
	.dnpm-tables :global(table.dataTable) {
		/* DataTables writes a pixel width on draw; keep resize independent of row count. */
		width: 100% !important;
		table-layout: fixed;
	}
	.dnpm-tables :global(table.dataTable thead th) {
		padding: 6px 12px 6px 4px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.dnpm-tables :global(table.dataTable tbody td) {
		padding: 6px 4px;
	}
	.dnpm-tables :global(table.dataTable thead th.sorting::before),
	.dnpm-tables :global(table.dataTable thead th.sorting::after) {
		right: 2px;
	}

	.bar-chart {
		grid-area: bar-chart;
	}

	.pie-chart {
		grid-area: pie-chart;
	}

	.table-chart {
		grid-area: table-chart;
	}
</style>
