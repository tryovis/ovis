<script lang="ts">
	import { tick } from 'svelte';
	import GenericTable from '../../components/GenericTable.svelte';
	import { maxStore } from '../../store/maxStore';
	import { t, locale } from '../../store/languageStore';
	import { getDnpmRecommendations } from '../../graphQl/gql-dnpm';
	import { labels, recommendationFilter } from './model';
	import { tumorboardColumns } from '../tumorboard/columns';

	let failed = false;
	let retry = 0;
	let selected: Record<string, any> | null = null;
	let dialog: HTMLDialogElement;
	$: text = labels[$locale === 'de' ? 'de' : 'en'];
	$: columns = [
		...tumorboardColumns($t).slice(0, 2),
		{ data: 'dnpmOccurrenceDate', header: text.recommendationDate, date: true },
		{ data: 'priority', header: text.priority },
		{ data: 'recommendationCategory', header: text.category },
		{ data: 'substances', header: text.recommendedSubstances },
		{ data: 'studyRecommendations', header: text.recommendedStudies },
		{ data: 'latestCostCoverageStatus', header: text.costCoverage },
		{ data: 'latestCostCoverageDate', header: text.costCoverageDate, date: true },
		{
			data: 'followUpCount',
			header: text.followUps,
			action: { label: text.showHistory, onSelect: showHistory }
		}
	].map((column) => ({ ...column, tooltip: column.header, headerTooltip: column.header }));

	async function showHistory(row: Record<string, any>) {
		selected = row;
		await tick();
		if (!dialog.open) dialog.showModal();
	}
	function date(value: number | null | undefined) {
		return value == null ? '–' : new Date(value).toLocaleDateString('de-DE', { timeZone: 'UTC' });
	}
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

<dialog
	bind:this={dialog}
	aria-labelledby="dnpm-history-title"
	on:close={() => {
		selected = null;
	}}
>
	<header>
		<h2 id="dnpm-history-title">DNPM · {text.followUps}</h2>
		<button on:click={() => dialog.close()}>{text.close}</button>
	</header>
	{#if selected}
		<p>
			PID: {selected.patID ?? '–'} · TID: {selected.tumorID ?? '–'} · {text.recommendationDate}: {selected.dnpmOccurrenceDate ??
				'–'} · {text.priority}: {selected.priority ?? '–'}
		</p>
		<dl class="recommendation-context">
			<dt>{text.recommendedSubstances}</dt>
			<dd>{selected.substances || '–'}</dd>
			<dt>{text.recommendedStudies}</dt>
			<dd>{selected.studyRecommendations || '–'}</dd>
		</dl>
		{#if selected.costCoverageConflict}<p role="alert">{text.conflictingStatus}</p>{/if}
		{#each selected.followUps ?? [] as followUp}
			<details open>
				<summary
					>{text.followUpDate}: {date(followUp.dnpmOccurrenceDate)} · {followUp.costCoverageStatus ||
						'–'}</summary
				>
				<dl>
					<dt>{text.application}</dt>
					<dd>{followUp.costCoverageApplication || '–'}</dd>
					<dt>{text.costCoverage}</dt>
					<dd>{followUp.costCoverageStatus || '–'}</dd>
					<dt>{text.requestDate}</dt>
					<dd>{date(followUp.costCoverageRequestDate)}</dd>
					<dt>{text.decisionDate}</dt>
					<dd>{date(followUp.costCoverageDecisionDate)}</dd>
					<dt>{text.rejectionReason}</dt>
					<dd>
						{[followUp.costCoverageReason, followUp.costCoverageReasonNote]
							.filter(Boolean)
							.join(' · ') || '–'}
					</dd>
					<dt>{text.requestStage}</dt>
					<dd>{followUp.costCoverageStage || '–'}</dd>
					<dt>{text.implementation}</dt>
					<dd>{followUp.implementation || '–'}</dd>
					<dt>{text.implementationReason}</dt>
					<dd>{followUp.implementationReason || '–'}</dd>
					<dt>{text.therapyStatus}</dt>
					<dd>{followUp.status || '–'}</dd>
				</dl>
			</details>
		{:else}<p>{text.noFollowUps}</p>{/each}
	{/if}
</dialog>

<style>
	dialog {
		width: min(850px, 90vw);
		max-height: 85vh;
		overflow: auto;
		color: inherit;
		background: var(--box-background-color, white);
		border: 1px solid #888;
		border-radius: 8px;
		padding: 20px;
	}
	dialog::backdrop {
		background: #0007;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
	}
	h2 {
		margin: 0;
		font-size: 1.2rem;
	}
	dl {
		display: grid;
		grid-template-columns: minmax(130px, 1fr) 2fr;
		gap: 8px 16px;
	}
	dd {
		margin: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	details {
		border-top: 1px solid #9995;
		padding: 12px 0;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
	}
	button {
		font: inherit;
		cursor: pointer;
		padding: 4px 10px;
	}
	.load-error {
		padding: 8px;
		color: #a32424;
	}
	:global(.dark-mode) dialog {
		background: #252525;
		color: #eee;
	}
</style>
