import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface RequestCountSnapshot {
  generation: string;
  revision: number;
  pending: number | null;
  checkedAt: string | null;
  status: 'ok' | 'unreachable' | 'notConfigured';
}

/** One session stream. Hidden or inactive pages retain one pending invalidation. */
@Injectable({ providedIn: 'root' })
export class RequestLiveService {
  private readonly http = inject(HttpClient);
  readonly snapshot = signal<RequestCountSnapshot | null>(null);
  readonly pending = computed(() => (this.snapshot()?.status === 'notConfigured' ? null : (this.snapshot()?.pending ?? null)));
  readonly badge = computed(() => ((this.pending() ?? 0) >= 1000 ? '999+' : String(this.pending() ?? 0)));
  readonly stale = computed(() => this.snapshot()?.status === 'unreachable');
  private source: EventSource | null = null;
  private running = false;
  private session = 0;
  private delay = 1000;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private reading = false;
  private refresh: (() => Promise<void>) | null = null;
  private ready = false;
  private reconciling: Promise<void> | null = null;
  private connection = 0;

  start(): void {
    if (this.running) return;
    this.running = true;
    this.session++;
    this.connection++;
    document.addEventListener('visibilitychange', this.visibility);
    this.connect();
  }

  stop(): void {
    this.running = false;
    this.session++;
    this.source?.close();
    this.source = null;
    if (this.retry !== null) clearTimeout(this.retry);
    if (this.timer !== null) clearTimeout(this.timer);
    this.retry = this.timer = null;
    this.snapshot.set(null);
    this.ready = false;
    this.reconciling = null;
    this.dirty = false;
    this.reading = false;
    this.delay = 1000;
    document.removeEventListener('visibilitychange', this.visibility);
  }

  subscribe(refresh: () => Promise<void>): () => void {
    this.refresh = refresh;
    this.dirty = false; // Opening a page always performs its own initial read.
    return () => {
      if (this.refresh === refresh) this.refresh = null;
    };
  }

  reconcile(): Promise<void> {
    if (!this.running || !this.ready) return Promise.resolve();
    if (this.reconciling) return this.reconciling;
    const read = this.readCount();
    this.reconciling = read;
    void read.finally(() => {
      if (this.reconciling === read) this.reconciling = null;
    });
    return read;
  }

  private async readCount(): Promise<void> {
    const session = this.session;
    const connection = this.connection;
    const before = this.snapshot();
    try {
      const value = await firstValueFrom(this.http.get<RequestCountSnapshot>('/api/requests/count', { params: { refresh: true } }));
      if (session !== this.session || connection !== this.connection || !this.running) return;
      if (before?.generation !== this.snapshot()?.generation && this.snapshot()?.generation !== value.generation) return;
      this.accept(value);
    } catch {
      /* The next event, reconnect or page visit retries. */
    }
  }

  private connect(): void {
    if (!this.running) return;
    const source = new EventSource('/api/requests/events');
    this.connection++;
    this.reconciling = null;
    this.source = source;
    source.addEventListener('ready', () => {
      if (this.source !== source) return;
      this.ready = true;
      this.delay = 1000;
      void this.reconcile();
      this.mark();
    });
    source.onmessage = (event) => {
      if (this.source !== source) return;
      try {
        const value = JSON.parse(event.data) as RequestCountSnapshot;
        if (typeof value.generation !== 'string' || typeof value.revision !== 'number') return;
        // Even a count-neutral change invalidates the list.
        if (this.accept(value)) this.mark();
      } catch {
        /* Ignore malformed frames. */
      }
    };
    source.onerror = () => {
      if (this.source !== source) return;
      source.close();
      this.source = null;
      this.ready = false;
      this.retry = setTimeout(() => {
        this.retry = null;
        this.connect();
      }, this.delay);
      this.delay = Math.min(this.delay * 2, 30000);
    };
  }

  private accept(value: RequestCountSnapshot): boolean {
    const previous = this.snapshot();
    if (previous?.generation === value.generation && previous.revision > value.revision) return false;
    this.snapshot.set(value);
    return true;
  }

  private mark(): void {
    this.dirty = true;
    this.schedule();
  }
  private readonly visibility = (): void => this.schedule();
  private schedule(): void {
    if (!this.running || document.hidden || !this.dirty || !this.refresh || this.reading || this.timer !== null) return;
    const session = this.session;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (session === this.session) void this.flush();
    }, 100);
  }

  private async flush(): Promise<void> {
    if (document.hidden || !this.refresh) return;
    const session = this.session;
    this.dirty = false;
    this.reading = true;
    try {
      await this.refresh();
    } finally {
      if (session === this.session) {
        this.reading = false;
        this.schedule();
      }
    }
  }
}
