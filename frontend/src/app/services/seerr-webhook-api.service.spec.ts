import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SeerrWebhookApiService } from './seerr-webhook-api.service';

describe('SeerrWebhookApiService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] }));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('shows a title-only error with its HTTP status', async () => {
    const result = TestBed.inject(SeerrWebhookApiService).configure('https://proxy/api/seerr/events');
    TestBed.inject(HttpTestingController)
      .expectOne('/api/settings/seerr/webhook')
      .flush({ title: 'Seerr did not confirm delivery.' }, { status: 502, statusText: 'Bad Gateway' });
    await expect(result).rejects.toThrow('HTTP 502 — Seerr did not confirm delivery.');
  });

  it('distinguishes a network failure from a response from the API', async () => {
    const result = TestBed.inject(SeerrWebhookApiService).configure('https://proxy/api/seerr/events');
    TestBed.inject(HttpTestingController).expectOne('/api/settings/seerr/webhook').error(new ProgressEvent('error'));
    await expect(result).rejects.toThrow('no response from LibManagarr');
  });

  it.each(['configure', 'remove'] as const)('exposes backend error details for %s just like the ARR service', async (operation) => {
    const api = TestBed.inject(SeerrWebhookApiService);
    const result = operation === 'configure' ? api.configure('http://app/api/seerr/events') : api.remove();
    const request = TestBed.inject(HttpTestingController).expectOne('/api/settings/seerr/webhook');
    expect(request.request.method).toBe(operation === 'configure' ? 'PUT' : 'DELETE');
    request.flush({ detail: 'Seerr could not confirm the change.' }, { status: 502, statusText: 'Bad Gateway' });
    await expect(result).rejects.toThrow('Seerr could not confirm the change.');
  });
});
