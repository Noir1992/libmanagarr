import type { Sort } from '@angular/material/sort';
import type { QueueEntry, QueueState } from '../../interfaces/queue/queue-entry';
import { queueTitle } from './queue.utils';

const PRIORITY: Record<QueueState, number> = {
  importProblem: 0,
  failed: 1,
  warning: 2,
  importing: 3,
  downloading: 4,
  importPending: 5,
  queued: 6,
  delayed: 7,
  paused: 8,
  unknown: 9,
};

export function readQueueSort(key: string, columns: readonly string[]): Sort {
  try {
    const [active, direction, extra] = (globalThis.localStorage.getItem(key) ?? '').split(':');
    if (columns.includes(active) && (direction === 'asc' || direction === 'desc') && extra === undefined) {
      return { active, direction };
    }
  } catch {
    // Storage may be disabled in this browser.
  }
  return { active: '', direction: '' };
}

export function saveQueueSort(key: string, sort: Sort): void {
  try {
    if (sort.direction) globalThis.localStorage.setItem(key, `${sort.active}:${sort.direction}`);
    else globalThis.localStorage.removeItem(key);
  } catch {
    // The in-memory sort still applies to live updates.
  }
}

// The queue contains the displayed quality name, without an instance's profile weights.
function resolution(name: string): number | null {
  const match = /(?:2160|1080|720|576|480|360)(?=[pi]?\b)/i.exec(name);
  if (match) return Number(match[0]);
  if (/4k|uhd/i.test(name)) return 2160;
  if (/dvd|sdtv|\bsd\b/i.test(name)) return 480;
  if (/cam|telesync|telecine|workprint/i.test(name)) return 0;
  return null;
}

function sourceRank(name: string): number {
  if (/remux/i.test(name)) return 5;
  if (/blu-?ray|bdrip/i.test(name)) return 4;
  if (/web[ -]?dl/i.test(name)) return 3;
  if (/web[ -]?rip/i.test(name)) return 2;
  if (/dvd|hdtv/i.test(name)) return 1;
  return 0;
}

function deadline(entry: QueueEntry): number | null {
  const timestamp = Date.parse(entry.details.delayedUntil ?? '');
  return Number.isFinite(timestamp) ? timestamp : null;
}

// Keep absent values last even when the column is sorted descending.
function compare<T>(left: T | null, right: T | null, order: number, comparator: (a: T, b: T) => number): number {
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  return order * comparator(left, right);
}

function numeric(left: number | null, right: number | null, order = 1): number {
  return compare(left, right, order, (a, b) => a - b);
}

function episode(a: QueueEntry, b: QueueEntry, order = 1): number {
  const seasonA = a.episodeNumber === null ? null : a.seasonNumber;
  const seasonB = b.episodeNumber === null ? null : b.seasonNumber;
  return numeric(seasonA, seasonB, order) || numeric(a.episodeNumber, b.episodeNumber, order);
}

export function queueComparator(sort: Sort, locale: string): (a: QueueEntry, b: QueueEntry) => number {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const order = sort.direction === 'desc' ? -1 : 1;
  const column = sort.direction ? sort.active : 'status';

  function quality(a: string, b: string): number {
    return numeric(resolution(a), resolution(b), order) || order * (sourceRank(a) - sourceRank(b) || collator.compare(a, b));
  }

  function primary(a: QueueEntry, b: QueueEntry): number {
    switch (column) {
      case 'movie':
      case 'series':
        return compare(queueTitle(a), queueTitle(b), order, collator.compare);
      case 'year':
        return numeric(a.year, b.year, order);
      case 'episode':
        return episode(a, b, order);
      case 'languages':
        return compare(a.languages.join(', ') || null, b.languages.join(', ') || null, order, collator.compare);
      case 'quality':
        return compare(a.quality, b.quality, 1, quality);
      case 'score':
        return numeric(a.customFormatScore, b.customFormatScore, order);
      case 'size':
        return numeric(a.size, b.size, order);
      default:
        return order * (PRIORITY[a.state] - PRIORITY[b.state]);
    }
  }

  return (a, b) => {
    const result = primary(a, b);
    if (result) return result;
    if (column === 'status' && a.state === 'delayed' && b.state === 'delayed') {
      const byDeadline = numeric(deadline(a), deadline(b));
      if (byDeadline) return byDeadline;
    }
    return compare(queueTitle(a), queueTitle(b), 1, collator.compare) || numeric(a.year, b.year) || episode(a, b);
  };
}
