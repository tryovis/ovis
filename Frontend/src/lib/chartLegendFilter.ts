import type { ChartEvent, ChartType, LegendElement, LegendItem } from 'chart.js';

/** Route a pie legend selection through the same filter action as its segment. */
export function filterPieLegend(event: ChartEvent, item: LegendItem, legend: LegendElement<ChartType>) {
	const chart = legend.chart;
	const index = item.index;
	if (index == null || !Number.isInteger(index) || index < 0) return;
	const element = chart.getDatasetMeta(0).data[index];
	if (!element) return;
	chart.options.onClick?.call(chart, event, [{ datasetIndex: 0, index, element }], chart);
}
