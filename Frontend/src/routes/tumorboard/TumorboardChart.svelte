<script lang="ts">
	import GenericCategoryChart from '../../components/GenericCategoryChart.svelte';
	import { maxStore } from '../../store/maxStore';
	import { t, locale } from '../../store/languageStore';
	import { configStore } from '../../store/configStore';
	import { labels, mtbChartOptions, mtbFilter } from '../dnpm/model';

	export let extended = false;
	$: prefix = extended ? 'ExtendedMtbChart' : 'TumorboardChart';
	$: title = extended
		? labels[$locale === 'de' ? 'de' : 'en'].categoryTitle
		: $t('tumorboardChartTitle');
	$: dropdownObject = extended
		? mtbChartOptions($t, $locale)
		: [
				{ label: $t('type'), value: 'type' },
				{ label: $t('presentationMode'), value: 'presentationMode' },
				{ label: $t('prePost'), value: 'praepost' },
				{ label: $t('internalExternal'), value: 'tbInternal' },
				{ label: $t('recommendation'), value: 'recommendation' }
		  ];
	$: selectedDropdown =
		extended &&
		!dropdownObject.some((option) => option.value === $configStore[prefix + 'InitialDropdown'])
			? 'dnpmMvConsentStatus'
			: $configStore[prefix + 'InitialDropdown'];

	function setConfig(key: string, value: unknown) {
		configStore.update((values) => ({ ...values, [prefix + key]: value }));
	}
	function handleMaximized() {
		maxStore.update((values) => ({
			...values,
			maximizeTumorboardChart: !values.maximizeTumorboardChart
		}));
	}
</script>

<GenericCategoryChart
	aspectRatioMin={2}
	collection="tumorBoard"
	fixedFilter={extended ? mtbFilter : null}
	{dropdownObject}
	headlineTitle={title}
	headlineTooltip={'<p><b>' + title + '</b><hr></p>' + $t('tooltip_GenericChart')}
	initialDropdownValue={selectedDropdown}
	legendPosition={extended ? 'bottom' : 'right'}
	maxStoreValue={$maxStore.maximizeTumorboardChart}
	showChartStoreValue={$configStore[prefix + 'ShowChart']}
	showTop5StoreValue={$configStore[prefix + 'ShowTop5']}
	showNullStoreValue={$configStore[prefix + 'ShowNull']}
	showLogarithmStoreValue={$configStore[prefix + 'ShowLogarithm']}
	tableShownRowsMin={7}
	on:maximized={handleMaximized}
	on:chartToggled={(event) => setConfig('ShowChart', event.detail.showChartStoreValue)}
	on:top5Toggled={(event) => setConfig('ShowTop5', event.detail.showTop5StoreValue)}
	on:nullToggled={(event) => setConfig('ShowNull', event.detail.showNullStoreValue)}
	on:logarithmToggled={(event) => setConfig('ShowLogarithm', event.detail.showLogarithmStoreValue)}
	on:changedGenericChartDropdown={(event) =>
		setConfig('InitialDropdown', event.detail.initialDropdownValue)}
/>
