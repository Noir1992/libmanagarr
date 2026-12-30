import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { WebhookIssuesService } from './webhook-issues.service';

describe('WebhookIssuesService', () => {
  it('loads current issues from settings', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const result = TestBed.inject(WebhookIssuesService).load();
    const issues = [{ kind: 'Seerr', instanceId: 'one', reason: 'WebhookMissing' }];
    TestBed.inject(HttpTestingController).expectOne({ method: 'GET', url: '/api/settings/webhook-issues' }).flush(issues);
    expect(await result).toEqual(issues);
  });
});
