import { TrendChartSeries, TrendRow } from './trend-chart';

export type TrendChartWidgetTooltipState = {
  chartId: TrendChartSeries;
  x: number;
  y: number;
  pointX: number;
  pointY: number;
  lines: readonly string[];
  rows?: TrendRow[];
} | null;
