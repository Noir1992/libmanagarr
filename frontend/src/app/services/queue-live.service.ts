import { computed, Injectable, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { QueueCountSnapshot } from '../interfaces/queue/queue-count';
import { QueueApiService } from './queue-api.service';
import { QueueRefreshService } from './queue-refresh.service';

@Injectable({ providedIn: 'root' })
export class QueueLiveService {
  private readonly queueApi: QueueApiService = inject(QueueApiService);
  readonly snapshot = signal<QueueCountSnapshot | null>(null);
  readonly count = computed((): number => this.snapshot()?.count ?? 0);
  readonly badge = computed((): string => (this.count() >= 1000 ? '999+' : String(this.count())));
  readonly stale = computed((): boolean => this.snapshot()?.stale ?? false);
  private readonly updates = inject(QueueRefreshService);
  private subscription?: Subscription;

  start(): void {
    this.subscription ??= this.updates.watch(
      () => this.queueApi.fetchCount(),
      (value) => this.snapshot.set(value),
      () => this.snapshot.update((previous) => previous && { ...previous, stale: true }),
    );
  }

  stop(): void {
    this.subscription?.unsubscribe();
    this.subscription = undefined;
    this.snapshot.set(null);
  }
}
