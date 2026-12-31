import { ActivityService } from './activity.service';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { SymlinkLiveService } from './symlink-live.service';
import { SymlinkService } from './symlink.service';

class Stream {
  static instances: Stream[] = [];
  onmessage: ((message: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();
  constructor(public url: string) {
    Stream.instances.push(this);
  }
  send(areas: string[], revision = 1, generation = 'server-1'): void {
    this.onmessage?.({ data: JSON.stringify({ areas, revision, generation }) });
  }
}

describe('SymlinkLiveService', () => {
  let live: SymlinkLiveService;
  let original: typeof EventSource;
  let hidden: boolean;
  let symlinks: Record<'invalidateReads' | 'refreshAreas' | 'refreshCount' | 'isAreaCurrent', MockInstance>;

  beforeEach(() => {
    vi.useFakeTimers();
    original = globalThis.EventSource;
    globalThis.EventSource = Stream as unknown as typeof EventSource;
    Stream.instances = [];
    hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    symlinks = {
      invalidateReads: vi.fn<SymlinkService['invalidateReads']>(),
      refreshAreas: vi.fn<SymlinkService['refreshAreas']>(),
      refreshCount: vi.fn<SymlinkService['refreshCount']>(),
      isAreaCurrent: vi.fn<SymlinkService['isAreaCurrent']>(),
    };
    symlinks.isAreaCurrent.mockReturnValue(false);
    symlinks.refreshAreas.mockResolvedValue(undefined);
    symlinks.refreshCount.mockResolvedValue(undefined);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), { provide: SymlinkService, useValue: symlinks }] });
    live = TestBed.inject(SymlinkLiveService);
  });

  afterEach(() => {
    live.stop();
    globalThis.EventSource = original;
    vi.useRealTimers();
  });

  it('refreshes notifications independently and retries only the failed areas', async () => {
    const library = vi.fn().mockRejectedValueOnce(new Error('offline'));
    const issues = vi.fn();
    live.start();
    live.activatePage();
    symlinks.refreshAreas.mockRejectedValueOnce(new Error('unavailable'));
    live.subscribeArea('library', library);
    live.subscribeArea('webhookIssues', issues);
    Stream.instances[0].onopen?.();
    await advance(150);
    expect(issues).toHaveBeenCalledOnce();
    await advance(1000);
    expect(issues).toHaveBeenCalledOnce();
    expect(library).toHaveBeenCalledTimes(2);
    expect(symlinks.refreshAreas).toHaveBeenCalledTimes(2);
  });

  it('refreshes webhook issues on connection and retries a failed update', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    live.start();
    live.subscribeArea('webhookIssues', refresh);
    Stream.instances[0].send([], 0);
    await advance(150);
    expect(refresh).toHaveBeenCalledOnce();
    refresh.mockRejectedValueOnce(new Error('offline'));
    Stream.instances[0].send(['webhookIssues']);
    await advance(150);
    await advance(1000);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('forwards activities immediately and stops the session', () => {
    const activity = TestBed.inject(ActivityService);
    const refresh = vi.spyOn(activity, 'refresh').mockImplementation(() => undefined);
    const stop = vi.spyOn(activity, 'stop');
    live.start();
    Stream.instances[0].send(['activities']);
    expect(refresh).toHaveBeenCalledOnce();
    live.stop();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('dispatches library changes to its subscriber without touching symlink reads', async () => {
    const refresh = vi.fn();
    live.start();
    live.activatePage();
    const unsubscribe = live.subscribeArea('library', refresh);
    Stream.instances[0].send([], 0);
    await advance(150);
    symlinks.refreshAreas.mockClear();
    symlinks.refreshCount.mockClear();
    symlinks.invalidateReads.mockClear();
    refresh.mockClear();
    Stream.instances[0].send(['library']);
    await advance(150);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(symlinks.invalidateReads).not.toHaveBeenCalled();
    expect(symlinks.refreshAreas).not.toHaveBeenCalled();
    expect(symlinks.refreshCount).not.toHaveBeenCalled();
    unsubscribe();
    Stream.instances[0].send(['library'], 2);
    await advance(150);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('defers library reads while hidden and refreshes on visibility and reconnect', async () => {
    const refresh = vi.fn();
    live.start();
    live.subscribeArea('library', refresh);
    await advance(150);
    refresh.mockClear();
    hidden = true;
    Stream.instances[0].send(['library']);
    await advance(1000);
    expect(refresh).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(150);
    expect(refresh).toHaveBeenCalledTimes(1);
    Stream.instances[0].onopen?.();
    await advance(150);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it.each([2000, 60_000, 119_000])('does not reload an unchanged library after %i ms away', async (duration) => {
    const refresh = vi.fn();
    live.start();
    live.subscribeArea('library', refresh);
    Stream.instances[0].send([], 0);
    await advance(150);
    refresh.mockClear();
    symlinks.refreshCount.mockClear();
    symlinks.invalidateReads.mockClear();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(duration);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(150);
    expect(refresh).not.toHaveBeenCalled();
    expect(symlinks.refreshCount).not.toHaveBeenCalled();
    expect(symlinks.invalidateReads).not.toHaveBeenCalled();
  });

  it('retains download-only invalidations while hidden without refreshing filters or symlinks', async () => {
    const library = vi.fn();
    const downloads = vi.fn();
    live.start();
    live.subscribeArea('library', library);
    live.subscribeArea('downloads', downloads);
    Stream.instances[0].send([], 0);
    await advance(150);
    library.mockClear();
    downloads.mockClear();
    symlinks.refreshCount.mockClear();
    symlinks.invalidateReads.mockClear();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    Stream.instances[0].send(['downloads'], 1);
    Stream.instances[0].send(['downloads'], 2);
    await advance(2000);
    expect(downloads).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(150);
    expect(downloads).toHaveBeenCalledTimes(1);
    expect(library).not.toHaveBeenCalled();
    expect(symlinks.refreshCount).not.toHaveBeenCalled();
    expect(symlinks.invalidateReads).not.toHaveBeenCalled();
  });

  it('reconciles once after two minutes away and lets a full library refresh cover download activity', async () => {
    const library = vi.fn();
    const downloads = vi.fn();
    live.start();
    live.subscribeArea('library', library);
    live.subscribeArea('downloads', downloads);
    Stream.instances[0].send([], 0);
    await advance(150);
    library.mockClear();
    downloads.mockClear();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(120_000);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(150);
    expect(library).toHaveBeenCalledTimes(1);
    expect(downloads).not.toHaveBeenCalled();
    Stream.instances[0].send(['library', 'downloads']);
    await advance(150);
    expect(library).toHaveBeenCalledTimes(2);
    expect(downloads).not.toHaveBeenCalled();
  });

  it('retries a download refresh that was deferred by a foreground request', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    live.start();
    live.subscribeArea('downloads', refresh);
    Stream.instances[0].send([], 0);
    await advance(150);
    refresh.mockClear();
    refresh.mockRejectedValueOnce(new Error('Library user request in progress'));
    Stream.instances[0].send(['downloads']);
    await advance(150);
    expect(refresh).toHaveBeenCalledTimes(1);
    await advance(1000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('opens one stream, reads only the count outside the page and closes at logout', async () => {
    live.start();
    live.start();
    expect(Stream.instances).toHaveLength(1);
    Stream.instances[0].onopen?.();
    await advance(150);
    expect(symlinks.refreshCount).toHaveBeenCalledTimes(1);
    expect(symlinks.refreshAreas).not.toHaveBeenCalled();
    await advance(65000);
    expect(symlinks.refreshCount).toHaveBeenCalledTimes(1);
    live.stop();
    expect(Stream.instances[0].close).toHaveBeenCalled();
  });

  it.each([
    ['settings', 1],
    ['suggestions', 1],
    ['rejections', 0],
  ] as const)('checks the count only when needed after an isolated %s change', async (area, count) => {
    live.start();
    const stream = Stream.instances[0];
    stream.send([], 0);
    await advance(150);
    symlinks.refreshCount.mockClear();
    stream.send([area]);
    await advance(150);
    expect(symlinks.refreshCount).toHaveBeenCalledTimes(count);
  });

  it('does not refresh counts after a session ends during a symlink read', async () => {
    symlinks.refreshAreas.mockImplementationOnce(async () => live.stop());
    live.start();
    live.activatePage();
    await advance(150);
    expect(symlinks.refreshAreas).toHaveBeenCalledOnce();
    expect(symlinks.refreshCount).not.toHaveBeenCalled();
  });

  it('coalesces changes and performs another read for events arriving during a read', async () => {
    let finish!: () => void;
    symlinks.refreshAreas.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    live.start();
    live.activatePage();
    const stream = Stream.instances[0];
    stream.send(['links']);
    await advance(150);
    expect(symlinks.refreshAreas).toHaveBeenCalledTimes(1);
    stream.send(['rejections'], 2);
    stream.send(['suggestions', 'count'], 3);
    finish();
    await advance(0);
    symlinks.refreshAreas.mockResolvedValue(undefined);
    await advance(150);
    expect(symlinks.refreshAreas).toHaveBeenCalledTimes(2);
    expect(symlinks.refreshAreas.mock.lastCall![0].has('rejections')).toBe(true);
    expect(symlinks.refreshAreas.mock.lastCall![0].has('suggestions')).toBe(true);
  });

  it('defers background-tab reads and reconciles once on return', async () => {
    live.start();
    live.activatePage();
    Stream.instances[0].send(['links']);
    await advance(150);
    symlinks.refreshAreas.mockClear();
    hidden = true;
    Stream.instances[0].send(['links'], 2);
    Stream.instances[0].send(['suggestions'], 3);
    await advance(60000);
    expect(symlinks.refreshAreas).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(150);
    expect(symlinks.refreshAreas).toHaveBeenCalledTimes(1);
  });

  it('reconnects with bounded backoff and resyncs even at an unchanged revision', async () => {
    live.start();
    Stream.instances[0].send(['count'], 100);
    await advance(150);
    Stream.instances[0].onerror?.();
    await advance(999);
    expect(Stream.instances).toHaveLength(1);
    await advance(1);
    Stream.instances[1].onopen?.();
    Stream.instances[1].send(['count'], 0, 'server-2');
    await advance(150);
    expect(symlinks.refreshCount).toHaveBeenCalledTimes(2);
    live.stop();
    await advance(60000);
    expect(Stream.instances).toHaveLength(2);
  });

  it('skips events already covered by an HTTP response and still resyncs on reconnect', async () => {
    live.start();
    Stream.instances[0].send(['count']);
    await advance(150);
    symlinks.refreshCount.mockClear();
    symlinks.isAreaCurrent.mockReturnValue(true);
    Stream.instances[0].send(['suggestions', 'count'], 2);
    await advance(150);
    expect(symlinks.refreshCount).not.toHaveBeenCalled();
    Stream.instances[0].onopen?.();
    await advance(150);
    expect(symlinks.refreshCount).toHaveBeenCalledTimes(1);
  });

  it('retries failed reads and stops list updates when leaving the page', async () => {
    live.start();
    live.activatePage();
    symlinks.refreshAreas.mockRejectedValue(new Error('temporary'));
    await advance(150);
    symlinks.refreshAreas.mockResolvedValue(undefined);
    await advance(1000);
    expect(symlinks.refreshAreas).toHaveBeenCalledTimes(2);
    live.deactivatePage();
    Stream.instances[0].send(['suggestions', 'count']);
    await advance(150);
    expect(symlinks.refreshAreas).toHaveBeenCalledTimes(2);
  });
});

async function advance(milliseconds: number): Promise<void> {
  vi.advanceTimersByTime(milliseconds);
  for (let index = 0; index < 10; index++) await Promise.resolve();
}
