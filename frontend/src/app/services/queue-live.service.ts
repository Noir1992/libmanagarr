import { computed, Injectable, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { QueueCountSnapshot } from '../interfaces/queue/queue-count';
import { QueueActionMonitor } from './queue-action-monitor';
import { QueueApiService } from './queue-api.service';
import { QueueRefreshService } from './queue-refresh.service';

@Injectable({ providedIn: 'root' })
export class QueueLiveService {
  private readonly queueApi: QueueApiService = inject(QueueApiService);
  actions = new QueueActionMonitor(this.queueApi);
  readonly snapshot = signal<QueueCountSnapshot | null>(null);
  readonly count = computed((): number => this.snapshot()?.count ?? 0);
  readonly badge = computed((): string => (this.count() >= 1000 ? '999+' : String(this.count())));
  private readonly readFailed = signal(false);
  readonly stale = computed(() => this.readFailed() || !!this.snapshot()?.stale);
  private readonly updates = inject(QueueRefreshService);
  private subscription?: Subscription;

  start(): void {
    this.subscription ??= this.updates.watch(
      () => this.queueApi.fetchCount(),
      (value) => {
        this.readFailed.set(false);
        this.snapshot.set(value);
      },
      () => this.readFailed.set(true),
    );
  }

  stop(): void {
    this.actions.stop();
    this.actions = new QueueActionMonitor(this.queueApi);
    this.subscription?.unsubscribe();
    this.subscription = undefined;
    this.snapshot.set(null);
    this.readFailed.set(false);
  }
}
