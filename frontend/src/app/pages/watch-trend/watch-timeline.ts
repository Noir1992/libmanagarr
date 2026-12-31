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
