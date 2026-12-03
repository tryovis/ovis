<script lang="ts">
	import { env } from '$env/dynamic/public';
	import { tumorboardColumns } from './columns';
	import GenericTable from '../../components/GenericTable.svelte';
	import { maxStore } from '../../store/maxStore';
	import { t, locale } from '../../store/languageStore';
	import { getTumorboardTable } from '../../graphQl/gql-tumorboard';
	import { getDnpmOverview } from '../../graphQl/gql-dnpm';
	import { labels, overviewColumns, mtbFilter } from '../dnpm/model';
	import { wuerzburgTBExtension, wuerzburgTumorboardFields } from '../../config/tumorboard';

	export let extended = false;
	let failed = false;
	let retry = 0;
	const importEnabled = env.PUBLIC_DNPM_ENABLED?.trim().toLowerCase() === 'true';
	$: text = labels[$locale === 'de' ? 'de' : 'en'];
	$: description = extended
		? [text.legend, text.context, ...(!importEnabled ? [text.disabled] : [])].join('<br>')
		: '';

	$: columns = extended
		? overviewColumns($t, $locale)
		: [
				...tumorboardColumns($t),
				...(wuerzburgTBExtension
					? wuerzburgTumorboardFields.map((field) => ({
							data: field,
							header: $t(field),
							tooltip: $t(field),
							ccp: false
					  }))
					: [])
		  ];

	function handleMaximized(event: any) {
		maxStore.update((values) => ({
			...values,
			maximizeTumorboardTable: event.detail.maxStoreValue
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
{#key extended + ':' + $locale + ':' + retry}
	<GenericTable
		collection="tumorBoard"
		fixedFilter={extended ? mtbFilter : null}
		{columns}
		getTableData={extended ? getDnpmOverview : getTumorboardTable}
		sortingIndex={extended ? 4 : 2}
		tableIdName={extended ? 'dnpmOverviewTable' : 'tumorboardOverviewTable'}
		headlineTitle={$t(extended ? 'extendedMtbInformation' : 'tumorboardDetails')}
		headlineDescription={description}
		loadingActive={true}
		maxStoreValue={$maxStore.maximizeTumorboardTable}
		onLoadError={extended
			? () => {
					failed = true;
			  }
			: undefined}
		on:maximized={handleMaximized}
	/>
{/key}

<style>
	:global(#generic_dnpmOverviewTable thead tr:first-child th.dnpm-schema-missing) {
		color: #b42318 !important;
	}
	:global(.dark-mode #generic_dnpmOverviewTable thead tr:first-child th.dnpm-schema-missing) {
		color: #ffaaaa !important;
	}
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
