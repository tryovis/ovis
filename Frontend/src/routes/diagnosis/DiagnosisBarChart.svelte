<script lang="ts">
	// @ts-nocheck
	import type { ExportContext } from '$lib/export-context';
	let exportContext: ExportContext = {};
	import { Chart, registerables } from 'chart.js';
	import type { ChartConfiguration, ChartDataset } from 'chart.js';
	import { onDestroy, onMount, tick } from 'svelte';
	import { get } from 'svelte/store';
	import noUiSlider from 'nouislider';
	import '../../nouislider.css';
	import { getDiagnosisBarChart } from '../../graphQl/gql-diagnosis';

	import Headline from '../../components/Headline.svelte';
	import { maxStore } from '../../store/maxStore';
	Chart.register(...registerables);
	import { userStore } from '../../store/userStore';
	import { variantStore } from '../../store/variantStore.js';
	import { t, locale, locales } from '../../store/languageStore';
	import 'jszip/dist/jszip';
	import { createTable, changeRowCount } from '../../tableBuilder';
	import type { LensDataPasser } from '@samply/lens';
	import { reloadOnly, subscribeFilterRefresh } from '../../store/reloadStore';
	import { filterActiveStore } from '../../store/filterActiveStore.js';
	import { configStore } from '../../store/configStore';
	import { addUserFilter } from '../../components/UserFilter';
	import { iconPath } from '$lib/path-utils';
	import { getDiagnosisBarChartClickFilterTarget } from './diagnosisBarChartFilterTarget';
	import { addChartQueryItem } from '../../tableFilterItems';
	import { copyFilterValue } from '$lib/copy-filter-value';
	import { getDiagnosisChartDateRange } from './diagnosisDateRange.js';
	import { createDiagnosisBarChartTableClickHandlers } from './diagnosisBarChartTableFilters.js';
	let filterActive = true;

	// Abonnieren des filterActiveStore und den Wert aktualisieren
	filterActiveStore.subscribe((value) => {
		filterActive = value.filterActive; // Hier den Wert direkt zuweisen
	});

	let DiagnosisBarChartShowChart: boolean;
	let DiagnosisBarChartShowTop5: boolean;
	let DiagnosisBarChartSelectedFeature: any;
	let DiagnosisBarChartSelectedGender: boolean;
	let DiagnosisBarChartSelectedAbscissa: any;

	let dataPasser: LensDataPasser;

	let isCCP: boolean;
	variantStore.subscribe((value: any) => {
		({ isCCP } = value);
	});

	let primaryColor: string;
	let colorPalette: string[];
	const loadingIcon = iconPath('spinner.svg');
	userStore.subscribe((value: any) => {
		({ primaryColor, colorPalette } = value);
	});

	const tableShownRowsMax = 19;
	const tableShownRowsMin = 8;
	const sortingIndex = 4;
	const sortingIndexWithoutLongText = 3;

	type InputType = {
		category: string[];
		groups: [{ count: number[]; gender: string; label: string; description: string }];
	};

	let columns = [
		{ data: 'category' }, //X-Achse
		{ data: 'gender' }, //Geschlecht
		{ data: 'label' }, //Feature
		{ data: 'description' }, //Langtext
		{ data: 'count' } //Anzahl
	];

	let diagnosisBarChartTable: any;
	let tableShownRows: number = tableShownRowsMin;
	let selectedAbscissa = { value: 'years', label: $t('years') };
	let oldSelectedAbscissa = { value: 'years', label: $t('years') };
	let selectedAbscissaChanged = false;
	let selectedGender = false;
	let selectedFeature = { value: 'ICD_ICD10Group', label: $t('ICD10_grouped') };
	let barChart: HTMLCanvasElement;
	let chartInstance: Chart;
	let slider: any;
	let inputArray: InputType;
	let tableData: TableType[] = [];
	let headers: any;
	let barChartData: ChartDataset[] = [];
	let barChartData2: ChartDataset[] = [];
	let showLongTextColumn = true;
	let tableRenderKey = 0;
	let minSliderLabel = 0;
	let maxSliderLabel = 0;
	let leftSlider = 0;
	let rightSlider = 0;
	let x2axis = '';
	let sliderChanged = false;
	let mounted: boolean;
	let genderTypes = [
		{ value: false, label: '-' },
		{ value: true, label: $t('gender') }
		//{value: false, label: "Altersgruppe"}
	];
	let maximizeDiagnosisBarChart: boolean;
	let showChart: boolean;
	let showTop5: boolean;
	let chartLoadToken = 0;
	let sliderFilter: string | null = null;
	let unsubscribeFilterRefresh: (() => void) | undefined;

	maxStore.subscribe((value: any) => {
		({ maximizeDiagnosisBarChart } = value);
	});

	function registerAbscissaChange() {
		if (selectedAbscissa !== oldSelectedAbscissa) {
			oldSelectedAbscissa = selectedAbscissa;
			selectedAbscissaChanged = true;
		}
	}

	function mergeColorsToLabels(keys: string[], vals: string[]) {
		const map: any = {};
		const vallength = vals.length;
		Array.from(keys).forEach((key: any, index: number) => {
			map[key] = vals[index % vallength];
		});
		return map;
	}

	function mergeCountsToLabels(
		groups: { count: number[]; gender: string; label: string; description: string }[]
	) {
		const map: {
			[key: string]: { count: number[]; gender: string; label: string; description: string };
		} = {};

		groups.forEach((element) => {
			if (!map[element.label]) {
				map[element.label] = {
					count: element.count,
					gender: element.gender,
					label: element.label,
					description: element.description
				};
			} else {
				// Falls es bereits einen Eintrag für das Label gibt, addiere die Werte der Zähler (count) hinzu
				map[element.label].count = map[element.label].count.map(
					(value, index) => value + element.count[index]
				);
			}
		});

		return map;
	}

	$: {
		showTop5;
		selectedAbscissa;
		selectedFeature;
		selectedGender;
		sliderChanged; //Schaltet immer wenn ich den Slider change zwischen true und false hin und her
		registerAbscissaChange();
		if (isMounted()) {
			createBarChart();
			updateConfigStoreValues();
		}
	}

	function updateConfigStoreValues() {
		configStore.update((storeValues) => {
			storeValues.DiagnosisBarChartSelectedFeature = selectedFeature;
			storeValues.DiagnosisBarChartSelectedGender = selectedGender;
			storeValues.DiagnosisBarChartSelectedAbscissa = selectedAbscissa;
			return storeValues;
		});
	}

	function isMounted() {
		return mounted;
	}

	function destroyDiagnosisBarChartTable() {
		if (diagnosisBarChartTable) {
			diagnosisBarChartTable.destroy();
			diagnosisBarChartTable = null;
		}
	}

	async function redrawDiagnosisBarChartTable() {
		destroyDiagnosisBarChartTable();
		tableRenderKey += 1;
		await tick();
	}

	let filter = JSON.stringify({ operand: 'OR', children: [] });
	let abscissaKey = '';

	async function refreshDiagnosisChart() {
		let activeFilter = JSON.stringify({ operand: 'OR', children: [] });
		if (filterActive) {
			activeFilter = JSON.stringify(dataPasser.getAstAPI());
		}
		filter = JSON.stringify(await addUserFilter(JSON.parse(activeFilter)));
		await createBarChart();
	}

	onMount(async () => {
		await import('@samply/lens');
		mounted = false;

		configStore.subscribe((value: any) => {
			DiagnosisBarChartShowChart = value.DiagnosisBarChartShowChart;
			DiagnosisBarChartShowTop5 = value.DiagnosisBarChartShowTop5;
			DiagnosisBarChartSelectedFeature = value.DiagnosisBarChartSelectedFeature;
			DiagnosisBarChartSelectedGender = value.DiagnosisBarChartSelectedGender;
			DiagnosisBarChartSelectedAbscissa = value.DiagnosisBarChartSelectedAbscissa;
		});
		showChart = DiagnosisBarChartShowChart;
		showTop5 = DiagnosisBarChartShowTop5;
		selectedFeature = DiagnosisBarChartSelectedFeature;
		selectedGender = DiagnosisBarChartSelectedGender;
		selectedAbscissa = DiagnosisBarChartSelectedAbscissa;

		abscissaKey =
			typeof selectedAbscissa.label === 'string'
				? selectedAbscissa.label.startsWith('Total')
					? null
					: selectedAbscissa.label.startsWith('Entity')
					? 'ICD_ICD10_3'
					: 'diagnosisDate'
				: null;

		await refreshDiagnosisChart();
		unsubscribeFilterRefresh = subscribeFilterRefresh(refreshDiagnosisChart);
	});

	onDestroy(() => {
		chartLoadToken += 1;
		unsubscribeFilterRefresh?.();
		destroySlider();
		chartInstance?.destroy();
		destroyDiagnosisBarChartTable();
	});

	async function handleMaximized(event: any) {
		maximizeDiagnosisBarChart = event.detail.headlineMaximize;
		maxStore.update((storeValues) => {
			storeValues.maximizeDiagnosisBarChart = maximizeDiagnosisBarChart;
			return storeValues; // Return the updated values
		});
		tableShownRows = maximizeDiagnosisBarChart ? tableShownRowsMax : tableShownRowsMin;
		await tick();
		if (diagnosisBarChartTable) changeRowCount(diagnosisBarChartTable, tableShownRows);
		chartInstance?.resize();
	}

	async function handleChartToggled(event: any) {
		showChart = event.detail.headlineShowChart;
		configStore.update((storeValues) => {
			storeValues.DiagnosisBarChartShowChart = showChart;
			return storeValues;
		});
		await tick();
		if (showChart) chartInstance?.resize();
		else diagnosisBarChartTable?.columns.adjust().draw(false);
	}

	function handleTop5Toggled(event: any) {
		showTop5 = event.detail.headlineInitialTop5;
		configStore.update((storeValues) => {
			storeValues.DiagnosisBarChartShowTop5 = showTop5;
			return storeValues;
		});
	}

	const addItem = (queryObject: QueryItem): void => {
		addChartQueryItem(dataPasser, queryObject, get(userStore).currentFilter);
	};

	async function createBarChart() {
		const loadToken = ++chartLoadToken;
		const requestedSelectedGender = selectedGender;
		const requestedSelectedFeature = selectedFeature;
		const requestedSelectedAbscissa = selectedAbscissa;
		// Resolve each request from the stable axis value, not a translated or stale label.
		const requestedAbscissaKey =
			requestedSelectedAbscissa.value === 'none'
				? null
				: requestedSelectedAbscissa.value === 'ICD_ICD10_3'
				? 'ICD_ICD10_3'
				: 'diagnosisDate';
		abscissaKey = requestedAbscissaKey;
		const requestedShowTop5 = showTop5;
		const requestedFilter = filter;

		tableData = [];
		// console.log("SELECTED FEATURE", selectedFeature.value)
		const result = await getDiagnosisBarChart(
			{
				genderWise: requestedSelectedGender,
				group: requestedSelectedFeature.value,
				abscissa: requestedSelectedAbscissa.value
			},
			requestedFilter
		);
		if (loadToken !== chartLoadToken) return;
		exportContext = { filterActive: true, filter: requestedFilter,
			selection: { collection: 'diagnosis', genderWise: requestedSelectedGender,
				grouping: requestedSelectedFeature.value, abscissa: requestedSelectedAbscissa.value } };

		barChartData = [];
		barChartData2 = [];
		inputArray = result;
		if (requestedSelectedAbscissa.value === 'none') {
			inputArray.category = inputArray.category.map((c) => (c === null ? 'Total' : c));
		}
		// Find the index of the null value in the category array
		const nullIndex = inputArray.category.indexOf(null);

		// If null is found, remove it and the corresponding entries in each group's count array
		if (nullIndex !== -1) {
			inputArray.category.splice(nullIndex, 1);
			inputArray.groups.forEach((group) => {
				group.count.splice(nullIndex, 1);
			});
		}

		//console.log("Input Array", inputArray);

		if (!inputArray.category[0]) {
			inputArray.category[0] = 'Gesamtkohorte';
		}
		//console.log("Input Array", inputArray);

		for (let i = 0; i < inputArray.groups.length; i++) {
			inputArray.category.forEach((category, index) => {
				let count = inputArray.groups[i].count[index];
				let gender = inputArray.groups[i].gender || 'x';
				let label = inputArray.groups[i].label;
				let description = inputArray.groups[i].description;

				tableData.push({
					category,
					gender: gender,
					[requestedSelectedFeature.value + 'Text']: description,
					[requestedSelectedFeature.value]: label,
					count: count
				});
			});
		}
		showLongTextColumn = tableData.some((row) =>
			String(row[requestedSelectedFeature.value + 'Text'] ?? '').trim()
		);
		columns = [
			{ data: 'category' }, //selectedAbscissa.label
			{ data: 'gender' }, //Geschlecht
			{ data: requestedSelectedFeature.value }, //Feature
			...(showLongTextColumn ? [{ data: requestedSelectedFeature.value + 'Text' }] : []), //Langtext
			{ data: 'count' } //Anzahl
		];
		await redrawDiagnosisBarChartTable();
		if (loadToken !== chartLoadToken) return;

		diagnosisBarChartTable = createTable(
			'diagnosis',
			dataPasser,
			'diagnosisBarChartTable',
			tableData,
			columns,
			tableShownRows,
			showLongTextColumn ? sortingIndex : sortingIndexWithoutLongText,
			null,
			true,
			{
				cellClickHandlers: createDiagnosisBarChartTableClickHandlers(
					requestedSelectedFeature.value,
					requestedAbscissaKey,
					requestedSelectedGender,
					(queryItem) => {
						addItem(queryItem);
						void copyFilterValue(queryItem.values[0].name);
						reloadOnly();
					}
				)
			}
		);

		if (requestedShowTop5) {
			let countHashMap = mergeCountsToLabels(inputArray.groups);
			let sortedHashMap = Object.entries(countHashMap).sort((a, b) => b[1] - a[1]);
			let sumOther = 0;
			for (let i = 5; i < sortedHashMap.length; i++) {
				sumOther += sortedHashMap[i][1];
			}
			let top5HashMap = sortedHashMap.slice(0, 5);

			let topCategoriesInputArray = inputArray.groups.filter((element) =>
				top5HashMap.some((item) => item[0] === element.label)
			);
			let restInputArray = inputArray.groups.filter(
				(element) => !top5HashMap.some((item) => item[0] === element.label)
			);
			let countsObjectArray: any[] = [];
			restInputArray.forEach((element) => {
				let found = countsObjectArray.find((felement) => element.gender === felement.gender);
				if (!found) {
					countsObjectArray.push({
						count: Array(inputArray.category.length).fill(0),
						label: 'Sonstige',
						gender: element.gender
					});
					found = countsObjectArray[countsObjectArray.length - 1];
				}
				element.count.forEach((celement, cindex) => {
					found.count[cindex] += celement;
				});
			});

			topCategoriesInputArray.push(...countsObjectArray);
			inputArray.groups = topCategoriesInputArray;
		}

		let uniqueLabels: any = new Set(inputArray.groups.map((element) => element.label));
		let uniqueStackLabels: any = new Set(inputArray.groups.map((element) => element.gender));
		uniqueStackLabels = new Set(
			[...uniqueStackLabels].map((value) => (value === null ? 'x' : value))
		);
		x2axis = [...uniqueStackLabels].join(' | ');

		// Positions belong to the displayed cohort. A filter reset must not reuse
		// indices clamped by a smaller result, while slider-only redraws keep them.
		const resetSliderRange = !mounted || selectedAbscissaChanged || requestedFilter !== sliderFilter;
		mounted = true;
		await tick();
		if (loadToken !== chartLoadToken) return;
		if (!barChart) return;

		let colorHashMap = mergeColorsToLabels(uniqueLabels, colorPalette);
		const legendTextColor =
			getComputedStyle(document.body).getPropertyValue('--chart-text-color').trim() ||
			getComputedStyle(document.body).color;
		if (!setSlider(resetSliderRange)) return;
		sliderFilter = requestedFilter;
		inputArray.category = inputArray.category.slice(leftSlider, rightSlider + 1);
		inputArray.groups.forEach((group) => {
			group.count = group.count.slice(leftSlider, rightSlider + 1);
		});

		inputArray.groups.forEach((dataset, index) => {
			barChartData.push({
				//label: `${dataset.label}_${dataset.gender}`,
				label: `${dataset.label}`, // Dies erstellt ein Array mit einem String-Element. Wenn Sie nur einen String möchten, verwenden Sie: label: `${dataset.label}`,
				data: dataset.count,
				backgroundColor: colorHashMap[dataset.label],
				borderWidth: 1,
				order: [...uniqueStackLabels].indexOf(dataset.gender),
				stack: dataset.gender ? dataset.gender : 'x' // Sicherstellen, dass stack nie undefined ist
			});
		});

		let ctx = barChart.getContext('2d');

		const chartConfig: ChartConfiguration = {
			type: 'bar',
			data: {
				labels: inputArray.category, // Verwenden Sie die Jahre für die X-Achse
				datasets: barChartData
			},
			options: {
				responsive: true,
				maintainAspectRatio: false,
				scales: {
					y: {
						type: 'linear',
						beginAtZero: true,
						stacked: true, // Balken stapeln
						ticks: {
							precision: 0
						},
						title: {
							display: true,
							text: $t('numOfTumorCases')
						}
					},
					x: {
						stacked: true,
						ticks: {
							font: {
								size: 10
							},
							callback: () => x2axis
						},
						display: requestedSelectedGender ? true : false
					},
					x2: {
						border: {
							display: false
						},
						grid: {
							display: false
						}
					}
				},
				plugins: {
					legend: {
						display: true,
						labels: {
							color: legendTextColor,
							generateLabels: function (chart) {
								const originalLabels = Chart.defaults.plugins.legend.labels.generateLabels(chart);
								// Hier die eindeutigen Labels konsolidieren
								const consolidatedLabels = mergeLabels(originalLabels.map((label) => label.text));
								const updatedLabels = consolidatedLabels.map((label) => {
									return {
										text: label,
										fillStyle: colorHashMap[label], // Fügen Sie die Farbe zum Label hinzu
										fontColor: legendTextColor,
										lineWidth: 0,
										hidden: false
									};
								});

								return updatedLabels;
							}
						},
						onClick: (_event, legendItem) => {
							const label = legendItem.text;
							if (!inputArray.groups.some((group) => group.label === label)) return;
							const target = getDiagnosisBarChartClickFilterTarget(requestedSelectedFeature.value);
							const isOther = label === 'Sonstige';
							const values = isOther
								? [...new Set(inputArray.groups.filter((group) => group.label !== 'Sonstige').map((group) => group.label))]
								: [label];
							for (const value of values) {
								addItem({
									id: '-', key: (isOther ? '!' : '') + target.key,
									name: target.key, system: target.system,
									type: isOther ? 'NEQUALS' : 'EQUALS',
									values: [{ name: value, value, queryBindId: '-' }]
								});
							}
							void copyFilterValue(label);
							reloadOnly();
						}
					}
				},
				onClick: (e, elements) => {
					if (elements.length > 0) {
						const elementIndex = elements[0].index;
						const datasetIndex = elements[0].datasetIndex;
						const label = chartConfig.data.datasets[datasetIndex].label;
						const clickedValues = [label];
						const gender = chartConfig.data.datasets[datasetIndex]?.stack || 'unknown';
						const category = chartConfig.data.labels[elementIndex];
						const clickFilterTarget = getDiagnosisBarChartClickFilterTarget(
							requestedSelectedFeature.value
						);

						if (label !== 'Sonstige') {
							let queryItem1 = {
								id: 'Random generierte UUID',
								key: clickFilterTarget.key,
								name: 'childCategorie.name',
								system: clickFilterTarget.system,
								type: 'EQUALS',
								values: [{ name: label, value: label, queryBindId: 'Auch eine random UUID' }]
							};
							addItem(queryItem1);
						} else {
							let nonTop5Labels = inputArray.groups
								.filter((g) => g.label !== 'Sonstige')
								.map((g) => g.label);

							nonTop5Labels.forEach((label) => {
								let queryItem = {
									id: 'Random generierte UUID',
									key: '!' + clickFilterTarget.key,
									name: 'childCategorie.name',
									system: clickFilterTarget.system,
									type: 'NEQUALS',
									values: [{ name: label, value: label, queryBindId: 'Auch eine random UUID' }]
								};
								addItem(queryItem);
							});
						}
						// Wenn gender definiert ist, füge es zur Ausgabe hinzu
						console.log('GENDER?', chartConfig.data.datasets[datasetIndex]);
						//console.log("Click", queryItem1)
						if (requestedSelectedGender) {
							if (gender !== 'x') {
								console.log(
									`Bar clicked: ${label} in category ${requestedSelectedAbscissa.label}: ${category} with gender ${gender}`
								);
								let queryItem2 = {
									id: 'Random generierte UUID', //uuidv4(),
									key: 'gender',
									system: 'patient',
									name: 'childCategorie.name', //Im Katalog hinterlegt
									type: 'EQUALS',
									values: [
										{
											name: label, //Anzeigename
											value: gender, // theoreitsch label z.B. BRA Backendvalue
											queryBindId: 'Auch eine random UUID' //Storebindung
										}
									]
								};
								console.log('Click2', queryItem2);
								addItem(queryItem2);
								clickedValues.push(gender);
							}
						} else {
							console.log(
								`Bar clicked: ${label} in category ${requestedSelectedAbscissa.label}: ${category}`
							);
						}

						if (requestedAbscissaKey) {
							console.log('ENTERED ABSCICSSA KEY', requestedAbscissaKey);
							let queryItem3 = {
								id: 'Random generierte UUID', //uuidv4(),
								key: requestedAbscissaKey, //theoretisch metastasis => Im Katalog hinterlegt
								name: 'childCategorie.name', //Im Katalog hinterlegt
								type: 'EQUALS',
								system: 'diagnosis',
								values: [
									{
										name: category, //Anzeigename
										value: category, // theoreitsch label z.B. BRA Backendvalue
										queryBindId: 'Auch eine random UUID' //Storebindung
									}
								]
							};

							if (requestedAbscissaKey === 'diagnosisDate') {
								const range = getDiagnosisChartDateRange(category);
								if (!range) return;
								addItem({
									...queryItem3,
									type: 'BETWEEN',
									values: [{ name: category, value: range, queryBindId: '-' }]
								});
							} else {
								addItem(queryItem3);
							}
							clickedValues.push(category);
						} else {
							console.log('No bar clicked');
						}
						void copyFilterValue(clickedValues);
						reloadOnly();
					}
				}
			}
		};

		headers = [
			requestedSelectedAbscissa.label,
			$t('gender'),
			requestedSelectedFeature.label,
			...(showLongTextColumn ? [$t('longText')] : []),
			$t('count')
		];

		// Das Chart-Objekt erstellen oder aktualisieren
		if (ctx) {
			if (chartInstance) {
				chartInstance.destroy(); // Vorheriges Chart-Objekt löschen, falls vorhanden
			}
			chartInstance = new Chart(ctx, chartConfig); // Chart-Objekt in der separaten Variable speichern
		}
	}

	function mergeLabels(labels: string[]): string[] {
		const uniqueLabels = new Set(labels);
		return Array.from(uniqueLabels);
	}

	function destroySlider() {
		if (slider?.noUiSlider) {
			slider.noUiSlider.destroy(); // Zerstört den bestehenden Slider
		}
	}

	function setSlider(resetSliderRange = !mounted || selectedAbscissaChanged) {
		destroySlider();
		slider = document.getElementById('slider-round') as any; // 'as any' Typumwandlung
		if (!slider) return false;
		const sliderMaxValue = Math.max(0, inputArray.category.length - 1);
		if (resetSliderRange) {
			leftSlider = Math.max(sliderMaxValue - 15, 0);
			rightSlider = sliderMaxValue;
			selectedAbscissaChanged = false;
		}
		leftSlider = Math.max(0, Math.min(leftSlider, sliderMaxValue));
		rightSlider = Math.max(leftSlider, Math.min(rightSlider, sliderMaxValue));
		minSliderLabel = inputArray.category[leftSlider];
		maxSliderLabel = inputArray.category[rightSlider];
		// noUiSlider rejects min === max; a single cohort has no range to select.
		if (sliderMaxValue === 0) return true;
		noUiSlider.create(slider, {
			start: [leftSlider, rightSlider],
			range: {
				min: 0,
				max: sliderMaxValue
			}
		});

		// Binden Sie das 'slide'-Event an den Slider und rufen Sie handleSliderChange auf
		slider.noUiSlider.on('change', (values: string[], handle: number) => {
			if (handle === 0) {
				leftSlider = parseInt(values[0]);
			} else {
				rightSlider = parseInt(values[1]);
			}
			sliderChanged = !sliderChanged; //slider Changed wird nur benötigt für reactive verhalten
		});

		return true;
	}
</script>

<div class="diagnosis-bar-chart-root">
<Headline
	headlineExportContext={{ ...exportContext, selection: { ...exportContext.selection, leftSlider, rightSlider } }}
	headlineTitle={$t('tumorFrequencies')}
	headlineTooltip={$t('tooltip_DiagnosisBarChart')}
	headlineMaximize={maximizeDiagnosisBarChart}
	headlineShowChart={showChart}
	headlineIsChart={true}
	headlineInitialTop5={showTop5}
	headlineInitialLogarithm={null}
	headlineInputTableData={tableData}
	headlineInputTableHeader={headers}
	headlineChartJSElement={barChart}
	headlineD3Element={null}
	on:chartToggled={handleChartToggled}
	on:top5Toggled={handleTop5Toggled}
	on:maximized={handleMaximized}
/>
<!-- prettier-ignore -->
<lens-data-passer bind:this={dataPasser}></lens-data-passer>
<div class="straight-line-container diagnosis-chart-controls">
	<div class="dropdown-container">
		<div class="hdropdown">
			<label for="dimension">{$t('xAxis')}:</label><br />
			<div class="menu">
				<ul>
					<li>
						{selectedAbscissa.label}<!-- prettier-ignore --><select class="carret-decoration"></select>
						<ul>
							<li class="link">
								<button
									on:click={() => (selectedAbscissa = { value: 'none', label: $t('totalCohort') })}
									>{$t('totalCohort')}</button
								>
							</li>
							<li class="link">
								<button
									on:click={() =>
										(selectedAbscissa = { value: 'ICD_ICD10_3', label: $t('entityICD10_3digit') })}
									>{$t('entityICD10_3digit')}</button
								>
							</li>
							<li>
								{$t('time')}
								<ul>
									<li class="link">
										<button
											on:click={() => (selectedAbscissa = { value: 'weeks', label: $t('weeks') })}
											>{$t('weeks')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() => (selectedAbscissa = { value: 'months', label: $t('months') })}
											>{$t('months')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() =>
												(selectedAbscissa = { value: 'quarters', label: $t('quarters') })}
											>{$t('quarters')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() => (selectedAbscissa = { value: 'years', label: $t('years') })}
											>{$t('years')}</button
										>
									</li>
								</ul>
							</li>
						</ul>
					</li>
				</ul>
			</div>
		</div>

		<div class="dropdown">
			<label for="dimension">{$t('grouping')}:</label><br />
			<select class="dropbtn" bind:value={selectedGender}>
				{#each genderTypes as option}
					<option class="dropdown-option" value={option.value}>{option.label}</option>
				{/each}
			</select>
		</div>

		<div class="hdropdown">
			<label for="dimension">{$t('selectionImportantFeatures')}:</label><br />
			<div class="menu">
				<ul>
					<li>
						{selectedFeature.label}<!-- prettier-ignore --><select class="carret-decoration"></select>
						<ul>
							<li class="link">
								<button
									on:click={() =>
										(selectedFeature = { value: 'noGroup', label: $t('noSelection') })}
									>{$t('noSelection')}</button
								>
							</li>
							<li>
								{$t('tumorFeature')}
								<ul>
									<li>
										ICD-10
										<ul>
											<li class="link">
												<button
													on:click={() =>
														(selectedFeature = {
															value: 'ICD_ICD10Group',
															label: $t('ICD10_grouped')
														})}>{$t('ICD10_grouped')}</button
												>
											</li>
											<li class="link">
												<button
													on:click={() =>
														(selectedFeature = { value: 'ICD_ICD10_3', label: $t('ICD10_3digit') })}
													>{$t('ICD10_3digit')}</button
												>
											</li>
											<li class="link">
												<button
													on:click={() =>
														(selectedFeature = { value: 'ICD_ICD10', label: $t('ICD10_detailed') })}
													>{$t('ICD10_detailed')}</button
												>
											</li>
										</ul>
									</li>

									<li>
										{$t('grading')}
										<ul>
											<li class="link">
												<button
													on:click={() =>
														(selectedFeature = {
															value: 'grading_first',
															label: $t('gradingFirst')
														})}>{$t('gradingFirst')}</button
												>
											</li>
											<li class="link">
												<button
													on:click={() =>
														(selectedFeature = { value: 'grading_last', label: $t('gradingLast') })}
													>{$t('gradingLast')}</button
												>
											</li>
											<li class="link">
												<button
													on:click={() =>
														(selectedFeature = {
															value: 'grading_lowest',
															label: $t('gradingLowest')
														})}>{$t('gradingLowest')}</button
												>
											</li>
											<li class="link">
												<button
													on:click={() =>
														(selectedFeature = {
															value: 'grading_highest',
															label: $t('gradingHighest')
														})}>{$t('gradingHighest')}</button
												>
											</li>
										</ul>
									</li>
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = { value: 'metastasis', label: $t('metastases') })}
											>{$t('metastases')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = {
													value: 'ICDO_localizationCode',
													label: $t('ICDO_localization')
												})}>{$t('ICDO_localization')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = {
													value: 'ICDO_histologyCode',
													label: $t('ICDO_histology')
												})}>{$t('ICDO_histology')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() => (selectedFeature = { value: 'side', label: $t('side') })}
											>{$t('side')}</button
										>
									</li>

									{#if !isCCP}
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'diagnosisAssurance',
														label: $t('diagnosisConfirmation')
													})}>{$t('diagnosisConfirmation')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'diagnosisReason',
														label: $t('diagnosisReason')
													})}>{$t('diagnosisReason')}</button
											>
										</li>
									{/if}
								</ul>
							</li>
							<li>
								{$t('therapyDiagnostic')}
								<ul>
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = {
													value: 'previousTherapy_surgery',
													label: $t('receivedSurgery')
												})}>{$t('receivedSurgery')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = {
													value: 'previousTherapy_radiation',
													label: $t('receivedRadiation')
												})}>{$t('receivedRadiation')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = {
													value: 'previousTherapy_systemic',
													label: $t('receivedSystemicTherapy')
												})}>{$t('receivedSystemicTherapy')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = {
													value: 'previousDiagnostic_radiology',
													label: $t('receivedRadiologicalDiagnostics')
												})}>{$t('receivedRadiologicalDiagnostics')}</button
										>
									</li>
									<!--<li class="link"><button on:click={() => selectedFeature = { value: "Intern / Extern", label: "Intern / Extern" }}>Intern / Extern</button></li>
                    <li class="link"><button on:click={() => selectedFeature = { value: "Ambulant / Stationär", label: "Ambulant / Stationär" }}>Ambulant / Stationär</button></li>
                    <li class="link"><button on:click={() => selectedFeature = { value: "Fachliche Abteilung", label: "Fachliche Abteilung" }}>Fachliche Abteilung</button></li>-->
								</ul>
							</li>
							<li>
								{$t('patientCondition')}
								<ul>
									{#if !isCCP}
										<li>
											ECOG
											<ul>
												<li class="link">
													<button
														on:click={() =>
															(selectedFeature = { value: 'ECOG_first', label: $t('ECOGFirst') })}
														>{$t('ECOGFirst')}</button
													>
												</li>
												<li class="link">
													<button
														on:click={() =>
															(selectedFeature = { value: 'ECOG_last', label: $t('ECOGLast') })}
														>{$t('ECOGLast')}</button
													>
												</li>
												<li class="link">
													<button
														on:click={() =>
															(selectedFeature = { value: 'ECOG_lowest', label: $t('ECOGLowest') })}
														>{$t('ECOGLowest')}</button
													>
												</li>
												<li class="link">
													<button
														on:click={() =>
															(selectedFeature = {
																value: 'ECOG_highest',
																label: $t('ECOGHighest')
															})}>{$t('ECOGHighest')}</button
													>
												</li>
											</ul>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = { value: 'distress', label: $t('distressPresent') })}
												>{$t('distressPresent')}</button
											>
										</li>
										<!--<li class="link"><button on:click={() => selectedFeature = { value: "MenopauseStatus", label: $t("menopause") }}>{$t("menopause")}</button></li>-->
									{/if}
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = { value: 'VitalState', label: $t('vitalStatus') })}
											>{$t('vitalStatus')}</button
										>
									</li>
									<li class="link">
										<button
											on:click={() =>
												(selectedFeature = {
													value: 'ageAtDiagnosisGroup',
													label: $t('ageGroupAtDiagnosis')
												})}>{$t('ageGroupAtDiagnosis')}</button
										>
									</li>
								</ul>
							</li>

							{#if !isCCP}
								<li>
									{$t('tumorboards')}
									<ul>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'previousTumorboard_any',
														label: $t('tumorboardAny')
													})}>{$t('tumorboardAny')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'previousTumorboard_prae',
														label: $t('tumorboardPrae')
													})}>{$t('tumorboardPrae')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'previousTumorboard_post',
														label: $t('tumorboardPost')
													})}>{$t('tumorboardPost')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'previousTumorboard_mtb',
														label: $t('tumorboardMTB')
													})}>{$t('tumorboardMTB')}</button
											>
										</li>
									</ul>
								</li>
								<li>
									{$t('consultations')}
									<ul>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'previousConsultation_social',
														label: $t('social')
													})}>{$t('social')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'previousConsultation_psycho',
														label: $t('psychooncological')
													})}>{$t('psychooncological')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'previousConsultation_nutrition',
														label: $t('nutrition')
													})}>{$t('nutrition')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'previousConsultation_genetic',
														label: $t('genetic')
													})}>{$t('genetic')}</button
											>
										</li>
									</ul>
								</li>

								<li>
									{$t('organizational')}
									<ul>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = { value: 'primaryCase', label: $t('primaryCase') })}
												>{$t('primaryCase')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = { value: 'centerCase', label: $t('centerCase') })}
												>{$t('centerCase')}</button
											>
										</li>
										<!--<li class="link"><button on:click={() => selectedFeature = { value: "patientCase", label: $t("patientCase") }}>{$t("patientCase")}</button></li>-->
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = { value: 'recurrence', label: $t('recurrence') })}
												>{$t('recurrence')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = {
														value: 'organizationalUnit',
														label: $t('organizationalUnit')
													})}>{$t('organizationalUnit')}</button
											>
										</li>
										<li class="link">
											<button
												on:click={() =>
													(selectedFeature = { value: 'internal', label: $t('internalExternal') })}
												>{$t('internalExternal')}</button
											>
										</li>
										<!--<li class="link"><button on:click={() => selectedFeature = { value: "Ambulant/Stationär", label: $t("organizationalUnit") }}>{$t("organizationalUnit")}</button></li>-->
									</ul>
								</li>
							{/if}
						</ul>
					</li>
				</ul>
			</div>
		</div>
	</div>
</div>

<div class="diagnosis-chart-view" style={showChart ? '' : 'display: none;'}>
	<div class="diagnosis-chart-content" style={mounted ? '' : 'display: none;'}>
		<div class="chart-container">
			<!-- prettier-ignore -->
			<canvas bind:this={barChart}></canvas>
		</div>
		<div class="straight-line-container diagnosis-chart-slider">
			<span class="min-slider">{minSliderLabel}</span>
			<div class="slider-container">
				<!-- prettier-ignore -->
				<div id="slider-round"></div>
			</div>
			<span class="max-slider">{maxSliderLabel}</span>
		</div>
	</div>
</div>
<div style={!mounted ? '' : 'display: none;'} class="bigSpinnerContainer">
	<button class="bigSpinnerButton"
		><img class="bigSpinner" id="spinner" src={loadingIcon} alt="Spinner" /></button
	>
</div>
<div class="data">
	<div class="data-table" style={!showChart ? '' : 'display: none;'}>
		{#key tableRenderKey}
			<div class="data-table">
				<table id="diagnosisBarChartTable" class="display" style="width:100%">
					<thead>
						<tr>
							<th class={abscissaKey === 'diagnosisDate' ? 'dateColumn' : ''}>{$t('xAxis')}</th>
							<th>{$t('gender')}</th>
							<th>{selectedFeature.label}</th>
							{#if showLongTextColumn}
								<th>{$t('longText')}</th>
							{/if}
							<th>{$t('count')}</th>
						</tr>
					</thead>
				</table>
			</div>
		{/key}
	</div>
</div>
</div>

<style>
	.diagnosis-bar-chart-root {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.diagnosis-chart-controls,
	.diagnosis-chart-slider {
		flex: 0 0 auto;
	}

	.diagnosis-chart-view,
	.diagnosis-chart-content {
		flex: 1 1 auto;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.diagnosis-chart-content {
		display: flex;
		flex-direction: column;
		height: 100%;
	}

	.chart-container {
		position: relative;
		flex: 1 1 auto;
		width: 100%;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.chart-container canvas {
		display: block;
		width: 100% !important;
		height: 100% !important;
	}

	/*
	 * Keep fly-out menus available briefly while the pointer crosses to a child menu.
	 * The global menu styles use display: none, which closes the menu immediately as
	 * soon as the pointer passes through even a tiny gap between two menu levels.
	 */
	.menu > ul li ul {
		display: block;
		transition:
			opacity 150ms ease 450ms,
			visibility 0s linear 600ms;
	}

	.menu > ul li:hover > ul {
		display: block;
		opacity: 1;
		visibility: visible;
		transition-delay: 0ms;
	}

	/* Bridge the visible gaps without changing the menu layout. */
	.menu > ul > li > ul::before {
		content: '';
		position: absolute;
		top: -8px;
		left: 0;
		right: 0;
		height: 8px;
	}

	.menu > ul li ul li > ul::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: -10px;
		width: 10px;
	}
</style>
