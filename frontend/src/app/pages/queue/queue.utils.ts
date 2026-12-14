import { QueueEntry, QueueState } from '../../interfaces/queue/queue-entry';
import { TranslationKey } from '../../services/i18n/_i18n-key';

// The labels are the library ones; only the two states the library never renders needed new texts.
export const QUEUE_STATE_LABEL_KEYS: Readonly<Record<QueueState, TranslationKey>> = {
  importProblem: 'downloadStatus.importProblem',
  importing: 'downloadStatus.importing',
  importPending: 'downloadStatus.importPending',
  failed: 'queue.status.failed',
  warning: 'queue.status.warning',
  downloading: 'downloadStatus.loading',
  paused: 'downloadStatus.paused',
  delayed: 'downloadStatus.delayed',
  queued: 'downloadStatus.queued',
  unknown: 'downloadStatus.stale',
};

export type QueueStateTone = 'problem' | 'active' | 'neutral';

// Same three colours the download activity widget uses: problems and transfers stand out, the rest stays muted.
export const QUEUE_STATE_TONES: Readonly<Record<QueueState, QueueStateTone>> = {
  importProblem: 'problem',
  failed: 'problem',
  warning: 'problem',
  downloading: 'active',
  importing: 'neutral',
  importPending: 'neutral',
  paused: 'neutral',
  delayed: 'neutral',
  queued: 'neutral',
  unknown: 'neutral',
};

// Both tables share these five; only the first two columns differ per application.
export const QUEUE_SHARED_COLUMNS: readonly string[] = ['languages', 'quality', 'score', 'size', 'status'];
export const QUEUE_MOVIE_COLUMNS: readonly string[] = ['movie', 'year', ...QUEUE_SHARED_COLUMNS];
export const QUEUE_SERIES_COLUMNS: readonly string[] = ['series', 'episode', ...QUEUE_SHARED_COLUMNS];

export const QUEUE_COLUMN_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  movie: 'queue.column.movie',
  series: 'queue.column.series',
  year: 'queue.column.year',
  episode: 'queue.column.episode',
  languages: 'queue.column.languages',
  quality: 'queue.column.quality',
  score: 'queue.column.customFormatScore',
  size: 'queue.column.size',
  status: 'queue.column.status',
};

// Specials of season 0 read as 0x03, keeping the padded episode number the library uses.
export function episodeCode(entry: QueueEntry): string | null {
  if (entry.seasonNumber === null || entry.episodeNumber === null) {
    return null;
  }

  return `${entry.seasonNumber}x${String(entry.episodeNumber).padStart(2, '0')}`;
}

// A record whose media was deleted still names its release, so the row never stands there empty.
export function queueTitle(entry: QueueEntry): string | null {
  return entry.mediaTitle ?? entry.releaseTitle;
}

export function queueReasons(entry: QueueEntry): readonly string[] {
  return [
    ...new Set(
      (entry.details.messages ?? [])
        .map((message: string): string => message.trim())
        .filter((message: string): boolean => message.length > 0),
    ),
  ];
}

export function isDelayed(entry: QueueEntry): boolean {
  return entry.details.status === 'delay';
}
