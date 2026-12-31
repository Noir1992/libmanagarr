import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { WebhookIssuesService } from './webhook-issues.service';

describe('WebhookIssuesService', () => {
  const issues = [{ kind: 'Sonarr', instanceId: 'one', reason: 'WebhookMissing' }];

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  });

  function overlappingLoads() {
    const service = TestBed.inject(WebhookIssuesService);
    const first = service.load();
    const second = service.load();
    const [older, newer] = TestBed.inject(HttpTestingController).match('/api/settings/webhook-issues');
    return { service, first, second, older, newer };
  }

  it('keeps a successful response when the overlapping request fails', async () => {
    const { service, first, second, older, newer } = overlappingLoads();
    older.flush(issues);
    await first;
    newer.flush(null, { status: 503, statusText: 'Unavailable' });
    await expect(second).rejects.toMatchObject({ status: 503 });
    expect(service.issues()).toEqual(issues);
  });

  it('ignores an older response after a newer snapshot was applied', async () => {
    const { service, first, second, older, newer } = overlappingLoads();
    newer.flush([]);
    await second;
    older.flush(issues);
    await first;
    expect(service.issues()).toEqual([]);
  });

  it('ignores late responses after sign out', async () => {
    const service = TestBed.inject(WebhookIssuesService);
    const pending = service.load();
    service.clear();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/settings/webhook-issues')
      .flush([{ kind: 'Seerr' }]);
    await pending;
    expect(service.issues()).toEqual([]);
  });

  it('loads current issues from settings', async () => {
    const result = TestBed.inject(WebhookIssuesService).load();
    const issues = [{ kind: 'Seerr', instanceId: 'one', reason: 'WebhookMissing' }];
    TestBed.inject(HttpTestingController).expectOne({ method: 'GET', url: '/api/settings/webhook-issues' }).flush(issues);
    await result;
    expect(TestBed.inject(WebhookIssuesService).issues()).toEqual(issues);
  });
});
