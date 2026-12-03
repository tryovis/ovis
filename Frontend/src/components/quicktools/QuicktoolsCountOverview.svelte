<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { getQuicktoolsCountOverview } from '../../graphQl/gql-quicktools';
	import { t, locale, locales } from "../../store/languageStore";
	import type { LensDataPasser } from "@samply/lens";
	import {addUserFilter} from '../../components/UserFilter'
	import { iconPath } from '$lib/path-utils';
	import { subscribeFilterRefresh } from '../../store/reloadStore';
	import { filterActiveStore } from '../../store/filterActiveStore.js';

	let dataPasser: LensDataPasser;
	let unsubscribeFilterRefresh: (() => void) | undefined;
	let filterActive = true;
	const unsubscribeFilterActive = filterActiveStore.subscribe((value) => {
		filterActive = value.filterActive;
	});
	let requestGeneration = 0;

	$: countObject = { patient: 0, diagnosis: 0, therapy: 0, progress: 0 };

	async function loadCounts() {
		const generation = ++requestGeneration;
		let filter = JSON.stringify(
			filterActive ? dataPasser.getAstAPI() : { operand: 'OR', children: [] }
		);
		filter = JSON.stringify(await addUserFilter(JSON.parse(filter)));
		
		const res = await getQuicktoolsCountOverview(filter);
		if (generation !== requestGeneration) return;

		countObject = Array.isArray(res)
			? res.reduce((acc: any, it: { count: number, collection: string } | null) => {
				if (it?.collection) acc[it.collection] = it.count;
				return acc;
			}, { patient: 0, diagnosis: 0, therapy: 0, progress: 0 })
			: { patient: 0, diagnosis: 0, therapy: 0, progress: 0 };
	}

	onMount(async () => {
		await import("@samply/lens");
		await loadCounts();
		unsubscribeFilterRefresh = subscribeFilterRefresh(loadCounts);
	});

	onDestroy(() => {
		requestGeneration += 1;
		unsubscribeFilterActive();
		unsubscribeFilterRefresh?.();
	});


	const patientenIcon = iconPath('patient-cohort.png');
	const tumoreIcon = iconPath('diagnosis.png');
	const therapienIcon = iconPath('physiotherapy.png');
	const progressIcon = iconPath('progress.png');

</script>
<lens-data-passer bind:this={dataPasser} />
<div class="box_style box_level3">
	<div class="grid-container-count">
		<div class="patient-count">
			<img src={patientenIcon} alt="info" class="menuebar-icon" />
			<span class="count-label">{$t("patient")}</span>
			<span class="counts">{countObject.patient}</span>
		</div>
		<div class="tumor-count">
			<img src={tumoreIcon} alt="info" class="menuebar-icon" />
			<span class="count-label">{$t("tumors")}</span>
			<span class="counts">{countObject.diagnosis}</span>
		</div>
		<div class="therapy-count">
			<img src={therapienIcon} alt="info" class="menuebar-icon" />
			<span class="count-label">Therap.</span><span class="counts">{countObject.therapy}</span>
		</div>
		<div class="progress-count">
			<img src={progressIcon} alt="info" class="menuebar-icon" />
			<span class="count-label">{$t("QuicktoolsCountOverview.progress")}</span>
			<span class="counts">{countObject.progress}</span>
		</div>
	</div>
</div>

<style>
	.counts {
		margin-right: 3px;
		font-variant-numeric: tabular-nums;
	}
	.grid-container-count {
		display: grid;
		position: relative;
		overflow: hidden;
		grid-area: grid-container-quicktools;
		grid-template-columns: 50% 50%;
		grid-template-rows: 50% 50%;
		grid-template-areas:
			'patient-count tumor-count'
			'therapy-count progress-count';
	}
	.patient-count {
		grid-area: patient-count;
	}
	.tumor-count {
		grid-area: tumor-count;
	}
	.therapy-count {
		grid-area: therapy-count;
	}
	.progress-count {
		grid-area: progress-count;
	}

	.patient-count,
	.tumor-count,
	.therapy-count,
	.progress-count {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		column-gap: 3px;
		min-width: 0;
		white-space: nowrap;
	}

	.count-label {
		min-width: 0;
	}

	@container ovis-layout (max-width: 1650px) {
		.grid-container-count {
			font-size: 12px;
		}
	}
</style>
