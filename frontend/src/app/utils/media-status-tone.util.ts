import { LibraryStatus } from '../interfaces/library/library-status';
import { MediaGridDetailTone } from '../interfaces/general/media-grid-item';

export function airStatusTone(status: string | undefined): MediaGridDetailTone | undefined {
  switch (status?.toLowerCase()) {
    case 'released':
    case 'ended':
      return 'success';
    case 'running':
      return 'info';
    case 'continuing':
    case 'announced':
    case 'incinemas':
    case 'physicalrelease':
    case 'digitalrelease':
    case 'upcoming':
    case 'tba':
      return 'warning';
    case 'deleted':
      return 'danger';
    default:
      return undefined;
  }
}

export function fileStatusTone(hasFile: boolean | undefined): MediaGridDetailTone | undefined {
  if (hasFile === undefined) return undefined;
  return hasFile ? 'success' : 'danger';
}

export function libraryStatusTone(status: LibraryStatus | undefined): MediaGridDetailTone | undefined {
  switch (status) {
    case 'present':
      return 'success';
    case 'partial':
      return 'warning';
    case 'missing':
      return 'danger';
    default:
      return undefined;
  }
}

export function availabilityTone(available: number, total: number, monitored: boolean | undefined): MediaGridDetailTone | undefined {
  if (available === total && total > 0) return 'success';
  if (monitored === false) return 'warning';
  if (total > 0 && monitored === true) return 'danger';
  return undefined;
}

export function scoreTone(
  score: number | null | undefined,
  target: number | null | undefined,
  hasFile?: boolean,
): 'reached' | 'below' | null {
  if (hasFile === false || score == null || target == null) return null;
  return score >= target ? 'reached' : 'below';
}
