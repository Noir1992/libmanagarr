export type DownloadState = 'loading' | 'completed' | 'upgraded' | 'manualIntervention' | 'stale';

export interface DownloadActivity {
  state: DownloadState;
  observedAt: string;
  correlated: boolean;
}
