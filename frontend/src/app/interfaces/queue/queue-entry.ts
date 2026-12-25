import { ArrApplicationKind } from '../general/arr-application-kind';
import { ArrQueueDetails } from '../library/download-activity';

// Resolved in the backend: the library import rules first, then the raw queue status of the record.
export type QueueState =
  'importProblem' | 'importing' | 'importPending' | 'failed' | 'warning' | 'downloading' | 'paused' | 'delayed' | 'queued' | 'unknown';

export interface QueueEntry {
  readonly queueId: number;
  readonly releaseTitle: string | null;
  readonly mediaId: number | null;
  readonly mediaTitle: string | null;
  readonly year: number | null;
  readonly seasonNumber: number | null;
  readonly episodeNumber: number | null;
  readonly languages: readonly string[];
  readonly quality: string | null;
  // Absent when the instance reports no score at all, which stays apart from a scored zero.
  readonly customFormatScore: number | null;
  readonly customFormatNames: readonly string[];
  readonly size: number | null;
  readonly sizeLeft: number | null;
  readonly state: QueueState;
  readonly details: ArrQueueDetails;
}

export interface QueueInstanceStatus {
  readonly instanceId: string;
  readonly connectionId: string | null;
  readonly name: string;
  readonly application: ArrApplicationKind;
  // Unloaded without an error means the background read of this instance has not landed yet.
  readonly loaded: boolean;
  readonly stale: boolean;
  readonly error: string | null;
  readonly fetchedAt: string | null;
  readonly entries: readonly QueueEntry[];
}

export interface QueueResponse {
  readonly fetchedAt: string;
  readonly instances: readonly QueueInstanceStatus[];
}
