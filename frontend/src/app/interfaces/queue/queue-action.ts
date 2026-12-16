import { QueueEntry, QueueInstanceStatus } from './queue-entry';

export type QueueAction = 'cancel' | 'import';
export type ImportMode = 'auto' | 'copy' | 'move';
export type QueueIssue =
  'changed' | 'invalid' | 'missingId' | 'emptyFiles' | 'ambiguous' | 'busy' | 'unavailable' | 'failed' | 'unconfirmed';
export interface QueueSelection {
  instance: QueueInstanceStatus;
  queueIds: number[];
}
export interface QueueOption {
  id: number;
  name: string;
}
export interface ImportEdit {
  fileId: string;
  mediaId: number;
  episodeIds: number[];
  qualityId: number;
  languageIds: number[];
}
export interface ImportSuggestion {
  edit: ImportEdit;
  name: string;
  reasons: string[];
}
export interface QueuePreview {
  token: string | null;
  selected: number[];
  rows: QueueEntry[];
  pending: boolean;
  files: ImportSuggestion[];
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
