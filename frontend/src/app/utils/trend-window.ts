const HOUR = 3600000;
const DAY = HOUR * 24;

// Select the last state in each local calendar bucket. Preserve both ends
// of the viewport, including when there was no change inside it.
export function trendWindow<T extends { occurredAt: string }>(
  points: readonly T[],
  times: readonly number[],
  start: number,
  end: number,
  options?: { merge: (previous: T, current: T) => T; carry: (point: T) => T },
) {
  const span = end - start;
  let resolution: 'days' | 'hours' | 'events' = 'events';
  if (span > 14 * DAY) resolution = 'days';
  else if (span >= DAY) resolution = 'hours';
  const samples: T[] = [];
  let low = 0;
  let high = points.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (times[mid] < start) low = mid + 1;
    else high = mid;
  }
  if (low > 0 && times[low] !== start)
    samples.push({ ...(options?.carry(points[low - 1]) ?? points[low - 1]), occurredAt: new Date(start).toISOString() });
  let bucket: number | undefined;
  for (let i = low; i < points.length && times[i] <= end; i++) {
    const time = times[i];
    let sample = points[i];
    if (resolution !== 'events') {
      const date = new Date(time);
      const next =
        resolution === 'days'
          ? date.setHours(0, 0, 0, 0)
          : time - date.getMinutes() * 60000 - date.getSeconds() * 1000 - date.getMilliseconds();
      if (next === bucket) {
        const previous = samples.pop()!;
        if (options) sample = options.merge(previous, sample);
      }
      bucket = next;
    }
    samples.push(sample);
  }
  const last = samples.at(-1);
  if (last && Date.parse(last.occurredAt) < end)
    samples.push({ ...(options?.carry(last) ?? last), occurredAt: new Date(end).toISOString() });
  return { samples, resolution } as const;
}
