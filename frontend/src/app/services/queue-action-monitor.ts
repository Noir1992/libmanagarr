import { signal } from '@angular/core';
import { filter, firstValueFrom, repeat, ReplaySubject, retry, Subject, switchMap, takeUntil, timer } from 'rxjs';
import { QueueIssue, QueueOutcome, QueueRowResult } from '../interfaces/queue/queue-action';
import { QueueInstanceStatus } from '../interfaces/queue/queue-entry';
import { QueueApiService } from './queue-api.service';

export function rowKey(instance: QueueInstanceStatus, id: number): string {
  return [instance.application, instance.instanceId, instance.connectionId, id].join(':');
}

/** One monitor per authenticated session. Only status reads may outlive the Queue page. */
export class QueueActionMonitor {
  readonly issues = signal(new Map<string, QueueIssue | 'running' | 'grabbing'>());
  readonly selectionChanges = new Subject<{ keys: string[]; selected: boolean }>();
  private readonly stopped = new ReplaySubject<void>(1);
  private live = new Set<string>();

  constructor(private readonly api: Pick<QueueApiService, 'status'>) {}

  retain(live: Set<string>): void {
    this.live = live;
    this.issues.update((issues) => new Map([...issues].filter(([key]) => live.has(key))));
  }

  report({ instance, queueIds, issue }: QueueRowResult): void {
    const keys = queueIds.map((id) => rowKey(instance, id)).filter((key) => this.live.has(key));
    const issues = new Map(this.issues());
    for (const key of keys) {
      if (issue) issues.set(key, issue);
      else issues.delete(key);
    }
    this.issues.set(issues);
    if (issue !== 'running') this.selectionChanges.next({ keys, selected: !!issue });
  }

  waitForResult(token: string): Promise<QueueOutcome | undefined> {
    return firstValueFrom(
      timer(2000).pipe(
        switchMap(() => this.api.status(token)),
        repeat(),
        retry({ count: 3, resetOnSuccess: true }),
        filter((result) => result.state !== 'running'),
        takeUntil(this.stopped),
      ),
      { defaultValue: undefined },
    );
  }

  stop(): void {
    this.stopped.next();
    this.stopped.complete();
    this.selectionChanges.complete();
    this.retain(new Set());
  }
}
