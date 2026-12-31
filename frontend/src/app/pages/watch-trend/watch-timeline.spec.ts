import { expandTimeline } from './watch-timeline';
import { trendWindow } from '../../utils/trend-window';
import { WatchPoint } from './watch-trend';

describe('Watch timeline', () => {
  const counts = { watched: 1, total: 4 };
  const library = { movies: counts, episodes: counts };
  const user = { id: 'a', name: 'Alex', library, requests: null };
  const point: WatchPoint = { occurredAt: '2026-03-01T14:00:00Z', library, users: [user] };
  it('replays changed counters and removals, including an unchanged tail', () => {
    const through = '2026-03-02T18:12:00Z';
    const result = expandTimeline({
      initial: point,
      through,
      changes: [
        { occurredAt: '2026-03-01T15:00:00Z', library: null, users: [{ ...user, id: 'b' }], removed: [], estimated: true },
        { occurredAt: '2026-03-01T17:00:00Z', library: null, users: [], removed: ['a'] },
      ],
    });
    expect(result.map((p) => p.users.map((u) => u.id))).toEqual([['a'], ['a', 'b'], ['b'], ['b']]);
    expect(result[1].estimated).toBe(true);
    expect(result[3]).toMatchObject({ occurredAt: through, library });
    expect(expandTimeline({ initial: null, through: null, changes: [] })).toEqual([]);
    expect(() => expandTimeline({ initial: null, through: null, changes: [{ ...point, library: null, removed: [] }] })).toThrow();
  });
  it('applies events exactly at the range boundary before drawing the first point', () => {
    const result = expandTimeline({
      initial: point,
      through: point.occurredAt,
      changes: [{ ...point, occurredAt: '2026-03-01T15:00:00+01:00', library: null, removed: ['a'], users: [] }],
    });
    expect(result).toHaveLength(1);
    expect(result[0].users).toEqual([]);
  });
  it('uses the final observation per bucket, preserves individual events and carries state across quiet periods', () => {
    const times = [0, 5, 45, 65, 125].map((minute) => new Date(2026, 0, 1, 7, minute).getTime());
    const points = times.map((t) => ({ ...point, occurredAt: new Date(t).toISOString() }));
    const day = 86400000;
    const window = (end: number) => trendWindow(points, times, times[0], end);
    expect(window(times[0] + 15 * day).samples[0]).toBe(points[4]);
    expect(window(times[0] + day).samples.slice(0, 3)).toEqual([points[2], points[3], points[4]]);
    expect(window(times[4]).samples).toEqual(points);
    const gap = trendWindow(points, times, times[1] + 1000, times[1] + 60000);
    expect(gap.samples.map((row) => Date.parse(row.occurredAt))).toEqual([times[1] + 1000, times[1] + 60000]);
  });
});
