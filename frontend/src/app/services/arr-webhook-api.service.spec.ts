import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ArrWebhookApiService, DuplicateWebhookError } from './arr-webhook-api.service';

describe('ArrWebhookApiService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] }));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('only offers consolidation when the backend identifies duplicate agents', async () => {
    const api = TestBed.inject(ArrWebhookApiService);
    const http = TestBed.inject(HttpTestingController);
    const endpoint = '/api/settings/radarr/movies/webhook';
    const result = api.configure('Radarr', 'movies', 'https://proxy/app', false);
    const setup = http.expectOne(endpoint);
    expect(setup.request.method).toBe('POST');
    expect(setup.request.body).toEqual({
      callbackBaseUrl: 'https://proxy/app',
      consolidateDuplicates: false,
      applicationOrigin: window.location.origin,
    });
    setup.flush({ title: 'Duplicate webhooks', detail: 'Confirm consolidation' }, { status: 409, statusText: 'Conflict' });
    await expect(result).rejects.toBeInstanceOf(DuplicateWebhookError);

    const other = api.configure('Radarr', 'movies', 'https://proxy/app', false);
    http
      .expectOne(endpoint)
      .flush({ title: 'Webhook ownership conflict', detail: 'Different credentials' }, { status: 409, statusText: 'Conflict' });
    await expect(other).rejects.not.toBeInstanceOf(DuplicateWebhookError);
    await expect(other).rejects.toThrow('Different credentials');
  });

  it('reports the HTTP status without including a proxy error page', async () => {
    const result = TestBed.inject(ArrWebhookApiService).configure('Radarr', 'movies', 'https://proxy', false);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/settings/radarr/movies/webhook')
      .flush('<html>Private proxy information</html>', { status: 504, statusText: 'Gateway Timeout' });
    await expect(result).rejects.toThrow('HTTP 504');
    await expect(result).rejects.not.toThrow('Private proxy information');
  });

  it('uses only DELETE for cleanup and reports the remote failure', async () => {
    const api = TestBed.inject(ArrWebhookApiService);
    const result = api.remove('Sonarr', 'series');
    const cleanup = TestBed.inject(HttpTestingController).expectOne('/api/settings/sonarr/series/webhook');
    expect(cleanup.request.method).toBe('DELETE');
    cleanup.flush({ detail: 'Offline' }, { status: 502, statusText: 'Bad Gateway' });
    await expect(result).rejects.toThrow('Offline');
  });
});
