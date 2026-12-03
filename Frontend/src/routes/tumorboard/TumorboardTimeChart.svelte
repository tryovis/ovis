<script lang="ts">
	import GenericTimeChart from '../../components/GenericTimeChart.svelte';
	import { maxStore } from '../../store/maxStore';
	import { t, locale } from '../../store/languageStore';
	import { configStore } from '../../store/configStore';
	import { labels, mtbChartOptions, mtbFilter } from '../dnpm/model';

	export let extended = false;
	$: prefix = extended ? 'ExtendedMtbTimeChart' : 'TumorboardTimeChart';
	$: dropdownObject = extended
		? [{ label: $t('type'), value: 'type' }, ...mtbChartOptions($t, $locale)]
		: [{ label: $t('type'), value: 'type' }];
	$: selectedDropdown =
		extended && !dropdownObject.some((option) => option.value === $configStore[prefix + 'Dropdown'])
			? 'type'
			: $configStore[prefix + 'Dropdown'];
	$: title = extended
		? labels[$locale === 'de' ? 'de' : 'en'].timeTitle
		: $t('timeChartTitleTumorboard');

	function setConfig(key: string, value: unknown) {
		configStore.update((values) => ({ ...values, [prefix + key]: value }));
	}
	function handleMaximized() {
		maxStore.update((values) => ({
			...values,
			maximizeTumorboardTimeChart: !values.maximizeTumorboardTimeChart
		}));
	}
</script>

<GenericTimeChart
	aspectRatioMin={3.5}
	{dropdownObject}
	initialDropdownValue={selectedDropdown}
	initialTimeUnit={$configStore[prefix + 'TimeUnit']}
	initialDatediff={$configStore[prefix + 'Datediff']}
	initialMedian={$configStore[prefix + 'Median']}
	selectedEventType={$configStore[prefix + 'Event']}
	headlineTitle={title}
	maxStoreValue={$maxStore.maximizeTumorboardTimeChart}
	showLogarithmStoreValue={$configStore[prefix + 'ShowLogarithm']}
	collection="tumorBoard"
	fixedFilter={extended ? mtbFilter : null}
	on:maximized={handleMaximized}
	on:logarithmToggled={(event) => setConfig('ShowLogarithm', event.detail.showLogarithmStoreValue)}
	on:changedTimeUnit={(event) => {
		setConfig('TimeUnit', event.detail.initialTimeUnit);
		setConfig('Datediff', event.detail.initialDatediff);
	}}
	on:changedMedian={(event) =>
		setConfig(
			'Median',
			event.detail.selectedDimensionType === $t('indicatorActivated')
				? 'indicatorActivated'
				: 'indicatorDeactivated'
		)}
	on:changedEvent={(event) => setConfig('Event', event.detail.selectedEventType)}
	on:changedDropdown={(event) => setConfig('Dropdown', event.detail.initialDropdownValue)}
/>
