<script lang="ts">
	// @ts-nocheck
	import { getDiagnosisBarChart } from '../graphQl/gql-diagnosis';
	import { getPatientCohortMapChart } from '../graphQl/gql-patient-cohort';
	import { getTNMBodyMap } from '../graphQl/gql-tnm';
	import { getTherapyRadiationMap } from '../graphQl/gql-therapy-radiation';
	import { userStore } from '../store/userStore';
	import Headline from '../components/Headline.svelte';
	import { createEventDispatcher, onDestroy, onMount } from 'svelte';
	import { createTable, changeRowCount } from '../tableBuilder.js';
	import * as d3 from 'd3';
	import { get } from 'svelte/store';
	import { t } from '../store/languageStore';
	import type { LensDataPasser } from '@samply/lens';
	import { reloadOnly, subscribeFilterRefresh } from '../store/reloadStore';
	import { filterActiveStore } from '../store/filterActiveStore.js';
	import { addUserFilter } from '../components/UserFilter';
	import { tick } from 'svelte';
	import { iconPath, publicAssetPath } from '$lib/path-utils';
	import type { AggregatedValue } from '../types/query';
	import { trackUsageEvent } from '$lib/usage-tracking';
	import { createPointerTooltipStyle } from '$lib/tooltip-popover';
	import { addChartQueryItem } from '../tableFilterItems';
	import { copyFilterValue } from '$lib/copy-filter-value';
	import type { ExportContext } from '$lib/export-context';

	let filterActive = true;

	filterActiveStore.subscribe((value) => {
		filterActive = value.filterActive;
	});

	const backIcon = iconPath('back.svg');
	const loadingIcon = iconPath('spinner.svg');
	const maxSVGWidth = 1600;
	const maxSVGHeight = 760;
	const dispatch = createEventDispatcher();
	const tableShownRowsMax = 20;

	type SVGInputItem = {
		description?: string;
		label: string;
		count: number;
	};

	export let SVGType: string;
	export let currentSVG: string;
	export let currentLevel: number;
	export let SVGWidth: number;
	export let SVGHeight: number;
	export let headlineTitle: string;
	export let headlineTooltip: string;
	export let tableShownRowsMin: number;
	export let maxStoreValue = false;
	export let showLogarithmStoreValue = false;
	export let showChartStoreValue = true;
	export let showLegend: boolean = true;

	let dataPasser: LensDataPasser;

	let primaryColorRGB: { r: string; g: string; b: string };
	let currentSVGWidth = SVGWidth;
	let currentSVGHeight = SVGHeight;
	let inputArray: SVGInputItem[];
	let maxCount: number;
	let svgHost: HTMLDivElement | null = null;
	let svgRoot: SVGSVGElement | null = null;
	let mapTable: import('datatables.net').Api<unknown> | null = null;
	let tableElement: HTMLTableElement | null = null;
	let tableShownRows = tableShownRowsMin;
	let sortingIndex = 1;
	let tableName = SVGType + 'MapTable';
	let mounted = false;
	let loadedSvgPath = '';
	let mapAvailable = true;
	$: showMap = mapAvailable && showChartStoreValue;
	let currentCatalog = '';
	let exportContext: ExportContext = {};
	let exportLoading = true;
	let tooltipText = '';
	let currentColor = '';
	let tooltip: HTMLElement | null = null;
	let oldSVG_level2 = '';
	let oldSVG_level3 = '';
	let maxLevel: number;
	let isToggled: boolean = false;
	let columns: { data: string }[];
	let headers: string[];

	// verhindert, dass veraltete async-Läufe noch einfärben
	let loadToken = 0;
	let refreshRevision = 0;
	let filterRefreshing = false;

	$: if (mounted && !filterRefreshing && svgHost && currentSVG && currentSVG !== loadedSvgPath) {
		loadedSvgPath = currentSVG;
		void loadInlineSvg(currentSVG);
	}

	userStore.subscribe((value: { primaryColorRGB: { r?: string; g?: string; b?: string } }) => {
		primaryColorRGB = {
			r: value.primaryColorRGB?.r ?? '0',
			g: value.primaryColorRGB?.g ?? '0',
			b: value.primaryColorRGB?.b ?? '0'
		};
	});

	let filter = JSON.stringify({ operand: 'OR', children: [] });

	onMount(async () => {
		const token = ++loadToken;
		await import('@samply/lens');
		if (token !== loadToken) return;

		if (filterActive) {
			filter = JSON.stringify(dataPasser.getAstAPI());
		}
		filter = JSON.stringify(await addUserFilter(JSON.parse(filter)));

		await dynamicSVG();
		if (token !== loadToken) return;
		await loadDataForTableOnly(token);
		if (token !== loadToken) return;
		mounted = true;
		unsubscribeFilterRefresh = subscribeFilterRefresh(refreshSvgData);
		await tick();

		// SVG selbst lädt danach über on:load
		setMaxLevel();
	});

	let unsubscribeFilterRefresh: (() => void) | undefined;
	async function refreshSvgData() {
		const revision = ++refreshRevision;
		const token = ++loadToken;
		filterRefreshing = true;
		exportLoading = true;
		try {
			const activeFilter = filterActive ? dataPasser.getAstAPI() : { operand: 'OR', children: [] };
			const nextFilter = JSON.stringify(await addUserFilter(activeFilter));
			if (token !== loadToken) return;
			if (nextFilter !== filter && !(await dynamicSVG(token, nextFilter))) return;
			if (token !== loadToken) return;
			filter = nextFilter;
			loadedSvgPath = currentSVG;
			await loadInlineSvg(currentSVG);
		} finally {
			if (revision === refreshRevision) filterRefreshing = false;
		}
	}
	onDestroy(() => {
		unsubscribeFilterRefresh?.();
		refreshRevision++;
		loadToken++;
		mapTable?.destroy();
	});

	async function dynamicSVG(token = loadToken, requestedFilter = filter) {
		const directory = {
			diagnosis: 'diagnosisBodymap', patient: 'patientWorldMaps', therapy: 'radiationMap'
		}[SVGType];
		if (!directory) return true;
		let nextLevel = 1;
		let nextSVG = publicAssetPath(`/svg/${directory}/level1.svg`);
		let nextParentLevel2 = '';
		let nextParentLevel3 = '';
		try {
			if (SVGType === 'diagnosis') {
				const result = await getDiagnosisBarChart(
					{
						genderWise: false,
						group: 'ICD_ICD10Group',
						abscissa: 'none'
					},
					requestedFilter
				);
				if (token !== loadToken) return;

				if (result.groups.length === 1) {
					const groupSVG = publicAssetPath(
						`/svg/diagnosisBodymap/level2_${replaceUmlauts(
							result.groups[0].label
						)}.svg`
					);
					nextLevel = 2;
					nextSVG = groupSVG;
					const result2 = await getDiagnosisBarChart(
						{
							genderWise: false,
							group: 'ICD_ICD10_3',
							abscissa: 'none'
						},
						requestedFilter
					);
					if (token !== loadToken) return;

					if (result2.groups.length === 1) {
						const detailSVG = publicAssetPath(
							`/svg/diagnosisBodymap/level3_${replaceUmlauts(
								result2.groups[0].label
							)}.svg`
						);
						nextParentLevel2 = nextSVG;
						nextLevel = 3;
						nextSVG = detailSVG;
					}
				}
			} else if (SVGType === 'patient') {
				let result = await getPatientCohortMapChart('countryCode', requestedFilter);
				if (token !== loadToken) return;
				result = result.filter((item) => item.label !== null);

				if (result.length === 1 && result[0].label) {
					nextLevel = 2;
					nextSVG = publicAssetPath(
						`/svg/patientWorldMaps/level${nextLevel}_${replaceUmlauts(result[0].label)}.svg`
					);
					let result2 = await getPatientCohortMapChart('state', requestedFilter);
					if (token !== loadToken) return;
					result2 = result2.filter((item) => item.label !== null);

					if (result2.length === 1 && result2[0].label) {
						nextParentLevel2 = nextSVG;
						nextLevel = 3;
						nextSVG = publicAssetPath(
							`/svg/patientWorldMaps/level${nextLevel}_${replaceUmlauts(result2[0].label)}.svg`
						);
						let result3 = await getPatientCohortMapChart('county', requestedFilter);
						if (token !== loadToken) return;
						result3 = result3.filter((item) => item.label !== null);

						if (result3.length === 1 && result3[0].label) {
							nextParentLevel3 = nextSVG;
							nextLevel = 4;
							nextSVG = publicAssetPath(
								`/svg/patientWorldMaps/level4_${replaceUmlauts(result3[0].label)}.svg`
							);
						}
					}
				}
			} else if (SVGType === 'therapy') {
				const result = await getTherapyRadiationMap('radiation_supArea', requestedFilter);
				if (token !== loadToken) return;
				const filteredResult = result.filter((item) => item.label !== null && item.label !== '');
				if (filteredResult.length === 1) {
					nextLevel = 2;
					nextSVG = publicAssetPath(
						`/svg/radiationMap/level${nextLevel}_${replaceUmlauts(filteredResult[0].label)}.svg`
					);
				}
			}

			if (token !== loadToken) return;
			// Commit navigation only after all responses for this filter have arrived.
			// During refresh, the caller owns the load; suppress a duplicate reactive load.
			if (mounted) loadedSvgPath = nextSVG;
			currentLevel = nextLevel;
			currentSVG = nextSVG;
			oldSVG_level2 = nextParentLevel2;
			oldSVG_level3 = nextParentLevel3;
			currentColor = '';
			setCatalog();
			return true;
		} catch (_e) {
			return false;
		}
	}

	async function loadDataForTableOnly(token?: number) {
		setCatalog();
		switch (SVGType) {
			case 'therapy':
				await processRadiation(token);
				break;
			case 'metastasis':
				await processMetastasis(token);
				break;
			case 'patient':
				await processGeo(token);
				break;
			case 'diagnosis':
				await processDiagnosis(token);
				break;
			default:
				break;
		}
	}

	async function initializeSVG(): Promise<void> {
		const root = svgRoot;
		if (!root || !inputArray?.length) return;
		const token = loadToken;
		const wasLoading = exportLoading;
		exportLoading = true;

		maxCount = Math.max(...inputArray.map((item) => item.count));

		recolor(root);
		await addLegend(root);

		isToggled = false;
		setMaxLevel();
		if (!wasLoading && token === loadToken && root === svgRoot) exportLoading = false;
	}

	function normalizeSvgViewport(svg: SVGSVGElement): void {
		if (!svg.getAttribute('viewBox')) {
			const sourceWidth = Number.parseFloat(svg.getAttribute('width') ?? '') || SVGWidth;
			const sourceHeight = Number.parseFloat(svg.getAttribute('height') ?? '') || SVGHeight;
			svg.setAttribute('viewBox', `0 0 ${sourceWidth} ${sourceHeight}`);
		}

		svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
		svg.setAttribute('width', '100%');
		svg.setAttribute('height', '100%');
		svg.style.width = '100%';
		svg.style.height = '100%';
		svg.style.display = 'block';
		svg.style.overflow = 'hidden';
		svg.style.setProperty('background', 'transparent', 'important');
	}

	function getSvgElementById(root: SVGSVGElement | null, id: string): SVGElement | null {
		if (!root || !id?.trim()) return null;
		return root.querySelector<SVGElement>(`#${CSS.escape(id)}`);
	}

	async function loadInlineSvg(source: string): Promise<void> {
		const host = svgHost;
		if (!host) return;

		const token = ++loadToken;
		const requestedLevel = Number(currentLevel);
		exportLoading = true;
		try {
			const response = await fetch(source);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);

			const parsedDocument = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
			if (parsedDocument.querySelector('parsererror')) throw new Error('Invalid SVG document');

			parsedDocument.querySelectorAll('script, foreignObject').forEach((element) => element.remove());
			const parsedSvg = parsedDocument.documentElement;
			if (parsedSvg.tagName.toLowerCase() !== 'svg' || token !== loadToken) return;

			const root = document.importNode(parsedSvg, true) as SVGSVGElement;
			normalizeSvgViewport(root);
			const mount = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
			mount.replaceChildren(root);
			svgRoot = root;
			mapAvailable = true;
		} catch (error) {
			if (token !== loadToken) return;
			console.warn('SVG map unavailable; showing its data table:', source, error);
			host.shadowRoot?.replaceChildren();
			svgRoot = null;
			mapAvailable = false;
		}

		const loadedRoot = svgRoot;

		try {
			if (loadedRoot) await handleSvgLoad(loadedRoot, token);
			else await loadDataForTableOnly(token);
			if (token !== loadToken || source !== currentSVG || requestedLevel !== Number(currentLevel)) return;
			exportContext = {
				filterActive: true,
				filter,
				selection: {
					collection: SVGType, currentSVG: source, currentLevel: requestedLevel,
					currentCatalog, showLegend
				}
			};
			exportLoading = false;
		} catch (error) {
			if (token !== loadToken) return;
			console.error('Failed to initialize SVG map:', source, error);
		}
	}

	async function handleSvgLoad(root: SVGSVGElement, token: number): Promise<void> {
		await tick();
		if (token !== loadToken) return;

		applySvgTextTheme(root);

		setCatalog();

		switch (SVGType) {
			case 'therapy':
				await processRadiation(token);
				break;
			case 'metastasis':
				await processMetastasis(token);
				break;
			case 'patient':
				await processGeo(token);
				break;
			case 'diagnosis':
				await processDiagnosis(token);
				break;
			default:
				break;
		}

		if (token !== loadToken) return;

		if (isToggled) {
			recolor(root);
			await addLegend(root);
			isToggled = false;
		}

		setMaxLevel();
	}

	function setCatalog() {
		currentLevel = Number(currentLevel);

		if (SVGType === 'diagnosis') {
			switch (currentLevel) {
				case 1:
					currentCatalog = 'ICD_ICD10Group';
					break;
				case 2:
					currentCatalog = 'ICD_ICD10_3';
					break;
				case 3:
					currentCatalog = 'ICD_ICD10';
					break;
				default:
					break;
			}
		}

		if (SVGType === 'patient') {
			switch (currentLevel) {
				case 1:
					currentCatalog = 'countryCode';
					break;
				case 2:
					currentCatalog = 'state';
					break;
				case 3:
					currentCatalog = 'county';
					break;
				case 4:
					currentCatalog = 'postalCode';
					break;
				default:
					break;
			}
		}

		if (SVGType === 'therapy') {
			switch (currentLevel) {
				case 1:
					currentCatalog = 'radiation_supArea';
					break;
				case 2:
					currentCatalog = 'radiation_subArea';
					break;
				default:
					break;
			}
		}
	}

	function setMaxLevel() {
		switch (SVGType) {
			case 'patient':
				maxLevel = 4;
				break;
			case 'diagnosis':
				maxLevel = 3;
				break;
			case 'therapy':
				maxLevel = 2;
				break;
			default:
				maxLevel = 1;
				break;
		}
	}

	async function processGeo(token?: number) {
		setCatalog();
		const result = await getPatientCohortMapChart(currentCatalog, filter);
		if (token && token !== loadToken) return;

		inputArray = (result || []).filter((x) => x.label != null);
		await processSVGColoring(inputArray, token);
	}

	async function processMetastasis(token?: number) {
		currentCatalog = 'metastasisLocation';
		const result = await getTNMBodyMap('all', filter);
		if (token && token !== loadToken) return;

		inputArray = result;
		await processSVGColoring(inputArray, token);
	}

	async function processRadiation(token?: number) {
		setCatalog();
		const result = await getTherapyRadiationMap(currentCatalog, filter);
		if (token && token !== loadToken) return;

		inputArray = result;
		await processSVGColoring(inputArray, token);
	}

	async function processDiagnosis(token?: number) {
		setCatalog();
		const result = await getDiagnosisBarChart(
			{
				genderWise: false,
				group: currentCatalog,
				abscissa: 'none'
			},
			filter
		);

		if (token && token !== loadToken) return;

		inputArray = result.groups.flatMap((group: { description: string; label: string; count: number[] }) =>
			result.category.map((_category: unknown, index: number) => ({
				description: group.description,
				label: group.label,
				count: group.count[index]
			}))
		);

		await processSVGColoring(inputArray, token);
	}

	async function processSVGColoring(inputArray: SVGInputItem[], token?: number) {
		switch (currentCatalog) {
			case 'ICD_ICD10Group':
				break;
			case 'ICD_ICD10_3':
				break;
			case 'ICD_ICD10':
				break;
			case 'countryCode':
				break;
			case 'postalCode':
				break;
			case 'radiation_supArea':
				break;
			case 'radiation_subArea':
				break;
			default:
				break;
		}

		const tableInput = inputArray.map(({ description, label, count, ...rest }) => ({
			...rest,
			label: label ?? '',
			longText: description ?? '',
			count: count ?? 0
		}));

		if (
			currentCatalog.startsWith('ICD') ||
			currentCatalog === 'countryCode' ||
			currentCatalog === 'postalCode' ||
			currentCatalog.startsWith('radiation')
		) {
			columns = [{ data: 'label' }, { data: 'longText' }, { data: 'count' }];
			headers = ['Label', get(t)('longText'), get(t)('count')];
		} else {
			columns = [{ data: 'label' }, { data: 'count' }];
			headers = ['Label', get(t)('count')];
		}

		await tick();

		if (token && token !== loadToken) return;
		if (tableElement?.isConnected) {
			mapTable = createTable(
				SVGType,
				dataPasser,
				tableName,
				tableInput,
				columns,
				tableShownRows,
				sortingIndex,
				null,
				true,
				{ cellClickHandlers: { label: handleMapTableRowClick, longText: handleMapTableRowClick } }
			);
		}

		if (token && token !== loadToken) return;

		maxCount = Math.max(...inputArray.map((item) => item.count));

		const activeRoot = svgRoot;
		if (!activeRoot) return;

		applySvgTextTheme(activeRoot);

		inputArray.forEach(({ label, count, description }) => {
			const color = calculateHeatmapColor(count, maxCount);
			const pathElement = getSvgElementById(activeRoot, label);

			if (pathElement) {
				pathElement.addEventListener('mouseenter', (event: MouseEvent) =>
					onMouseOver(label, count, event, description)
				);
				pathElement.addEventListener('mousemove', positionTooltip);
				pathElement.addEventListener('mouseleave', () => onMouseOut(label));
				pathElement.addEventListener('click', () => handleClick(label, description ?? ''));
				changePathColor(label, color);
			} else {
				console.warn('SVG element fehlt:', label);
			}
		});

		await addLegend(activeRoot);
	}

	function interpolateColor(
		startColor: { r: number; g: number; b: number },
		endColor: { r: number; g: number; b: number },
		factor: number
	): string {
		const r = Math.round(startColor.r + (endColor.r - startColor.r) * factor);
		const g = Math.round(startColor.g + (endColor.g - startColor.g) * factor);
		const b = Math.round(startColor.b + (endColor.b - startColor.b) * factor);
		return `rgb(${r}, ${g}, ${b})`;
	}

	function calculateHeatmapColor(count: number, maxCount: number): string {
		const whiteColor = { r: 255, g: 255, b: 255 };
		const primaryR = parseInt(primaryColorRGB.r, 10);
		const primaryG = parseInt(primaryColorRGB.g, 10);
		const primaryB = parseInt(primaryColorRGB.b, 10);
		const normalizedValue = calculateBrightness(count, maxCount);
		return interpolateColor(whiteColor, { r: primaryR, g: primaryG, b: primaryB }, normalizedValue);
	}

	function calculateBrightness(count: number, maxCount: number): number {
		if (showLogarithmStoreValue) {
			if (count <= 0 || maxCount <= 0) return 0;
			const logCount = Math.log(count);
			const logMaxCount = Math.log(maxCount);
			return Math.min(logCount / logMaxCount, 1);
		} else {
			return maxCount > 0 ? count / maxCount : 0;
		}
	}

	function changePathColor(pathId: string, color: string) {
		const pathElement = getSvgElementById(svgRoot, pathId);
		if (pathElement) {
			(pathElement as SVGPathElement).style.fill = color;
		}
	}

	function applySvgTextTheme(root: SVGSVGElement) {
		if (!document.body.classList.contains('dark-mode')) return;

		const textColor =
			getComputedStyle(document.body).getPropertyValue('--chart-text-color').trim() || 'white';
		root.querySelectorAll<SVGElement>('text, tspan').forEach((element) => {
			element.style.setProperty('fill', textColor, 'important');
			element.style.setProperty('stroke', 'none', 'important');
		});
	}

	function recolor(root: SVGSVGElement | null) {
		if (!root || !inputArray?.length) return;

		inputArray.forEach(({ label, count }) => {
			const color = calculateHeatmapColor(count, maxCount);
			const pathElement = getSvgElementById(root, label);
			if (pathElement) {
				(pathElement as SVGPathElement).style.fill = color;
			}
		});
	}

	function onMouseOver(label: string, count: number, event: MouseEvent, description?: string) {
		const pathElement = getSvgElementById(svgRoot, label);
		if (!pathElement || !event || !('pageX' in event)) return;

		currentColor = window.getComputedStyle(pathElement).fill;

		const rgbParts = currentColor.match(/\d+/g) || ['0', '0', '0'];
		const r = parseInt(rgbParts[0], 10);
		const g = parseInt(rgbParts[1], 10);
		const b = parseInt(rgbParts[2], 10);

		const newOpacity = 0.5;
		const newColor = `rgba(${r}, ${g}, ${b}, ${newOpacity})`;
		changePathColor(label, newColor);

		const logText = showLogarithmStoreValue ? `(log: ${Math.log(count)})` : '';
		tooltipText = description
			? `${
					SVGType === 'therapy' ? `oBDS Zielgebietsschlüssel ${label}` : label
			  } ➔ ${count} ${logText}<hr>${insertLineBreaks(description)}`
			: `${
					SVGType === 'therapy' ? `oBDS Zielgebietsschlüssel ${label}` : label
			  } ➔ ${count} ${logText}`;

		if (tooltip) {
			tooltip.innerHTML = tooltipText;
			tooltip.style.cssText = 'display:block;visibility:hidden;left:0;top:0;';
			if (typeof tooltip.showPopover === 'function' && !tooltip.matches(':popover-open')) {
				tooltip.showPopover();
			}
			positionTooltip(event);
		}
	}

	function positionTooltip(event: MouseEvent) {
		if (!tooltip || typeof window === 'undefined') return;
		const tooltipRect = tooltip.getBoundingClientRect();
		tooltip.style.cssText = createPointerTooltipStyle(
			event.clientX,
			event.clientY,
			tooltipRect,
			window.innerWidth,
			window.innerHeight
		);
	}

	function onMouseOut(label: string) {
		if (tooltip) {
			if (typeof tooltip.hidePopover === 'function' && tooltip.matches(':popover-open')) {
				tooltip.hidePopover();
			}
			tooltip.style.display = 'none';
		}
		if (currentColor !== '') {
			changePathColor(label, currentColor);
		}
	}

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
		parentGroupCode: string;
	};

	const addItem = (queryObject: QueryItem): void => {
		addChartQueryItem(dataPasser, queryObject, get(userStore).currentFilter);
	};

	function handleMapTableRowClick(row: Record<string, unknown>) {
		if (typeof row.label !== 'string' || !row.label.trim()) return;
		return handleClick(row.label, typeof row.longText === 'string' ? row.longText : '');
	}

	async function handleClick(label: string, description: string) {
		trackUsageEvent({
			type: 'MODULE_INTERACTION',
			targetType: 'VISUALIZATION',
			module: `${SVGType}:map`
		});
		trackUsageEvent({ type: 'FILTER_CHANGE', module: SVGType });
		currentLevel = Number(currentLevel);

		if (currentLevel < maxLevel) currentColor = '';

		let lensLabel = label;
		if (currentCatalog === 'radiation_areaGrouped') {
			lensLabel = description;
		}

		const queryItem: QueryItem = {
			id: 'Random generierte UUID',
			key: currentCatalog,
			name: 'childCategorie.name',
			system: SVGType,
			type: 'EQUALS',
			values: [
				{
					name: lensLabel,
					value: lensLabel,
					queryBindId: 'Auch eine random UUID',
					parentGroupCode: ''
				}
			]
		};

		addItem(queryItem);
		void copyFilterValue(lensLabel);
		reloadOnly();

		if (currentLevel < maxLevel) {
			if (label === 'Berlin' || label === 'Bremen' || label === 'Hamburg') currentLevel += 2;
			else currentLevel += 1;

			updateSVG(currentLevel);

			const svgDir = currentSVG.match(/\/svg\/([^/]+)/)?.[1];
			const nextSVG = publicAssetPath(
				`/svg/${svgDir}/level${currentLevel}_${replaceUmlauts(label)}.svg`
			);
			// Data levels remain navigable even when there is no SVG for this category.
			// The loader switches to its table instead of rolling back to the parent.
			currentSVG = nextSVG;
		}
	}

	function updateSVG(currentLevel: number) {
		switch (currentLevel) {
			case 3:
				oldSVG_level2 = currentSVG;
				break;
			case 4:
				oldSVG_level3 = currentSVG;
				if (oldSVG_level2 === '') oldSVG_level2 = oldSVG_level3;
				break;
			default:
				break;
		}
	}

	async function navigateBack() {
		currentLevel = Number(currentLevel);

		if (currentLevel > 1) {
			currentLevel--;
			updateCurrentSVGForNavigation();
		}
	}

	function updateCurrentSVGForNavigation() {
		if (
			currentSVG.includes('Berlin') ||
			currentSVG.includes('Bremen') ||
			currentSVG.includes('Hamburg')
		) {
			currentLevel--;
		}

		switch (currentLevel) {
			case 1:
				currentSVG = publicAssetPath(`/svg/${currentSVG.match(/\/svg\/([^/]+)/)?.[1]}/level1.svg`);
				break;
			case 2:
				currentSVG = oldSVG_level2;
				break;
			case 3:
				currentSVG = oldSVG_level3;
				break;
			default:
				break;
		}
	}

	async function addLegend(root: SVGSVGElement | null) {
		if (!showLegend || !root) return;

		await removeLegend();

		if (inputArray && inputArray.length > 0) {
			const svg = d3.select(root);
			if (svg.empty()) return;

			const rectWidth = 15;
			const rectHeight = 15;
			const rectSpacing = 0;
			const padding = 10;
			const textSize = 13;
			const legendTextColor =
				typeof document === 'undefined' ? 'black' : getComputedStyle(document.body).color;

			const rectX = 350;
			const rectY = 15;

			const legendGroup = svg
				.append('g')
				.attr('class', 'legend-group')
				.attr('transform', `rotate(270) translate(-${rectX}, ${rectY})`);

			const legendValues = d3.range(0, 10).map((i) => (i * maxCount) / 9);

			legendGroup
				.selectAll('rect')
				.data(legendValues)
				.enter()
				.append('rect')
				.attr('x', (_d, i) => i * (rectWidth + rectSpacing))
				.attr('y', 0)
				.attr('width', rectWidth)
				.attr('height', rectHeight)
				.attr('fill', (d) => calculateHeatmapColor(d as number, maxCount))
				.style('stroke', 'none');

			legendGroup
				.append('text')
				.attr('x', -padding)
				.attr('y', rectHeight / 2)
				.attr('dy', '0.35em')
				.style('text-anchor', 'end')
				.style('font-size', `${textSize}px`)
				.style('font-weight', 'normal')
				.style('font-family', 'Roboto, sans-serif')
				.style('fill', legendTextColor)
				.style('stroke', legendTextColor)
				.style('stroke-width', '0.2')
				.text(`${get(t)('count')}: 0`);

			legendGroup
				.append('text')
				.attr('x', 10 * (rectWidth + rectSpacing) + padding)
				.attr('y', rectHeight / 2)
				.attr('dy', '0.35em')
				.style('text-anchor', 'start')
				.style('font-size', `${textSize}px`)
				.style('font-weight', 'normal')
				.style('font-family', 'Roboto, sans-serif')
				.style('fill', legendTextColor)
				.style('stroke', legendTextColor)
				.style('stroke-width', '0.2px')
				.text(
					(showLogarithmStoreValue ? 'log(' : '') +
						'' +
						maxCount +
						'' +
						(showLogarithmStoreValue ? ')' : '')
				);
		}
	}

	async function removeLegend() {
		return new Promise<void>((resolve) => {
			const legendGroupDelete = d3.select(svgRoot).select('.legend-group');

			if (!legendGroupDelete.empty()) {
				legendGroupDelete.remove();
			}

			resolve();
		});
	}

	function insertLineBreaks(description: string) {
		const length = 40;
		let result = '';
		let i = 0;

		while (i < description.length) {
			let nextChunk = description.slice(i, i + length);
			if (nextChunk.length < length) {
				result += nextChunk;
				break;
			}

			let lastSpaceIndex = nextChunk.lastIndexOf(' ');
			if (lastSpaceIndex === -1) {
				lastSpaceIndex = length;
			}

			result += nextChunk.slice(0, lastSpaceIndex);
			i += lastSpaceIndex;

			if (i < description.length) {
				result += '<br>';
				if (description[i] === ' ') {
					i++;
				}
			}
		}

		return result;
	}

	function replaceUmlauts(str: string) {
		return str
			.replace(/ä/g, 'ae')
			.replace(/Ä/g, 'Ae')
			.replace(/ö/g, 'oe')
			.replace(/Ö/g, 'Oe')
			.replace(/ü/g, 'ue')
			.replace(/Ü/g, 'Ue')
			.replace(/ß/g, 'ss');
	}

	function handleMaximized(event: { detail: { headlineMaximize: boolean } }) {
		maxStoreValue = event.detail.headlineMaximize;
		dispatch('maximized', { maxStoreValue, headlineMaximize: maxStoreValue });

		setTimeout(() => {
			if (maxStoreValue) {
				currentSVGWidth = maxSVGWidth;
				currentSVGHeight = maxSVGHeight;
				if (mapTable) changeRowCount(mapTable, tableShownRowsMax);
			} else {
				currentSVGWidth = SVGWidth;
				currentSVGHeight = SVGHeight;
				if (mapTable) changeRowCount(mapTable, tableShownRowsMin);
			}
		}, 0);
	}

	function handleChartToggled(event: { detail: { headlineShowChart: boolean } }) {
		showChartStoreValue = event.detail.headlineShowChart;
		dispatch('chartToggled', { showChartStoreValue });
	}

	function handleLogarithmToggled(event: { detail: { headlineInitialLogarithm: boolean } }) {
		showLogarithmStoreValue = event.detail.headlineInitialLogarithm;
		isToggled = true;
		initializeSVG();
		dispatch('logarithmToggled', { showLogarithmStoreValue });
	}
</script>

<div
	class="generic-svg-root"
	class:maximized={maxStoreValue}
	style={`--svg-target-width:${currentSVGWidth}px; --svg-target-height:${currentSVGHeight}px;`}
>
	<Headline
		headlineExportContext={exportContext}
		{headlineTitle}
		{headlineTooltip}
		headlineMaximize={maxStoreValue}
		headlineShowChart={mapAvailable ? showChartStoreValue : null}
		headlineIsChart={showMap}
		headlineInitialTop5={null}
		headlineInputTableData={inputArray}
		headlineInputTableHeader={headers}
		headlineInputTableFields={columns?.map(({ data }) => data === 'longText' ? 'description' : data)}
		headlineInitialLogarithm={mapAvailable ? showLogarithmStoreValue : null}
		headlineChartJSElement={null}
		headlineD3Element={svgRoot}
		headlineLoading={exportLoading || currentSVG !== exportContext.selection?.currentSVG || Number(currentLevel) !== exportContext.selection?.currentLevel}
		on:maximized={handleMaximized}
		on:chartToggled={handleChartToggled}
		on:logarithmToggled={handleLogarithmToggled}
	/>

	<lens-data-passer bind:this={dataPasser}></lens-data-passer>
	<div bind:this={tooltip} class="km-tooltip" popover="manual" role="tooltip" />

	{#if !mounted}
		<div class="loading-view bigSpinnerContainer">
			<button class="bigSpinnerButton">
				<img class="bigSpinner" id="spinner" src={loadingIcon} alt="Spinner" />
			</button>
		</div>
	{/if}

	<div class="svg-content" style={mounted && showMap ? '' : 'display: none;'}>
		<div class="stage">
			<div class="svgWrapper">
				{#if !filterActive && currentLevel > 1}
					<button on:click={() => navigateBack()} class="iconRoundButton" aria-label="Zurück">
						<img src={backIcon} alt="back" class="iconRound" />
					</button>
				{/if}

				<div
					bind:this={svgHost}
					id={SVGType}
					class="bodymap"
					role="img"
					aria-label={headlineTitle}
				></div>
			</div>
		</div>
	</div>

	{#if currentCatalog.startsWith('ICD') || currentCatalog === 'countryCode' || currentCatalog === 'postalCode' || currentCatalog.startsWith('radiation')}
		<div class="data-table bodymap-table" style={!showMap ? '' : 'display: none;'}>
			<div class="data-table bodymap-table">
				<table bind:this={tableElement} id={tableName} class="display" style="width:100%">
					<thead>
						<tr>
							<th>Label</th>
							<th>{$t('longText')}</th>
							<th>{$t('count')}</th>
						</tr>
					</thead>
				</table>
			</div>
		</div>
	{:else}
		<div class="data-table bodymap-table" style={!showMap ? '' : 'display: none;'}>
			<div class="data-table bodymap-table">
				<table bind:this={tableElement} id={tableName} class="display" style="width:100%">
					<thead>
						<tr>
							<th>Label</th>
							<th>{$t('count')}</th>
						</tr>
					</thead>
				</table>
			</div>
		</div>
	{/if}
</div>

<style>
	.generic-svg-root {
		display: flex;
		flex-direction: column;
		width: 100%;
		height: 100%;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.generic-svg-root.maximized {
		height: calc(var(--svg-target-height) + 36px);
		overflow: visible;
	}

	.loading-view,
	.svg-content {
		flex: 1 1 auto;
		width: 100%;
		min-width: 0;
		min-height: 0;
	}

	.loading-view .bigSpinnerButton {
		width: 100%;
		height: 100%;
	}

	.stage {
		display: flex;
		justify-content: center;
		align-items: center;
		width: 100%;
		height: 100%;
		min-width: 0;
		min-height: 0;
	}

	.svgWrapper {
		position: relative;
		width: 100%;
		height: 100%;
		min-width: 0;
		min-height: 0;
		line-height: 0;
	}

	.iconRoundButton {
		position: absolute;
		top: 10px;
		left: 10px;
		z-index: 10;
		background: transparent;
		border: none;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.km-tooltip {
		overflow: auto;
		position: fixed;
		background-color: rgba(0, 0, 0, 0.8);
		color: white;
		padding: 8px 10px;
		border-radius: 5px;
		border: 0;
		font-size: 12px;
		display: none;
		max-width: min(38rem, calc(100vw - 24px));
		max-height: calc(100dvh - 24px);
		white-space: normal;
		line-height: 1.35;
		box-sizing: border-box;
		pointer-events: none;
		z-index: 10000;
		transform: none;
	}

	.km-tooltip:popover-open {
		display: block;
	}

	.iconRound {
		width: 25px;
		height: 25px;
	}

	.bodymap {
		display: block;
		width: 100%;
		height: 100%;
		background: transparent;
	}

	.bodymap :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
		background: transparent !important;
	}

	:global(.bodymap-table) {
		min-width: 0;
		overflow: hidden;
	}

	:global(.bodymap-table .dataTables_wrapper) {
		min-width: 0;
		width: 100%;
		overflow-x: hidden;
	}

	:global(.bodymap-table table.dataTable) {
		width: 100% !important;
	}

	:global(.bodymap-table table.dataTable td),
	:global(.bodymap-table table.dataTable th) {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
