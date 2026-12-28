import type { WatchPoint } from './watch-trend';

type Patch = Omit<WatchPoint, 'library'> & { library: WatchPoint['library'] | null; removed: string[] };
export type WatchTimeline = { initial: WatchPoint | null; changes: Patch[]; through: string | null };

export function expandTimeline(timeline: WatchTimeline): WatchPoint[] {
  const { initial, changes, through } = timeline;
  const result: WatchPoint[] = initial ? [initial] : [];
  const users = new Map(initial?.users.map((user) => [user.id, user]));
  let library = initial?.library;
  for (const change of changes) {
    library = change.library ?? library;
    if (!library) throw new Error('Missing watch baseline');
    for (const id of change.removed) users.delete(id);
    for (const user of change.users) users.set(user.id, user);
    // A range can begin exactly on an event. Display the state after all events at that instant.
    if (result.length && Date.parse(result[result.length - 1].occurredAt) === Date.parse(change.occurredAt)) result.pop();
    result.push({ occurredAt: change.occurredAt, library, users: [...users.values()], estimated: change.estimated });
  }
  const last = result.at(-1);
  if (last && through && Date.parse(through) > Date.parse(last.occurredAt)) result.push({ ...last, occurredAt: through });
  return result;
}

const HOUR = 3600000;
const DAY = HOUR * 24;

// Select the last state in each local calendar bucket. Preserve both ends
// of the viewport, including when there was no change inside it.
export function watchWindow(points: WatchPoint[], times: number[], start: number, end: number) {
  const span = end - start;
  let resolution: 'days' | 'hours' | 'events' = 'events';
  if (span > 14 * DAY) resolution = 'days';
  else if (span >= DAY) resolution = 'hours';
  const samples: WatchPoint[] = [];
  let low = 0;
  let high = points.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (times[mid] < start) low = mid + 1;
    else high = mid;
  }
  if (low > 0 && times[low] !== start) samples.push({ ...points[low - 1], occurredAt: new Date(start).toISOString() });
  let bucket: number | undefined;
  for (let i = low; i < points.length && times[i] <= end; i++) {
    const time = times[i];
    if (resolution !== 'events') {
      const date = new Date(time);
      const next =
        resolution === 'days'
          ? date.setHours(0, 0, 0, 0)
          : time - date.getMinutes() * 60000 - date.getSeconds() * 1000 - date.getMilliseconds();
      if (next === bucket) samples.pop();
      bucket = next;
    }
    samples.push(points[i]);
  }
  const last = samples.at(-1);
  if (last && Date.parse(last.occurredAt) < end) samples.push({ ...last, occurredAt: new Date(end).toISOString() });
  return { samples, resolution } as const;
}
