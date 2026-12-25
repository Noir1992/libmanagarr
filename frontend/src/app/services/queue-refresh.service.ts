import { Injectable } from '@angular/core';
import { fromEvent, Observable, Subject, Subscription, take } from 'rxjs';

const RETRY_MS = 30_000;

/** The count and the open page share the session's SSE connection, but read independently. */
@Injectable({ providedIn: 'root' })
export class QueueRefreshService {
  private readonly changes = new Subject<boolean>();
  private connected = false;
  private connecting = false;

  beginSession(): void {
    this.connecting = true;
  }

  receive(areas: readonly string[]): void {
    const refresh = !this.connected || areas.includes('queue');
    this.connecting = false;
    this.connected = true;
    if (refresh) this.refresh();
  }

  refresh(): void {
    this.changes.next(true);
  }

  disconnect(): void {
    this.connecting = false;
    if (!this.connected) return;
    this.connected = false;
    this.changes.next(false);
  }

  watch<T>(read: () => Observable<T>, accept: (value: T) => void, fail: () => void): Subscription {
    const subscription = new Subscription();
    let active = false;
    let dirty = false;
    let failed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const visible = (): boolean => document.visibilityState === 'visible';

    const schedule = (): void => {
      if (retry !== null) clearTimeout(retry);
      retry = null;
      if (!subscription.closed && visible() && !active && (failed || !this.connected)) {
        retry = setTimeout(refresh, RETRY_MS);
      }
    };

    const refresh = (): void => {
      if (!visible()) return;
      if (active) {
        dirty = true;
        return;
      }
      active = true;
      dirty = false;
      schedule();
      const finish = (): void => {
        active = false;
        if (dirty && visible()) refresh();
        else schedule();
      };
      subscription.add(
        read()
          .pipe(take(1))
          .subscribe({
            next: (value) => {
              failed = false;
              accept(value);
            },
            complete: finish,
            error: () => {
              failed = true;
              fail();
              finish();
            },
          }),
      );
    };

    subscription.add(this.changes.subscribe((changed) => (changed ? refresh() : schedule())));
    subscription.add(fromEvent(document, 'visibilitychange').subscribe(() => (visible() ? refresh() : schedule())));
    subscription.add(() => {
      if (retry !== null) clearTimeout(retry);
    });
    // The first SSE frame confirms the subscription. Allow a slow or blocked stream one second.
    if (this.connecting && visible()) retry = setTimeout(refresh, 1000);
    else refresh();
    return subscription;
  }
}
