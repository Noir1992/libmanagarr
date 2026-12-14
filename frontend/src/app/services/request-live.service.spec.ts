import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RequestCountSnapshot, RequestLiveService } from './request-live.service';

class Source {
  static instances: Source[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  ready: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    Source.instances.push(this);
  }
  addEventListener(_type: string, handler: () => void): void {
    this.ready = handler;
  }
  close(): void {
    this.closed = true;
  }
  send(revision: number, pending: number): void {
    this.onmessage?.({ data: JSON.stringify(snapshot(revision, pending)) });
  }
}
const snapshot = (revision: number, pending: number): RequestCountSnapshot => ({
  generation: 'one',
  revision,
  pending,
  status: 'ok',
  checkedAt: '2026-12-01T00:00:00Z',
});

describe('RequestLiveService', () => {
  let live: RequestLiveService;
  let http: HttpTestingController;
  beforeEach(() => {
    vi.useFakeTimers();
    Source.instances = [];
    vi.stubGlobal('EventSource', Source);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    live = TestBed.inject(RequestLiveService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    live.stop();
    http.verify();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function connect(): Source {
    live.start();
    const source = Source.instances.at(-1)!;
    source.ready!();
    http.expectOne('/api/requests/count?refresh=true').flush(snapshot(1, 2));
    return source;
  }

  it('subscribes first, shares the initial reconcile and rejects older HTTP snapshots', async () => {
    live.start();
    live.start();
    await live.reconcile();
    http.expectNone('/api/requests/count?refresh=true');
    const source = Source.instances[0];
    source.ready!();
    const initial = http.expectOne('/api/requests/count?refresh=true');
    const reconcile = live.reconcile();
    source.send(5, 9);
    initial.flush(snapshot(2, 1));
    await reconcile;
    expect(Source.instances).toHaveLength(1);
    expect(live.pending()).toBe(9);
  });

  it('coalesces count-neutral list invalidations and never reconciles from list reads', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const unsubscribe = live.subscribe(refresh);
    const source = connect();
    await vi.advanceTimersByTimeAsync(100);
    refresh.mockClear();
    source.send(2, 2);
    source.send(3, 2);
    await vi.advanceTimersByTimeAsync(100);
    expect(refresh).toHaveBeenCalledTimes(1);
    http.expectNone('/api/requests/count?refresh=true');
    unsubscribe();
    source.send(4, 2);
    await vi.advanceTimersByTimeAsync(100);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('reconnects with a forced reconcile and cleans up late responses on logout', async () => {
    const source = connect();
    await Promise.resolve();
    source.onerror!();
    expect(source.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    const reconnect = Source.instances[1];
    reconnect.ready!();
    const read = http.expectOne('/api/requests/count?refresh=true');
    live.stop();
    read.flush(snapshot(8, 9999));
    await Promise.resolve();
    expect(live.pending()).toBeNull();
    expect(reconnect.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60000);
    expect(Source.instances).toHaveLength(2);
  });

  it('formats the badge and retains a stale count', () => {
    live.snapshot.set(snapshot(1, 1000));
    expect(live.badge()).toBe('999+');
    live.snapshot.update((value) => ({ ...value!, status: 'unreachable' }));
    expect(live.pending()).toBe(1000);
    expect(live.stale()).toBe(true);
    live.snapshot.set({ ...snapshot(2, 0), status: 'notConfigured', pending: null });
    expect(live.pending()).toBeNull();
  });

  it('clears an in-flight list refresh on logout so a new session can refresh', async () => {
    let finish!: () => void;
    live.subscribe(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    connect();
    await vi.advanceTimersByTimeAsync(100);
    live.stop();
    const refresh = vi.fn().mockResolvedValue(undefined);
    live.subscribe(refresh);
    connect();
    finish();
    await vi.advanceTimersByTimeAsync(100);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('retains hidden-tab invalidations and reloads once when visible', async () => {
    let hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    const refresh = vi.fn().mockResolvedValue(undefined);
    live.subscribe(refresh);
    const source = connect();
    await vi.advanceTimersByTimeAsync(100);
    refresh.mockClear();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    source.send(2, 2);
    source.send(3, 2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(refresh).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(100);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('performs a new reconcile after reconnect even while an old HTTP read is pending', async () => {
    live.start();
    const source = Source.instances[0];
    source.ready!();
    const old = http.expectOne('/api/requests/count?refresh=true');
    source.onerror!();
    await vi.advanceTimersByTimeAsync(1000);
    Source.instances[1].ready!();
    const current = http.expectOne('/api/requests/count?refresh=true');
    current.flush(snapshot(4, 3));
    old.flush(snapshot(9, 99));
    await Promise.resolve();
    expect(live.pending()).toBe(3);
  });
});
