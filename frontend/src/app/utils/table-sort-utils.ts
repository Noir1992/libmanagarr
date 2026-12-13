import { LibrarySortDirection } from '../enums/library-sort-direction';

export function sortTableEntries<T>(
  entries: readonly T[],
  key: (entry: T) => string | number | null,
  direction: LibrarySortDirection,
  locale: string,
): T[] {
  const multiplier = direction === LibrarySortDirection.ASCENDING ? 1 : -1;
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  return [...entries].sort((a, b) => {
    const left = key(a);
    const right = key(b);
    // Unknown values stay at the end in either direction.
    if (left === null) return right === null ? 0 : 1;
    if (right === null) return -1;
    return (
      multiplier * (typeof left === 'number' && typeof right === 'number' ? left - right : collator.compare(String(left), String(right)))
    );
  });
}

export function restoreTableSort<T extends string>(
  storageKey: string,
  fields: readonly T[],
  defaultField: T,
): {
  field: T;
  direction: LibrarySortDirection;
} {
  const [field, direction] = (globalThis.localStorage.getItem(storageKey) ?? '').split(':');
  return {
    field: fields.find((value) => value === field) ?? defaultField,
    direction: direction === LibrarySortDirection.ASCENDING ? LibrarySortDirection.ASCENDING : LibrarySortDirection.DESCENDING,
  };
}
