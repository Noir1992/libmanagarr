import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal, computed } from '@angular/core';
import { retry, Subscription, timer } from 'rxjs';

export type SyncState = 'queued' | 'running';
type Activity = { startedAt?: string } & (
  | { type: 'instanceSync'; kind: string; instanceId: string; state: SyncState }
  | { type: 'task'; taskKey: string; state: 'running'; progress?: { completed: number; total: number } }
);

interface NotificationSnapshot {
  activities: Activity[];
  failedTasks: string[];
  syncTimes: { kind: string; instanceId: string; syncedAt: string }[];
}

@Injectable({ providedIn: 'root' })
export class ActivityService {
  private readonly http = inject(HttpClient);
  private readonly snapshot = signal<NotificationSnapshot | null>(null);
  readonly activities = computed(() => this.snapshot()?.activities ?? []);
  readonly failedTasks = computed(() => this.snapshot()?.failedTasks ?? []);
  readonly syncTimes = computed(() => this.snapshot()?.syncTimes ?? []);
  private active = false;
  private pending = false;
  private request?: Subscription;

  start(): void {
    this.active = true;
  }

  stop(): void {
    this.active = false;
    this.request?.unsubscribe();
    this.request = undefined;
    this.pending = false;
    this.snapshot.set(null);
  }

  syncState(kind: string, instanceId: string): SyncState | undefined {
    return this.activities().find((item) => item.type === 'instanceSync' && item.kind === kind && item.instanceId === instanceId)?.state;
  }

  refresh(): void {
    if (!this.active) return;
    if (this.request && !this.request.closed) {
      this.pending = true;
      return;
    }
    this.pending = false;
    this.request = this.http
      .get<NotificationSnapshot>('/api/notifications')
      .pipe(retry({ delay: (_, count) => timer(Math.min(30000, 1000 * 2 ** (count - 1))) }))
      .subscribe({
        next: (items) => this.snapshot.set(items),
        complete: () => {
          this.request = undefined;
          if (this.pending) this.refresh();
        },
      });
  }
}
