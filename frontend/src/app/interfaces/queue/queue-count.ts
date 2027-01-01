// The navigation answer: the rows the queue page would list, counted where they are already held.
export interface QueueCountSnapshot {
  readonly failedReads?: { kind: string; instanceId: string }[];
  readonly blockedCount?: number;
  readonly count: number;
  // An instance whose read did not land is missing from the count, which then stays apart from a full one.
  readonly stale: boolean;
}
