import { QueueEntry, QueueInstanceStatus } from './queue-entry';

export type QueueAction = 'cancel' | 'import';
export type ImportMode = 'auto' | 'copy' | 'move';
export type QueueIssue =
  'grabFailed' | 'changed' | 'invalid' | 'missingId' | 'emptyFiles' | 'ambiguous' | 'busy' | 'unavailable' | 'failed' | 'unconfirmed';
export interface QueueGrab {
  application: QueueInstanceStatus['application'];
  instanceId: string;
  connectionId: string;
  queueId: number;
  releaseTitle: string | null;
}

export interface QueueSelection {
  instance: QueueInstanceStatus;
  queueIds: number[];
}
export interface QueueOption {
  id: number;
  season?: number | null;
  name: string;
}
export interface ImportEdit {
  fileId: string;
  mediaId: number;
  episodeIds: number[];
  qualityId: number;
  languageIds: number[];
  releaseGroup: string;
}
export interface ImportSuggestion {
  edit: ImportEdit;
  name: string;
  reasons: string[];
  size: number | null;
  customFormatScore: number | null;
}
export interface QueuePreview {
  token: string | null;
  selected: number[];
  rows: QueueEntry[];
  pending: boolean;
  files: ImportSuggestion[];
  fileNames: string[] | null;
  error: QueueIssue | null;
}
export interface ImportOptions {
  media: QueueOption[];
  qualities: QueueOption[];
  languages: QueueOption[];
}
export interface InstancePreview {
  groups: QueuePreview[];
  options: ImportOptions | null;
}
export interface QueueConfirmation {
  removeFromClient: boolean;
  blocklist: boolean;
  search: boolean;
  importMode: ImportMode | null;
}
export interface QueueOutcome {
  state: 'running' | 'success' | 'failed' | 'unconfirmed';
  succeeded: number[];
  commandId: number | null;
  imported: string[] | null;
}
export interface QueueRowResult extends QueueSelection {
  issue: QueueIssue | 'running' | null;
}
