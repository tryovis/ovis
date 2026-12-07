<script lang="ts">
	import GenericTable from '../../components/GenericTable.svelte';
	import { maxStore } from '../../store/maxStore';
	import { t, locale } from '../../store/languageStore';
	import { getDnpmTherapyHistory } from '../../graphQl/gql-dnpm';
	import { labels, therapyHistoryColumns, therapyHistoryFilter } from './model';

	let failed = false;
	let retry = 0;
	$: text = labels[$locale === 'de' ? 'de' : 'en'];
	const columnWidths = [10, 10, 9, 23, 23, 25];
	$: columns = therapyHistoryColumns($t, $locale).map((column, index) => ({
		...column,
		width: `${columnWidths[index]}%`
	}));

	function handleMaximized(event: any) {
		maxStore.update((values) => ({
			...values,
			maximizeDnpmTherapyHistoryTable: event.detail.maxStoreValue
		}));
	}
</script>

{#if failed}
	<div class="load-error" role="alert">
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
		fixedFilter={therapyHistoryFilter}
		{columns}
		getTableData={getDnpmTherapyHistory}
		sortingIndex={3}
		tableIdName="dnpmTherapyHistoryTable"
		headlineTitle={text.therapyHistoryTitle}
		headlineDescription={text.therapyHistoryDescription}
		loadingActive={true}
		maxStoreValue={$maxStore.maximizeDnpmTherapyHistoryTable}
		onLoadError={() => {
			failed = true;
		}}
		on:maximized={handleMaximized}
	/>
{/key}

<style>
	.load-error {
		padding: 10px;
		background: #fff0f1;
		border: 1px solid #bc2938;
		color: #7d1723;
		font-size: 12px;
		display: flex;
		gap: 12px;
		align-items: center;
	}
	.load-error button {
		background: transparent;
		color: inherit;
		border: 1px solid currentColor;
		cursor: pointer;
		padding: 5px 10px;
	}
</style>
