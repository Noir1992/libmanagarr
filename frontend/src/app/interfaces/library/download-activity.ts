export type DownloadState = 'queued' | 'loading' | 'manualIntervention' | 'stale' | 'importPending' | 'importing' | 'importBlocked';

export interface ArrQueueDetails {
  status?: string | null;
  messages?: string[] | null;
  delayedUntil?: string | null;
  trackedDownloadState?: string | null;
  trackedDownloadStatus?: string | null;
}

export interface DownloadActivity {
  state: DownloadState;
  observedAt: string;
  correlated: boolean;
  queue?: ArrQueueDetails | null;
}
