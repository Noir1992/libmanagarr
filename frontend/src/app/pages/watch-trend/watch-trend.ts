import { trendWindow } from '../../utils/trend-window';
import { TrendChartModel, TrendLine, TrendRow } from '../../types/trend-chart/trend-chart';
import { AppI18nService } from '../../services/app-i18n.service';

type Count = { watched: number; total: number };
type Totals = { movies: Count; episodes: Count };
type UserTotals = { id: string; name: string; library: Totals; requests: Totals | null };
export type WatchPoint = { estimated?: boolean; occurredAt: string; library: Totals; users: UserTotals[] };
type Metric = keyof Totals | 'total';
type Scope = 'library' | 'users' | 'requestTotals' | 'requests';

export const charts = [
  ['watch.media', 'library', 'total'],
  ['watch.perUser', 'users', 'total'],
  ['watch.moviesByUser', 'users', 'movies'],
  ['watch.seriesByUser', 'users', 'episodes'],
  ['watch.own', 'requestTotals', 'total'],
  ['watch.ownByUser', 'requests', 'total'],
  ['watch.ownMovies', 'requests', 'movies'],
  ['watch.ownSeries', 'requests', 'episodes'],
] as const;

export function count(totals: Totals, metric: Metric): Count {
  if (metric !== 'total') return totals[metric];
  return { watched: totals.movies.watched + totals.episodes.watched, total: totals.movies.total + totals.episodes.total };
}

function requestTotals(users: UserTotals[]): Totals | null {
  let totals: Totals | null = null;
  for (const { requests } of users) {
    if (!requests) continue;
    totals ??= { movies: { watched: 0, total: 0 }, episodes: { watched: 0, total: 0 } };
    for (const type of ['movies', 'episodes'] as const) {
      totals[type].watched += requests[type].watched;
      totals[type].total += requests[type].total;
    }
  }
  return totals;
}

function userColor(id: string): string {
  const hash = Array.from(id).reduce((current, c) => Math.trunc(Math.imul(current, 31) + c.charCodeAt(0)), 0);
  return 'hsl(' + Math.abs((hash * 137.508) % 360) + ' 65% 49%)';
}

export function buildWatchChart(
  points: WatchPoint[],
  scope: Scope,
  metric: Metric,
  i18n: AppI18nService,
  formatDate: (date: string) => string,
): TrendChartModel {
  const lines = new Map<string, TrendLine>();
  const percent = percentageFormat(i18n.locale());
  const byMedia = scope === 'library' || scope === 'requestTotals';
  const requested = scope === 'requests' || scope === 'requestTotals';
  function row(id: string, name: string, color: string, value: Count): TrendRow {
    lines.set(id, { id, name, color });
    return {
      id,
      name,
      color,
      ...value,
      percentage: percentage(value, percent),
      y: value.total ? 304 - (280 * value.watched) / value.total : null,
    };
  }
  function rows(point: WatchPoint): TrendRow[] {
    if (byMedia) {
      const totals = requested ? requestTotals(point.users) : point.library;
      if (!totals) return [];
      return [
        row('total', i18n.t('watch.total'), 'var(--theme-accent)', count(totals, 'total')),
        row('movies', i18n.t('watch.movies'), '#df8528', totals.movies),
        row('episodes', i18n.t('watch.series'), '#18a37c', totals.episodes),
      ];
    }
    return point.users.flatMap((user) => {
      const totals = requested ? user.requests : user.library;
      if (!totals || (requested && !totals.movies.total && !totals.episodes.total)) return [];
      return [row(user.id, user.name, userColor(user.id), count(totals, metric))];
    });
  }
  const times = points.map((p) => Date.parse(p.occurredAt));
  const first = times[0];
  const duration = times[times.length - 1] - first;
  // Include intermittent users even when their observations are hidden by a daily bucket.
  if (!byMedia) {
    for (const point of points) {
      for (const user of point.users) {
        if (requested && !user.requests?.movies.total && !user.requests?.episodes.total) continue;
        if (!lines.has(user.id)) lines.set(user.id, { id: user.id, name: user.name, color: userColor(user.id) });
      }
    }
  }
  function windowModel(start: number, end: number) {
    const from = first + Math.round(start * duration);
    const to = first + Math.round(end * duration);
    const { samples, resolution } = trendWindow(points, times, from, to);
    const visible = samples.map((point) => ({
      occurredAt: point.occurredAt,
      x: to > from ? 72 + (864 * (Date.parse(point.occurredAt) - from)) / (to - from) : 504,
      y: 304,
      color: '',
      tooltipLines: [formatDate(point.occurredAt) + (point.estimated ? ' · ' + i18n.t('watch.estimated') : '')],
      rows: rows(point),
    }));
    const xLabels: TrendChartModel['xLabels'] =
      visible.length < 2
        ? [{ x: 504, label: formatDate(samples[0].occurredAt), anchor: 'middle' }]
        : [
            { x: 72, label: formatDate(samples[0].occurredAt), anchor: 'start' },
            { x: 936, label: formatDate(samples[samples.length - 1].occurredAt), anchor: 'end' },
          ];
    return { points: visible, xLabels, resolution: i18n.t(`watch.${resolution}`) };
  }
  const initial = windowModel(0, 1);
  if (scope === 'requestTotals' && !lines.size) {
    const available = points.find((point) => point.users.some((user) => user.requests));
    if (available) rows(available);
  }
  return {
    ...initial,
    windowModel,
    duration,
    table: {
      lines: Array.from(lines.values()),
      filterLabel: i18n.t(byMedia ? 'watch.filterMedia' : 'watch.filterUsers'),
      firstColumn: i18n.t(byMedia ? 'watch.type' : 'watch.user'),
      totalColumn: i18n.t(requested ? 'watch.requested' : 'watch.total'),
    },
    linePath: '',
    areaPath: null,
    yTicks: [0, 25, 50, 75, 100].map((value) => ({ label: value + '%', y: 304 - 2.8 * value })),
  };
}

export function percentageFormat(locale: string) {
  return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function percentage(value: Count, formatter: Intl.NumberFormat) {
  return value.total ? formatter.format(value.watched / value.total) : '–';
}
