<script lang="ts">
	import GenericTable from '../../components/GenericTable.svelte';
	import { maxStore } from '../../store/maxStore';
	import { t, locale } from '../../store/languageStore';
	import { getDnpmRecommendations } from '../../graphQl/gql-dnpm';
	import { labels, recommendationFilter } from './model';
	import { tumorboardColumns } from '../tumorboard/columns';

	let failed = false;
	let retry = 0;
	const columnWidths = [7, 7, 14, 7, 12, 15, 13, 11, 14];
	$: text = labels[$locale === 'de' ? 'de' : 'en'];
	$: columns = [
		...tumorboardColumns($t).slice(0, 2),
		{ data: 'dnpmOccurrenceDate', header: text.recommendationDate, date: true },
		{ data: 'priority', header: text.priority },
		{ data: 'recommendationCategory', header: text.category },
		{ data: 'substances', header: text.recommendedSubstances },
		{ data: 'studyRecommendations', header: text.recommendedStudies },
		{ data: 'latestCostCoverageStatus', header: text.costCoverage },
		{
			data: 'latestCostCoverageDate',
			header: text.costCoverageDate,
			tooltip: text.costCoverageDateTooltip,
			date: true
		}
	].map((column, index) => ({
		...column,
		width: `${columnWidths[index]}%`,
		header:
			column.data === 'priority'
				? 'Prio.'
				: column.data === 'studyRecommendations'
				? $locale === 'de'
					? 'Studien'
					: 'Studies'
				: column.data === 'latestCostCoverageStatus'
				? $locale === 'de'
					? 'Kosten'
					: 'Coverage'
				: column.header,
		tooltip: column.tooltip ?? column.header,
		headerTooltip: column.tooltip ?? column.header
	}));
</script>

{#if failed}
	<div role="alert" class="load-error">
		{text.error}
		<button
			on:click={() => {
				failed = false;
				retry += 1;
			}}>{text.retry}</button
		>
	</div>
{/if}
{#key $locale + ':' + retry}
	<GenericTable
		collection="dnpm"
		fixedFilter={recommendationFilter}
		{columns}
		getTableData={getDnpmRecommendations}
		sortingIndex={2}
		tableIdName="dnpmRecommendationTable"
		headlineTitle={text.recommendationsTitle}
		headlineDescription={text.recommendationsDescription}
		loadingActive={true}
		maxStoreValue={$maxStore.maximizeDnpmRecommendationTable}
		onLoadError={() => {
			failed = true;
		}}
		on:maximized={(event) =>
			maxStore.update((values) => ({
				...values,
				maximizeDnpmRecommendationTable: event.detail.maxStoreValue
			}))}
	/>
{/key}

<style>
	.load-error {
		padding: 8px;
		color: #a32424;
	}
</style>
