import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QueueCountSnapshot } from '../interfaces/queue/queue-count';
import { QueueLiveService } from './queue-live.service';
import { QueueRefreshService } from './queue-refresh.service';

const THIRTY_SECONDS: number = 30_000;
const COUNT_URL: string = '/api/queue/count';

function count(overrides: Partial<QueueCountSnapshot> = {}): QueueCountSnapshot {
  return { count: 4, stale: false, ...overrides };
}

describe('QueueLiveService', () => {
  let live: QueueLiveService;
  let http: HttpTestingController;
  let visible: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    visible = true;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: (): string => (visible ? 'visible' : 'hidden'),
    });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    live = TestBed.inject(QueueLiveService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    live.stop();
    vi.useRealTimers();
  });

  it('cancels action polling at logout, including late confirmations from the old session', async () => {
    const previous = live.actions;
    const pending = previous.waitForResult('accepted');
    vi.advanceTimersByTime(2000);
    const request = http.expectOne('/api/queue/actions/accepted');
    live.stop();
    expect(request.cancelled).toBe(true);
    expect(await pending).toBeUndefined();
    expect(live.actions).not.toBe(previous);
    expect(await previous.waitForResult('late')).toBeUndefined();
    vi.advanceTimersByTime(10000);
    http.verify();
  });

  it('reads once as it starts and then every half minute, once per start', () => {
    live.start();
    live.start();
    http.expectOne(COUNT_URL).flush(count({ count: 4 }));
    expect(live.count()).toBe(4);
    expect(live.badge()).toBe('4');

    vi.advanceTimersByTime(THIRTY_SECONDS);
    http.expectOne(COUNT_URL).flush(count({ count: 5 }));

    expect(live.count()).toBe(5);
    // The interval answer is the whole queue state of 30 seconds ago, so asking sooner repeats it.
    vi.advanceTimersByTime(THIRTY_SECONDS - 1);
    http.expectNone(COUNT_URL);
  });

  it('keeps the whole count where the badge has to stop', () => {
    live.start();
    http.expectOne(COUNT_URL).flush(count({ count: 1234 }));

    expect(live.count()).toBe(1234);
    expect(live.badge()).toBe('999+');
  });

  it('never starts the next read while one is open', () => {
    live.start();
    vi.advanceTimersByTime(THIRTY_SECONDS * 3);

    const open = http.match(() => true);
    expect(open).toHaveLength(1);
    open.forEach((request): void => request.flush(count({ count: 2 })));

    vi.advanceTimersByTime(THIRTY_SECONDS);
    http.expectOne(COUNT_URL).flush(count({ count: 7 }));

    expect(live.count()).toBe(7);
  });

  it('stops reading in a hidden tab and reconciles on the way back', () => {
    live.start();
    http.expectOne(COUNT_URL).flush(count());

    visible = false;
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(THIRTY_SECONDS * 2);
    http.expectNone(COUNT_URL);

    visible = true;
    document.dispatchEvent(new Event('visibilitychange'));
    http.expectOne(COUNT_URL).flush(count({ count: 9 }));

    expect(live.count()).toBe(9);
  });

  it('keeps the last known count through a failed read and admits it is out of date', () => {
    live.start();
    http.expectOne(COUNT_URL).flush(count({ count: 6 }));

    vi.advanceTimersByTime(THIRTY_SECONDS);
    http.expectOne(COUNT_URL).error(new ProgressEvent('error'));

    expect(live.count()).toBe(6);
    expect(live.stale()).toBe(true);

    vi.advanceTimersByTime(THIRTY_SECONDS);
    http.expectOne(COUNT_URL).flush(count({ count: 2 }));

    expect(live.count()).toBe(2);
    expect(live.stale()).toBe(false);
  });

  it('reports no count at all before the first read lands', () => {
    live.start();

    expect(live.count()).toBe(0);
    expect(live.badge()).toBe('0');
    expect(live.stale()).toBe(false);
    http.expectOne(COUNT_URL).error(new ErrorEvent('network error'));
    expect(live.snapshot()).toBeNull();
    expect(live.stale()).toBe(true);
    live.stop();
    expect(live.stale()).toBe(false);
  });

  it('uses the first stream frame for the initial read without issuing a duplicate request', () => {
    const updates = TestBed.inject(QueueRefreshService);
    updates.beginSession();
    live.start();
    http.expectNone(COUNT_URL);
    updates.receive(['queue']);
    http.expectOne(COUNT_URL).flush(count());
    vi.advanceTimersByTime(THIRTY_SECONDS * 2);
    http.expectNone(COUNT_URL);
    expect(live.count()).toBe(4);
  });

  it('starts the fallback when the stream never delivers the initial frame', () => {
    TestBed.inject(QueueRefreshService).beginSession();
    live.start();
    vi.advanceTimersByTime(1000);
    http.expectOne(COUNT_URL).flush(count());
    vi.advanceTimersByTime(THIRTY_SECONDS);
    http.expectOne(COUNT_URL).flush(count({ count: 2 }));
    expect(live.count()).toBe(2);
  });

  it('stops polling when connected, falls back on disconnect and reconciles on reconnect', () => {
    const updates = TestBed.inject(QueueRefreshService);
    updates.receive(['queue']);
    live.start();
    http.expectOne(COUNT_URL).flush(count());
    updates.receive(['downloads']);
    vi.advanceTimersByTime(THIRTY_SECONDS * 3);
    http.expectNone(COUNT_URL);
    updates.receive(['queue']);
    http.expectOne(COUNT_URL).flush(count({ count: 8 }));
    updates.disconnect();
    vi.advanceTimersByTime(THIRTY_SECONDS / 2);
    // A duplicate disconnect must not postpone the scheduled fallback.
    updates.disconnect();
    vi.advanceTimersByTime(THIRTY_SECONDS / 2);
    http.expectOne(COUNT_URL).flush(count({ count: 5 }));
    updates.receive(['queue']);
    http.expectOne(COUNT_URL).flush(count({ count: 0 }));
    expect(live.count()).toBe(0);
    vi.advanceTimersByTime(THIRTY_SECONDS * 2);
    http.expectNone(COUNT_URL);
  });

  it('coalesces updates during a read and cancels outstanding requests at logout', () => {
    const updates = TestBed.inject(QueueRefreshService);
    live.start();
    const first = http.expectOne(COUNT_URL);
    updates.receive(['queue']);
    updates.receive(['queue']);
    http.expectNone(COUNT_URL);
    first.flush(count());
    const next = http.expectOne(COUNT_URL);
    live.stop();
    expect(next.cancelled).toBe(true);
    expect(live.snapshot()).toBeNull();
  });

  it('retries failed reads even while connected and returns to push on success', () => {
    TestBed.inject(QueueRefreshService).receive(['queue']);
    live.start();
    http.expectOne(COUNT_URL).error(new ProgressEvent('error'));
    vi.advanceTimersByTime(THIRTY_SECONDS);
    http.expectOne(COUNT_URL).flush(count());
    expect(live.count()).toBe(4);
    vi.advanceTimersByTime(THIRTY_SECONDS * 2);
    http.expectNone(COUNT_URL);
  });

  it('forgets the count once the session ends', () => {
    live.start();
    http.expectOne(COUNT_URL).flush(count({ count: 4 }));

    live.stop();

    expect(live.snapshot()).toBeNull();
    expect(live.count()).toBe(0);
    vi.advanceTimersByTime(THIRTY_SECONDS * 2);
    http.expectNone(COUNT_URL);
  });
});
