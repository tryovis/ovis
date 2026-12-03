<script lang="ts">
	// @ts-nocheck
	import { Chart, registerables } from 'chart.js';
	import { filterPieLegend } from '$lib/chartLegendFilter';
	import type { ChartConfiguration } from 'chart.js';
	import { onDestroy, onMount } from 'svelte';
	import { getPatientCohortGenderChart } from '../../graphQl/gql-patient-cohort';
	import Headline from '../../components/Headline.svelte';
	import { createTable, changeRowCount } from '../../tableBuilder';
	import { maxStore } from '../../store/maxStore';
	import { userStore } from '../../store/userStore';
	import { get } from 'svelte/store';
	import { t } from '../../store/languageStore';
	import { variantStore } from '../../store/variantStore.js';
	import type { LensDataPasser } from '@samply/lens';
	import { configStore } from '../../store/configStore'; // ConfigStore importieren
	import { reloadOnly, subscribeFilterRefresh } from '../../store/reloadStore';
	import { addChartQueryItem } from '../../tableFilterItems';
	import { copyFilterValue } from '$lib/copy-filter-value';
	import { filterActiveStore } from '../../store/filterActiveStore.js';
	import { addUserFilter } from '../../components/UserFilter';
	import type { AggregatedValue } from '../../types/query';
	import { usesMobileLandscapeLayout } from '$lib/responsiveChartSizing';

	const translate = (key: string): string => get(t)(key);

	let filterActive = true;

	// Abonnieren des filterActiveStore und den Wert aktualisieren
	filterActiveStore.subscribe((value) => {
		filterActive = value.filterActive; // Hier den Wert direkt zuweisen
	});

	let showChart: boolean;
	let showLogarithm: boolean;
	configStore.subscribe((value: {
		patientCohortGenderChartShowChart: boolean;
		patientCohortGenderChartShowLogarithm: boolean;
	}) => {
		showChart = value.patientCohortGenderChartShowChart; // Initialisierung der `showChart`-Variable
		showLogarithm = value.patientCohortGenderChartShowLogarithm; // Initialisierung der `showLogarithm`-Variable
	});

	let isCCP: boolean;
	variantStore.subscribe((value: { isCCP: boolean }) => {
		({ isCCP } = value);
	});

	let dataPasser: LensDataPasser;
	let unsubscribeFilterRefresh: (() => void) | undefined;
	let requestGeneration = 0;

	let colorPalette: string[];

	userStore.subscribe((value: { colorPalette: string[] }) => {
		({ colorPalette } = value);
	});

	let aspectRatio = 1.8;

	function shouldFillContainer(): boolean {
		return !maximizePatientCohortGenderChart;
	}

	function chartAspectRatio(): number {
		return usesMobileLandscapeLayout() && !maximizePatientCohortGenderChart ? 2.25 : aspectRatio;
	}

	// Access the store variables
	let maximizePatientCohortGenderChart: boolean;
	maxStore.subscribe((value: { maximizePatientCohortGenderChart: boolean }) => {
		({ maximizePatientCohortGenderChart } = value);
	});
	function handleMaximized(event: { detail: { headlineMaximize: boolean } }) {
		maximizePatientCohortGenderChart = event.detail.headlineMaximize;
		maxStore.update((storeValues) => {
			storeValues.maximizePatientCohortGenderChart = !storeValues.maximizePatientCohortGenderChart;
			return storeValues;
		});
		setTimeout(() => {
			if (maximizePatientCohortGenderChart) {
				aspectRatio = 2.1;
				changeRowCount(genderChartTable, tableShownRowsMax);
			} else {
				aspectRatio = 1.8;
				if (isCCP) {
					aspectRatio = 1.1;
				}
				changeRowCount(genderChartTable, tableShownRows);
			}
		}, 0);
	}

	Chart.register(...registerables);

	let pieChart: HTMLCanvasElement;
	let chartInstance: Chart;

	let genderChartTable: unknown;
	let tableShownRows = 3;
	let tableShownRowsMax = 20;
	let sortingIndex = 1;

	type PatientDeathChart = { label: string[]; count: number[] };
	let inputArray: PatientDeathChart = {
		label: [],
		count: []
	};
	let data: { label: string; count: number }[] = [];
	let columns = [{ data: 'gender' }, { data: 'count' }];
	let headers = [translate('gender'), translate('count')];

	let mounted = false;

	function isMounted() {
		return mounted;
	}

	$: {
		aspectRatio;
		showLogarithm;
		if (isMounted()) {
			createPieChart();
		}
	}

	let filter = JSON.stringify({ operand: 'OR', children: [] });

	async function loadGenderData() {
		const generation = ++requestGeneration;
		let activeFilter = JSON.stringify({ operand: 'OR', children: [] });
		if (filterActive) {
			activeFilter = JSON.stringify(dataPasser.getAstAPI());
		}
		activeFilter = JSON.stringify(await addUserFilter(JSON.parse(activeFilter)));
		const result = await getPatientCohortGenderChart(activeFilter);
		if (generation !== requestGeneration) return;

		filter = activeFilter;
		inputArray = result;
		data = inputArray.label.map((label, index) => ({
			label,
			count: inputArray.count[index]
		}));
		const tableData = inputArray.label.map((label, index) => ({
			gender: label,
			count: inputArray.count[index]
		}));
		genderChartTable = createTable(
			'patient',
			dataPasser,
			'genderChartTable',
			tableData,
			columns,
			tableShownRows,
			sortingIndex
		);
		createPieChart();
	}

	onMount(async () => {
		await import('@samply/lens');
		if (isCCP) aspectRatio = 1.1;
		await loadGenderData();
		mounted = true;
		unsubscribeFilterRefresh = subscribeFilterRefresh(loadGenderData);
	});

	onDestroy(() => {
		requestGeneration += 1;
		unsubscribeFilterRefresh?.();
		chartInstance?.destroy();
		genderChartTable?.destroy?.();
	});

	type QueryItem = {
		id: string;
		key: string;
		name: string;
		type: string;
		system?: string;
		values: QueryValue[];
		description?: string;
	};

	type QueryValue = {
		name: string;
		value: string | { min: number; max: number } | AggregatedValue[][];
		queryBindId: string;
		description?: string;
	};

	const addItem = (queryObject: QueryItem): void => {
		addChartQueryItem(dataPasser, queryObject, get(userStore).currentFilter);
	};

	function createPieChart() {
		if (!inputArray) return;
			let ctx = pieChart.getContext('2d');

			// Logarithmisch transformiere die Daten in der createPieChart-Methode
			const transformedData = inputArray.label.map((label, index) => ({
				label,
				count: Math.log(inputArray.count[index]), // Hier wird der Logarithmus angewendet
				originalCount: inputArray.count[index] // Ursprünglicher Wert speichern
			}));

			// Runde die logarithmisch transformierten Werte auf 2 Nachkommastellen
			transformedData.forEach((item) => {
				item.count = parseFloat(item.count.toFixed(2));
			});

			const chartConfig: ChartConfiguration = {
				type: 'pie',
				data: {
					labels: transformedData.map((item) => item.label),
					datasets: [
						{
							data: showLogarithm ? transformedData.map((item) => item.count) : inputArray.count,
							backgroundColor: colorPalette
						}
					]
				},
				options: {
					responsive: true,
					maintainAspectRatio: !shouldFillContainer(),
					aspectRatio: chartAspectRatio(),
					plugins: {
						legend: {
							onClick: filterPieLegend,
							display: true,
							position: isCCP ? 'top' : 'right',
							labels: {
								boxWidth: 20,
								boxHeight: 8,
								padding: 8,
								font: { size: 10 }
							}
						},
						tooltip: {
							callbacks: {
								label: (context) => {
									const dataItem = transformedData[context.dataIndex];
									const logarithmTooltip = showLogarithm ? ` (log: ${dataItem.count})` : '';
									return ` ${translate('count')}: ${dataItem.originalCount}` + logarithmTooltip;
								}
							}
						}
					},
					onClick: (event, elements) => {
						if (elements.length > 0) {
							const elementIndex = elements[0].index;

							if (elementIndex < 0 || elementIndex >= inputArray.label.length) return;
							// Use the source value, independently of translated display labels.
							const label = inputArray.label[elementIndex];
							const valueForQuery = label == null || String(label).trim().toLowerCase() === 'null' ? '-' : label;

							const queryItem = {
								id: 'Random generierte UUID', //uuidv4(),
								key: 'gender', //theoretisch metastasis => Im Katalog hinterlegt
								name: 'childCategorie.name', //Im Katalog hinterlegt
								type: 'EQUALS',
								system: 'patient',
								values: [
									{
										name: 'test', //Anzeigename
										value: valueForQuery,
										queryBindId: 'Auch eine random UUID' //Storebindung
									}
								]
							};

							addItem(queryItem);
							void copyFilterValue(valueForQuery);
							reloadOnly();
						}
					}
				}
			};

			if (ctx) {
				if (chartInstance) {
					chartInstance.destroy();
				}
				chartInstance = new Chart(ctx, chartConfig);
			}
	}

	function handleChartToggled(event: { detail: { headlineShowChart: boolean } }) {
		showChart = event.detail.headlineShowChart;
		configStore.update((storeValues) => {
			storeValues.patientCohortGenderChartShowChart = showChart; // Aktualisierung des Stores
			return storeValues;
		});
	}

	function handleLogarithmToggled(event: { detail: { headlineInitialLogarithm: boolean } }) {
		showLogarithm = event.detail.headlineInitialLogarithm;
		configStore.update((storeValues) => {
			storeValues.patientCohortGenderChartShowLogarithm = showLogarithm; // Aktualisierung des Stores
			return storeValues;
		});
	}
</script>

<div
	class="patient-cohort-pie-root"
	class:maximized={maximizePatientCohortGenderChart}
>
	<Headline
		headlineExportContext={{ filterActive: true, filter, selection: { collection: 'patient', chart: 'gender' } }}
		headlineTitle={$t('distributionByGender')}
		headlineTooltip={$t('tooltip_PatientCohortGenderChart')}
		headlineMaximize={maximizePatientCohortGenderChart}
		headlineShowChart={showChart}
		headlineIsChart={true}
		headlineInitialTop5={null}
		headlineInitialLogarithm={showLogarithm}
		headlineInputTableData={data}
		headlineInputTableHeader={headers}
		headlineChartJSElement={pieChart}
		headlineD3Element={null}
		on:chartToggled={handleChartToggled}
		on:logarithmToggled={handleLogarithmToggled}
		on:maximized={handleMaximized}
	/>
	<lens-data-passer bind:this={dataPasser}></lens-data-passer>
	<div class="patient-cohort-pie-view" style={showChart ? '' : 'display: none;'}>
		<div class="chart-container">
			<canvas bind:this={pieChart}></canvas>
		</div>
	</div>

	<div style={!showChart ? '' : 'display: none;'}>
		<div class="data-table">
			<table id="genderChartTable" class="display" style="width:100%">
				<thead>
					<tr>
						<th>{$t('gender')}</th>
						<th>{$t('count')}</th>
					</tr>
				</thead>
			</table>
		</div>
	</div>
</div>
