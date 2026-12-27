import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SeerrWebhookApiService } from './seerr-webhook-api.service';

describe('SeerrWebhookApiService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] }));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('sends the revision of the saved instance on retry', async () => {
    const result = TestBed.inject(SeerrWebhookApiService).configure('http://app/api/seerr/events', 'original');
    const request = TestBed.inject(HttpTestingController).expectOne('/api/settings/seerr/webhook');
    expect(request.request.headers.get('X-Connection-Revision')).toBe('original');
    request.flush({ configured: true });
    expect((await result).configured).toBe(true);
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
