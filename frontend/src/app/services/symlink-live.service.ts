import { ActivityService } from './activity.service';
import { inject, Injectable } from '@angular/core';
import { QueueRefreshService } from './queue-refresh.service';
import { SymlinkService } from './symlink.service';

const SYMLINK_AREAS = new Set(['links', 'suggestions', 'rejections', 'count', 'settings']);
const ALL = [...SYMLINK_AREAS, 'library', 'downloads', 'watch', 'webhookIssues'];
const BACKGROUND_RECONCILE_AFTER_MS = 120_000;
interface Change {
  generation: string;
  revision: number;
  areas: string[];
}

/** One authenticated stream for the application; hidden tabs retain invalidations without reading lists. */
@Injectable({ providedIn: 'root' })
export class SymlinkLiveService {
  private readonly activity = inject(ActivityService);
  private readonly symlinks = inject(SymlinkService);
  private readonly queue = inject(QueueRefreshService);
  private source: EventSource | null = null;
  private running = false;
  private pageActive = false;
  private dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private delay = 1000;
  private session = 0;
  private reading = false;
  private activeAreas = new Set<string>();
  private readDelay = 150;
  private generation = '';
  private revision = -1;
  private hiddenAt: number | null = null;
  private readonly subscribers = new Map<string, Set<() => void | Promise<void>>>();

  subscribeArea(area: 'library' | 'settings' | 'downloads' | 'watch' | 'webhookIssues', refresh: () => void | Promise<void>): () => void {
    const listeners = this.subscribers.get(area) ?? new Set();
    listeners.add(refresh);
    this.subscribers.set(area, listeners);
    this.mark([area]);
    return () => {
      listeners.delete(refresh);
      if (!listeners.size) this.subscribers.delete(area);
    };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.activity.start();
    this.queue.beginSession();
    this.session++;
    this.hiddenAt = document.hidden ? Date.now() : null;
    document.addEventListener('visibilitychange', this.visibility);
    this.connect();
  }

  stop(): void {
    this.activity.stop();
    this.queue.disconnect();
    this.running = false;
    this.session++;
    this.source?.close();
    this.source = null;
    if (this.timer !== null) clearTimeout(this.timer);
    if (this.retry !== null) clearTimeout(this.retry);
    this.timer = this.retry = null;
    this.dirty.clear();
    this.hiddenAt = null;
    this.symlinks.invalidateReads();
    document.removeEventListener('visibilitychange', this.visibility);
  }

  activatePage(): void {
    this.pageActive = true;
    this.mark(ALL);
  }

  reconcile(): void {
    this.mark(ALL);
  }

  deactivatePage(): void {
    this.pageActive = false;
  }

  private connect(): void {
    if (!this.running) return;
    const source = new EventSource('/api/settings/symlinks/events');
    this.source = source;
    source.onmessage = (message) => {
      if (this.source !== source) return;
      try {
        const change = JSON.parse(message.data) as Change;
        if (!Array.isArray(change.areas) || typeof change.generation !== 'string' || typeof change.revision !== 'number') return;
        if (this.generation !== change.generation) {
          this.generation = change.generation;
          this.revision = -1;
          this.mark(ALL);
        }
        if (change.revision < this.revision) return;
        this.revision = change.revision;
        if (change.areas.includes('activities')) this.activity.refresh();
        this.queue.receive(change.areas);
        const areas = change.areas.filter(
          (area) =>
            ALL.includes(area) && (!SYMLINK_AREAS.has(area) || !this.symlinks.isAreaCurrent(area, change.generation, change.revision)),
        );
        if (areas.length) this.mark(areas);
        this.delay = 1000;
      } catch {
        this.queue.disconnect();
        this.mark(ALL);
      }
    };
    source.onopen = () => {
      if (this.source === source) this.mark(ALL);
    };
    source.onerror = () => {
      if (this.source !== source) return;
      source.close();
      this.source = null;
      this.queue.disconnect();
      console.debug('Symlink event stream disconnected; reconnecting.');
      this.retry = setTimeout(() => {
        this.retry = null;
        this.connect();
      }, this.delay);
      this.delay = Math.min(this.delay * 2, 30000);
    };
  }

  private readonly visibility = (): void => {
    if (document.hidden) {
      this.hiddenAt ??= Date.now();
      return;
    }
    const needsReconcile = this.source === null || (this.hiddenAt !== null && Date.now() - this.hiddenAt >= BACKGROUND_RECONCILE_AFTER_MS);
    this.hiddenAt = null;
    if (needsReconcile) this.mark(ALL);
    else this.schedule();
  };

  private mark(areas: readonly string[]): void {
    for (const area of areas) this.dirty.add(area);
    if (areas.some((area) => SYMLINK_AREAS.has(area))) {
      for (const area of this.activeAreas) if (SYMLINK_AREAS.has(area)) this.dirty.add(area);
      this.symlinks.invalidateReads();
    }
    this.schedule();
  }

  private schedule(): void {
    if (!this.running || document.hidden || this.reading || this.timer !== null || !this.dirty.size) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.readDelay);
  }

  private async refreshSymlinks(areas: Set<string>, session: number): Promise<void> {
    if (this.pageActive) await this.symlinks.refreshAreas(areas);
    if (session !== this.session) return;
    if (areas.has('count') || areas.has('suggestions') || areas.has('settings')) await this.symlinks.refreshCount(true);
  }

  private async refreshAreas(areas: Set<string>, session: number): Promise<Set<string>> {
    const failed = new Set<string>();
    const pending: Promise<void>[] = [];
    const run = async (affected: Iterable<string>, refresh: () => void | Promise<void>) => {
      try {
        await refresh();
      } catch {
        for (const area of affected) failed.add(area);
      }
    };

    const symlinkAreas = new Set([...areas].filter((area) => SYMLINK_AREAS.has(area)));
    if (symlinkAreas.size) pending.push(run(symlinkAreas, () => this.refreshSymlinks(symlinkAreas, session)));

    for (const area of areas) {
      // A full library read includes downloads.
      if (area === 'downloads' && areas.has('library') && this.subscribers.has('library')) continue;
      for (const refresh of this.subscribers.get(area) ?? []) pending.push(run([area], refresh));
    }
    await Promise.all(pending);
    return failed;
  }

  private async flush(): Promise<void> {
    if (!this.running || document.hidden) return;
    const session = this.session;
    const areas = this.dirty;
    this.dirty = new Set();
    this.reading = true;
    this.activeAreas = areas;
    try {
      console.debug('Refreshing symlink areas', [...areas]);
      const failed = await this.refreshAreas(areas, session);
      if (session !== this.session) return;
      this.readDelay = failed.size ? Math.min(Math.max(1000, this.readDelay * 2), 30000) : 150;
      for (const area of failed) this.dirty.add(area);
    } finally {
      this.reading = false;
      this.activeAreas = new Set();
      this.schedule();
    }
  }
}
