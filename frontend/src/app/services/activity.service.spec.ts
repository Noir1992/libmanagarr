import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivityService } from './activity.service';
import { ScheduledTaskService } from './scheduled-task.service';

describe('ActivityService', () => {
  const url = '/api/notifications';
  let service: ActivityService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(ActivityService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    service.stop();
    vi.useRealTimers();
    http.verify();
  });

  it('coalesces updates and clears remote task and instance states on logout', () => {
    const tasks = TestBed.inject(ScheduledTaskService);
    service.refresh();
    http.expectNone(url);
    service.start();
    service.refresh();
    service.refresh();
    service.refresh();
    http.expectOne(url).flush({
      failedTasks: ['cleanup'],
      syncTimes: [],
      activities: [
        { type: 'instanceSync', kind: 'Radarr', instanceId: 'r', state: 'queued' },
        { type: 'task', taskKey: 'watchDataSync', state: 'running' },
      ],
    });
    expect(service.failedTasks()).toEqual(['cleanup']);
    expect(service.syncState('Radarr', 'r')).toBe('queued');
    expect(service.syncState('Sonarr', 'r')).toBeUndefined();
    expect(tasks.states()['watchDataSync']?.running).toBe(true);
    const pending = http.expectOne(url);
    service.stop();
    expect(pending.cancelled).toBe(true);
    expect(service.activities()).toEqual([]);
    expect(service.failedTasks()).toEqual([]);
    expect(tasks.states()['watchDataSync']).toBeUndefined();
  });

  it('backs off after errors and cancels retries when the session ends', () => {
    vi.useFakeTimers();
    service.start();
    service.refresh();
    const fail = () => http.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
    fail();
    vi.advanceTimersByTime(999);
    http.expectNone(url);
    vi.advanceTimersByTime(1);
    fail();
    vi.advanceTimersByTime(1999);
    http.expectNone(url);
    vi.advanceTimersByTime(1);
    fail();
    service.stop();
    vi.advanceTimersByTime(5000);
    expect(vi.getTimerCount()).toBe(0);
    http.expectNone(url);
  });
});
