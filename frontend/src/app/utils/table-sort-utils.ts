import type { Sort } from '@angular/material/sort';

export type SortValue = string | number | null;

/** Reads a persisted header sort of the shape `column:asc|desc`, ignoring stale columns. */
export function restoreMatSort(storageKey: string, columns: readonly string[], fallback?: Sort): Sort {
  try {
    const [active, direction, extra] = (globalThis.localStorage.getItem(storageKey) ?? '').split(':');
    if (active !== undefined && columns.includes(active) && (direction === 'asc' || direction === 'desc') && extra === undefined) {
      return { active, direction };
    }
  } catch {
    // Storage may be disabled in this browser.
  }
  return fallback ?? { active: '', direction: '' };
}

export function persistMatSort(storageKey: string, sort: Sort): void {
  try {
    if (sort.direction) globalThis.localStorage.setItem(storageKey, `${sort.active}:${sort.direction}`);
    else globalThis.localStorage.removeItem(storageKey);
  } catch {
    // The in-memory sort still applies to live updates.
  }
}

/**
 * Orders the entries by the active header column. Without an active direction the incoming order is kept, so tables
 * that arrive pre-sorted from the backend keep that order until a header is clicked.
 */
export function sortByColumn<T>(entries: readonly T[], sort: Sort, locale: string, valueOf: (entry: T, column: string) => SortValue): T[] {
  if (!sort.active || !sort.direction) {
    return [...entries];
  }

  const collator: Intl.Collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const order: number = sort.direction === 'desc' ? -1 : 1;

  // Derived values are read once per entry instead of once per comparison.
  return entries
    .map((entry: T) => ({ entry, value: valueOf(entry, sort.active) }))
    .sort((a, b) => compareSortValues(a.value, b.value, order, collator))
    .map((prepared) => prepared.entry);
}

function compareSortValues(a: SortValue, b: SortValue, order: number, collator: Intl.Collator): number {
  // Absent values trail in both directions.
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return order * (a - b);
  return order * collator.compare(String(a), String(b));
}
