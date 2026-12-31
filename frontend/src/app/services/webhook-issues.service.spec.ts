import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { WebhookIssuesService } from './webhook-issues.service';

describe('WebhookIssuesService', () => {
  it('ignores late responses after sign out', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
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
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const result = TestBed.inject(WebhookIssuesService).load();
    const issues = [{ kind: 'Seerr', instanceId: 'one', reason: 'WebhookMissing' }];
    TestBed.inject(HttpTestingController).expectOne({ method: 'GET', url: '/api/settings/webhook-issues' }).flush(issues);
    await result;
    expect(TestBed.inject(WebhookIssuesService).issues()).toEqual(issues);
  });
});
