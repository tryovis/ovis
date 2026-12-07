<script lang="ts">
	import { createTable, changeRowCount } from '../tableBuilder';
	import { createEventDispatcher, onDestroy, onMount, tick } from 'svelte';
	import Headline from '../components/Headline.svelte';
	import { variantStore } from '../store/variantStore.js';
	import type { LensDataPasser } from '@samply/lens';
	import { filterActiveStore } from '../store/filterActiveStore.js';
	import { addUserFilter } from '../components/UserFilter';
	import { t, locale, locales } from '../store/languageStore';
	import { buildTableHeaders, filterColumnsForImportMode } from '../tableColumnVariants';
	import { withFixedFilter } from '../graphQl/scoped-filter';
	import type { ExportContext } from '$lib/export-context';
	import {
		calculateTableShownRowsForContainer,
		getTablePanel,
		getTablePanelBottom
	} from '../tableRows';
	import {
		fetchAllTableRows,
		fetchTableRows,
		getTableColumnSuggestions,
		getTableCount,
		loadTablePageInParallel,
		type TableColumnFilter,
		type TablePage,
		type TablePageRequest
	} from '../graphQl/table-page';
	import { subscribeFilterRefresh } from '../store/reloadStore';
	import { markTiming, timeAsync } from '$lib/startup-performance';

	let filterActive = true;
	// Abonnieren des filterActiveStore und den Wert aktualisieren
	const unsubscribeFilterActive = filterActiveStore.subscribe((value) => {
		filterActive = value.filterActive; // Hier den Wert direkt zuweisen
	});
	let filter = JSON.stringify({ operand: 'OR', children: [] });

	let importMode: string | undefined;
	const unsubscribeVariant = variantStore.subscribe((value: any) => {
		({ importMode } = value);
	});

	export let columns: any;
	export let collection: string;
	export let countCollection: string | undefined = undefined;
	export let fixedFilter: string | null = null;
	export let getTableData: any;
	export let sortingIndex: number;
	export let tableIdName: string;
	export let headlineTitle: string;
	export let headlineDescription = '';
	export let loadingActive: boolean;
	export let maxStoreValue: boolean;
	// Opt-in: the owning page must show a visible error when a table request fails.
	// Export requests keep their original rejecting fetcher and cannot report a false empty success.
	export let onLoadError: ((error: unknown) => void) | undefined = undefined;
	let dataPasser: LensDataPasser;

	let loading: boolean = true;
	let isPaused: boolean = false;
	let loadingComplete: boolean = true;

	let tableShownRows: number = 0;
	// Tall dashboard panels use their measured capacity, just like maximized tables.
	const tableShownRowsMax = 50;

	let tooltip = '<p><b>' + headlineTitle + '</b><hr></p>';

	let genericTable: any;
	let tableContainer: HTMLDivElement;
	let resizeObserver: ResizeObserver | undefined;
	let tableFitFrame: number | undefined;
	let unsubscribeFilterRefresh: (() => void) | undefined;
	const tableFontSizes = [13, 12, 11, 10];
	const mobileTableFontSizes = [13, 12, 11, 10, 9, 8];

	function usesMobileLandscapeLayout(): boolean {
		return (
			typeof document !== 'undefined' &&
			document.documentElement.dataset.ovisMobileLayout === 'landscape'
		);
	}

	function fitTableToContainer() {
		if (destroyed || !tableContainer?.isConnected) return;
		const table = tableContainer.querySelector('table');
		if (!table) return;

		const availableWidth = tableContainer.clientWidth;
		if (availableWidth <= 0) return;

		const availableFontSizes = usesMobileLandscapeLayout() ? mobileTableFontSizes : tableFontSizes;
		let selectedFontSize = availableFontSizes[availableFontSizes.length - 1];
		for (const fontSize of availableFontSizes) {
			tableContainer.style.setProperty('--generic-table-font-size', `${fontSize}px`);
			// Reading scrollWidth forces layout after changing the font size.
			const requiredWidth = Math.max(table.scrollWidth, tableContainer.scrollWidth);
			selectedFontSize = fontSize;
			if (requiredWidth <= availableWidth + 1) break;
		}

		tableContainer.style.setProperty('--generic-table-font-size', `${selectedFontSize}px`);
		const stillOverflows =
			Math.max(table.scrollWidth, tableContainer.scrollWidth) > availableWidth + 1;
		tableContainer.classList.toggle('table-overflowing', stillOverflows);

		const renderedRow = table.querySelector('tbody tr td:not([colspan])')?.closest('tr');
		const renderedRowHeight = renderedRow?.getBoundingClientRect().height;
		if (renderedRowHeight) {
			applyCurrentTableShownRows(renderedRowHeight);
		}
	}

	function scheduleTableFit() {
		if (destroyed) return;
		if (tableFitFrame != null) cancelAnimationFrame(tableFitFrame);
		tableFitFrame = requestAnimationFrame(() => {
			tableFitFrame = requestAnimationFrame(fitTableToContainer);
		});
	}

	function handleMaximized(event: any) {
		maxStoreValue = event.detail.headlineMaximize;
		dispatch('maximized', { maxStoreValue, headlineMaximize: maxStoreValue });
		tick().then(scheduleTableFit);
	}

	const dispatch = createEventDispatcher();

	$: headers = buildTableHeaders(columns);
	$: exportFields = ['_id', ...columns.map((column: { data?: string }) => column.data ?? '')];

	//console.log("headers", headers);

	let tableData: any[] = [];
	let activePageRequest: TablePageRequest | null = null;
	let exportSnapshot: {
		request: TablePageRequest | null;
		filter: string | null;
		countTarget: string;
		fetchRows: typeof getTableData;
		columns: { data: string; numOfObj: boolean }[];
		rows: Record<string, unknown>[];
	} | null = null;
	const totalCountCache = new Map<string, number>();
	const filteredCountCache = new Map<string, number>();
	let destroyed = false;
	let latestPageRequest = 0;

	function calculateMobileShownRows(rowHeight: number): number | undefined {
		if (!usesMobileLandscapeLayout() || rowHeight <= 0) return undefined;

		const tablePanel = getTablePanel(tableContainer);
		const tableBody = tableContainer.querySelector('tbody');
		if (!tablePanel || !tableBody) return undefined;

		const panelBottom = getTablePanelBottom(tableContainer, maxStoreValue);
		if (panelBottom == null) return undefined;
		const bodyRect = tableBody.getBoundingClientRect();
		const controls = Array.from(
			tableContainer.querySelectorAll<HTMLElement>('.dataTables_info, .dataTables_paginate')
		)
			.map((element) => element.getBoundingClientRect())
			.filter((rect) => rect.height > 0);

		const controlsHeight = controls.length
			? Math.max(...controls.map((rect) => rect.bottom)) -
			  Math.min(...controls.map((rect) => rect.top))
			: 0;
		const panelPaddingBottom = Number.parseFloat(getComputedStyle(tablePanel).paddingBottom) || 0;
		const horizontalScrollbarHeight = Math.max(
			0,
			tableContainer.offsetHeight - tableContainer.clientHeight
		);
		const availableRowsHeight =
			panelBottom -
			panelPaddingBottom -
			bodyRect.top -
			controlsHeight -
			horizontalScrollbarHeight -
			6;

		return Math.max(1, Math.floor(availableRowsHeight / rowHeight));
	}

	function calculateCurrentTableShownRows(rowHeight = 32): number {
		// A hidden sibling panel has no capacity to measure. Keep its existing
		// page size until it is visible again instead of loading a one-row page.
		if (!tableContainer?.clientWidth) return tableShownRows || 10;
		const measuredRows = calculateMobileShownRows(rowHeight);
		return Math.min(
			tableShownRowsMax,
			measuredRows ??
				calculateTableShownRowsForContainer(tableContainer, 10, rowHeight, maxStoreValue)
		);
	}

	function applyCurrentTableShownRows(rowHeight = 32) {
		const nextTableShownRows = calculateCurrentTableShownRows(rowHeight);
		if (nextTableShownRows === tableShownRows) return;

		tableShownRows = nextTableShownRows;
		if (genericTable) changeRowCount(genericTable, tableShownRows);
	}

	async function getActiveFilter() {
		if (filterActive) {
			filter = JSON.stringify(dataPasser.getAstAPI());
		} else {
			filter = JSON.stringify({ operand: 'OR', children: [] });
		}
		return withFixedFilter(JSON.stringify(await addUserFilter(JSON.parse(filter))), fixedFilter);
	}

	async function fetchSuggestions(
		field: string,
		search: string,
		columnFilters: TableColumnFilter[],
		signal: AbortSignal
	) {
		const activeFilter = await getActiveFilter();
		return getTableColumnSuggestions(
			countCollection ?? collection,
			field,
			search,
			activeFilter,
			columnFilters,
			signal
		);
	}

	function prepareTableRows(rows: any[], rowColumns = columns) {
		stringifyArray(rows);

		rowColumns.forEach((column: { numOfObj: boolean; data: string }) => {
			if (
				column.numOfObj &&
				rows[0] &&
				column.data in rows[0] &&
				Array.isArray(rows[0][column.data])
			) {
				rows = rows.map((data) => ({
					...data,
					[column.data]: data[column.data].length
				}));
			}
		});

		return rows;
	}

	async function fetchServerPage(request: TablePageRequest): Promise<TablePage<any>> {
		const pageRequest = ++latestPageRequest;
		activePageRequest = request;
		loading = loadingActive;
		loadingComplete = false;
		const activeFilter = await getActiveFilter();
		const countTarget = countCollection ?? collection;
		const totalCacheKey = activeFilter;
		const filteredCacheKey = `${activeFilter}:${JSON.stringify(request.columnFilters)}`;
		const timingPrefix = `table.${tableIdName}`;
		const page = await timeAsync(`${timingPrefix}.data`, () => loadTablePageInParallel({
			loadRows: () => timeAsync(`${timingPrefix}.rows`, () => fetchTableRows(getTableData, request, activeFilter)),
			loadTotal: async () => {
				const cachedTotal = totalCountCache.get(totalCacheKey);
				if (cachedTotal != null) return cachedTotal;
				const total = await timeAsync(`${timingPrefix}.count`, () => getTableCount(countTarget, activeFilter, []));
				totalCountCache.set(totalCacheKey, total);
				return total;
			},
			loadFiltered:
				request.columnFilters.length === 0
					? undefined
					: async () => {
							const cachedFiltered = filteredCountCache.get(filteredCacheKey);
							if (cachedFiltered != null) return cachedFiltered;
							const filtered = await timeAsync(`${timingPrefix}.filtered-count`, () => getTableCount(
								countTarget,
								activeFilter,
								request.columnFilters
							));
							filteredCountCache.set(filteredCacheKey, filtered);
							return filtered;
					  }
		})).catch((error) => {
			if (!onLoadError) throw error;
			if (!destroyed && pageRequest === latestPageRequest) onLoadError(error);
			return { rows: [], total: 0, filtered: 0 };
		});
		const rows = prepareTableRows(page.rows);

		if (!destroyed && pageRequest === latestPageRequest) {
			tableData = rows;
			loading = false;
			loadingComplete = true;
		}

		return { ...page, rows };
	}

	async function getExportContext(): Promise<ExportContext> {
		const request = activePageRequest ? structuredClone(activePageRequest) : null;
		const selectedTitle = headlineTitle;
		const selectedCollection = collection;
		const selectedCountTarget = countCollection ?? collection;
		const selectedFixedFilter = fixedFilter;
		const active = filterActive;
		const rows = structuredClone(tableData);
		const fetchRows = getTableData;
		const selectedColumns = columns.map(
			({ data, numOfObj }: { data: string; numOfObj: boolean }) => ({ data, numOfObj })
		);
		const rawFilter = active
			? JSON.stringify(dataPasser.getAstAPI())
			: JSON.stringify({ operand: 'OR', children: [] });
		const activeFilter = withFixedFilter(
			JSON.stringify(await addUserFilter(JSON.parse(rawFilter))),
			selectedFixedFilter
		);
		exportSnapshot = {
			request,
			filter: activeFilter,
			countTarget: selectedCountTarget,
			fetchRows,
			rows,
			columns: selectedColumns
		};
		return {
			title: selectedTitle,
			filterActive: true,
			filter: activeFilter,
			selection: {
				collection: selectedCollection,
				fixedFilter: selectedFixedFilter,
				requestedFilterActive: active,
				columnFilters: request?.columnFilters ?? [],
				sortField: request?.sortField ?? null,
				sortDirection: request?.sortDirection ?? null
			}
		};
	}

	function refreshTableData() {
		latestPageRequest += 1;
		totalCountCache.clear();
		filteredCountCache.clear();
		loading = loadingActive;
		loadingComplete = false;
		genericTable?.ajax?.reload(null, false);
	}

	async function getExportTableData(
		onProgress: (loadedRows: number, expectedRows: number) => void
	): Promise<Record<string, unknown>[]> {
		if (!exportSnapshot) await getExportContext();
		const snapshot = exportSnapshot!;
		if (!snapshot.request) return snapshot.rows;
		const activeFilter = snapshot.filter;
		const totalRows = await getTableCount(
			snapshot.countTarget,
			activeFilter,
			snapshot.request.columnFilters
		);
		const rows = await fetchAllTableRows({
			baseRequest: snapshot.request,
			totalRows,
			pageSize: 1000,
			onProgress,
			fetchPage: (request) => fetchTableRows(snapshot.fetchRows, request, activeFilter)
		});

		return prepareTableRows(rows, snapshot.columns);
	}

	onMount(async () => {
		await timeAsync(`table.${tableIdName}.code`, () => import('@samply/lens'));
		if (destroyed) return;
		tableIdName = 'generic_' + tableIdName;
		await tick();
		if (destroyed) return;
		//console.log("table ID", tableIdName);

		columns = filterColumnsForImportMode(columns, importMode);
		await tick();

		calculateTooltip();

		tableShownRows = calculateCurrentTableShownRows();

		genericTable = createTable(
			collection,
			dataPasser,
			tableIdName,
			tableData,
			columns,
			tableShownRows,
			//truncateLength,
			sortingIndex,
			null,
			true,
			{ fetchPage: fetchServerPage, fetchSuggestions, fixedFilter }
		);
		genericTable.on('draw.dt.genericTableFit', scheduleTableFit);
		genericTable.on('draw.dt.startupTiming', () => {
			if (loading || !loadingComplete || destroyed) return;
			markTiming(`table.${tableIdName}.first-draw`);
			markTiming('content.first-table-draw');
		});

		scheduleTableFit();
		unsubscribeFilterRefresh = subscribeFilterRefresh(refreshTableData);

		const tablePanel = getTablePanel(tableContainer);
		if (tablePanel && typeof ResizeObserver !== 'undefined') {
			resizeObserver = new ResizeObserver(scheduleTableFit);
			resizeObserver.observe(tablePanel);
			const content = tablePanel.closest('.content-view');
			if (content) resizeObserver.observe(content);
		}
	});

	onDestroy(() => {
		destroyed = true;
		latestPageRequest += 1;
		latestPageRequest += 1;
		unsubscribeFilterRefresh?.();
		resizeObserver?.disconnect();
		if (tableFitFrame != null) cancelAnimationFrame(tableFitFrame);
		genericTable?.off('draw.dt.genericTableFit', scheduleTableFit);
		genericTable?.off('draw.dt.startupTiming');
		genericTable?.destroy();
		genericTable = null;
		unsubscribeFilterActive();
		unsubscribeVariant();
	});

	function calculateTooltip() {
		tooltip = '<p><b>' + headlineTitle + '</b><hr></p>';
		if (headlineDescription) tooltip += '<p>' + headlineDescription + '</p><hr>';
		columns.forEach((entry: any) => {
			if (entry.sup != null)
				// Superscript
				tooltip += entry.header + '<sup>' + entry.sup + '</sup> = ' + entry.tooltip + '<br>';
			// Füge die Tooltip-Informationen hinzu
			else tooltip += entry.header + ' = ' + entry.tooltip + '<br>'; // Füge die Tooltip-Informationen hinzu
		});
		tooltip += '<hr><p><i>' + $t('infoButton') + '</i></p>';
	}

	function stringifyArray(remainingData: any[]) {
		remainingData.forEach((element) => {
			if (element.complication) {
				element.complication = element.complication
					.map((value: any) => `${value.complication}${value.grade ? `:${value.grade}` : ''}`)
					.join(', ');
			} else if (element.substance) {
				element.substance = element.substance.map((value: any) => value.substance).join(', ');
			} else if (element.ops) {
				element.ops = element.ops.map((value: any) => value.ops).join(', ');
			}
		});
		return remainingData;
	}
</script>

<Headline
	{headlineTitle}
	headlineTooltip={tooltip}
	headlineMaximize={maxStoreValue}
	headlineShowChart={null}
	headlineIsChart={false}
	headlineInitialTop5={null}
	headlineInitialLogarithm={null}
	headlineInputTableData={tableData}
	headlineGetTableDataForExport={getExportTableData}
	headlineGetExportContext={getExportContext}
	headlineInputTableHeader={headers}
	headlineInputTableFields={exportFields}
	headlineChartJSElement={null}
	headlineD3Element={null}
	headlineLoading={loadingActive && loading}
	headlineIsPaused={isPaused}
	headlineLoadingComplete={loadingComplete}
	on:maximized={handleMaximized}
/>
<lens-data-passer bind:this={dataPasser} />
<div class="data">
	<div class="data-table" bind:this={tableContainer}>
		<table id={tableIdName} class="display" style="width: 100%;">
			<thead>
				<tr>
					{#each columns as column}
						<th
							class={column.headerClass || ''}
							class:dateColumn={column.date}
							title={column.headerTooltip}
						>
							{column.header}{#if column.sup != null}<sup style="padding:0;margin:0;"
									>{column.sup}</sup
								>{/if}
						</th>
					{/each}
				</tr>
			</thead>
		</table>
	</div>
</div>

<style>
	@import 'datatables.net-dt/css/jquery.dataTables.css';

	.data,
	.data-table {
		min-width: 0;
		max-width: 100%;
	}

	.data-table {
		--generic-table-font-size: 13px;
		overflow-x: auto;
		font-size: var(--generic-table-font-size);
	}

	.data-table :global(.dataTables_wrapper),
	.data-table :global(table.dataTable) {
		font-size: inherit;
	}

	.data-table :global(input) {
		min-width: 0;
		font-size: inherit;
		box-sizing: border-box;
	}

	/* Keep every control visible inside narrow diagnosis/detail panels. */
	.data-table :global(.dataTables_wrapper .dataTables_paginate) {
		max-width: 100%;
		box-sizing: border-box;
	}

	.data-table :global(.dataTables_wrapper .dataTables_paginate .paginate_button) {
		min-width: 1.5em;
		margin-left: 1px;
		padding: 0.35em 0.6em;
	}
</style>
