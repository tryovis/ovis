<script lang="ts">
	import { onMount } from 'svelte';
	import { maxStore } from '../../store/maxStore';
	import TumorboardChart from './TumorboardChart.svelte';
	import TumorboardTable from './TumorboardTable.svelte';
	import TumorboardTimeChart from './TumorboardTimeChart.svelte';
	import TherapyHistoryTable from '../dnpm/TherapyHistoryTable.svelte';
	import RecommendationTable from '../dnpm/RecommendationTable.svelte';
	import { labels } from '../dnpm/model';
	import { locale } from '../../store/languageStore';

	export let extended = false;
	let selectedDnpmTable: 'recommendations' | 'therapyHistory' = 'recommendations';
	$: text = labels[$locale === 'de' ? 'de' : 'en'];
	$: upperMaximized = extended
		? $maxStore.maximizeDnpmTherapyHistoryTable
		: $maxStore.maximizeTumorboardTimeChart;

	onMount(() => {
		maxStore.update((values) => ({
			...values,
			maximizeTumorboardChart: false,
			maximizeTumorboardTable: false,
			maximizeDnpmTherapyHistoryTable: false,
			maximizeTumorboardTimeChart: false
		}));
	});
</script>

<div
	data-testid="tumorboard-overview"
	class:grid-container-tumorboard={!$maxStore.maximizeTumorboardChart &&
		!$maxStore.maximizeTumorboardTable &&
		!upperMaximized}
>
	{#if extended}
		<div
			class="therapy-history-table box_style box_level2"
			style="display: {!$maxStore.maximizeTumorboardChart && !$maxStore.maximizeTumorboardTable
				? 'block'
				: 'none'}"
		>
			<div class="dnpm-tabs navbar" role="group" aria-label="DNPM">
				<button
					class:active={selectedDnpmTable === 'recommendations'}
					aria-pressed={selectedDnpmTable === 'recommendations'}
					on:click={() => {
						selectedDnpmTable = 'recommendations';
					}}>{text.recommendationsTitle}</button
				>
				<button
					class:active={selectedDnpmTable === 'therapyHistory'}
					aria-pressed={selectedDnpmTable === 'therapyHistory'}
					on:click={() => {
						selectedDnpmTable = 'therapyHistory';
					}}>{text.therapyHistoryTitle}</button
				>
			</div>
			{#if selectedDnpmTable === 'recommendations'}
				<RecommendationTable />
			{:else}
				<TherapyHistoryTable />
			{/if}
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
	.dnpm-tabs {
		display: flex;
		gap: 6px;
		padding: 0 0 6px;
		border-bottom: 1px solid #8885;
	}
	.dnpm-tabs button {
		font: inherit;
		color: inherit;
		background: transparent;
		border: 1px solid transparent;
		border-radius: 4px;
		padding: 5px 10px;
		cursor: pointer;
	}
	.dnpm-tabs button.active {
		background: #8882;
		border-color: #8887;
		font-weight: 600;
	}
	.grid-container-tumorboard {
		display: grid;
		position: relative;
		height: 100%;
		grid-template-columns: 60% 40%;
		grid-template-rows: 50% 50%;
		grid-template-areas: 'bar-chart pie-chart' 'table-chart table-chart';
	}

	.bar-chart,
	.therapy-history-table {
		grid-area: bar-chart;
	}
	.therapy-history-table {
		min-width: 0;
		min-height: 0;
	}

	.pie-chart {
		grid-area: pie-chart;
	}

	.table-chart {
		grid-area: table-chart;
	}
</style>
