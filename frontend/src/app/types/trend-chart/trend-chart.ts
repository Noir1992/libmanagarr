export type TrendChartSeries = 'media' | 'storage' | `watch-${number}`;
export type TrendLine = { id: string; name: string; color: string };
export type TrendRow = TrendLine & { watched: number; total: number; percentage: string; y: number | null };
export type TrendTable = { lines: TrendLine[]; filterLabel: string; firstColumn: string; totalColumn: string };

export type TrendChartPoint = {
  x: number;
  y: number;
  color: string;
  tooltipLines: readonly string[];
  occurredAt: string;
  rows?: TrendRow[];
};

export type TrendChartTick = {
  y: number;
  label: string;
};

export type TrendChartLabel = {
  x: number;
  label: string;
  anchor: 'start' | 'middle' | 'end';
};

export type TrendChartModel = {
  viewportKey?: object;
  duration?: number;
  resolution?: string;
  windowModel?: (start: number, end: number) => Pick<TrendChartModel, 'points' | 'xLabels' | 'resolution'>;
  points: readonly TrendChartPoint[];
  linePath: string;
  table?: TrendTable;
  areaPath: string | null;
  yTicks: readonly TrendChartTick[];
  xLabels: readonly TrendChartLabel[];
};
