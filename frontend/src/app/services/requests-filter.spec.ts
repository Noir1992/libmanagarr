import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RequestsService } from './requests.service';

describe('Request filter persistence', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  });
  afterEach(() => {
    localStorage.removeItem('requests:status');
    localStorage.removeItem('filters:requests');
    TestBed.inject(HttpTestingController).verify();
  });

  it.each([
    ['approved', 'approved'],
    ['approved,declined', 'approved,declined'],
    ['all', null],
    ['invalid', 'pending'],
  ])('restores %s as %s', (stored, expected) => {
    localStorage.setItem('requests:status', stored!);
    expect(TestBed.inject(RequestsService).filters().statuses).toEqual(expected?.split(',') ?? []);
  });

  it('applies all five saved filters to the first request', async () => {
    const startDate = '2026-03-01T10:00:00.000Z';
    const endDate = '2026-03-10T12:00:00.000Z';
    localStorage.setItem('requests:status', 'pending');
    localStorage.setItem(
      'filters:requests',
      JSON.stringify({
        statuses: ['approved', 'declined'],
        requesters: ['Alice', 'Bob'],
        mediaType: 'movie',
        requested: { startDate, endDate: null },
        modified: { startDate: null, endDate },
      }),
    );
    const service = TestBed.inject(RequestsService);
    const read = service.loadAsync();
    const request = TestBed.inject(HttpTestingController).expectOne((r) => r.url === '/api/requests/');
    const params = request.request.params;
    expect(params.getAll('statuses')).toEqual(['approved', 'declined']);
    expect(params.getAll('requesters')).toEqual(['Alice', 'Bob']);
    expect(params.get('mediaType')).toBe('movie');
    expect(params.get('requestedFrom')).toBe(startDate);
    expect(params.get('modifiedTo')).toBe(endDate);
    request.flush({ requests: [], total: 0, page: 1, limit: 20 });
    await read;
  });

  it('ignores malformed storage', () => {
    localStorage.setItem('filters:requests', '{');
    expect(TestBed.inject(RequestsService).filters().statuses).toEqual(['pending']);
  });

  it('restores all over a previous status selection', async () => {
    localStorage.setItem('requests:status', 'approved');
    localStorage.setItem('filters:requests', JSON.stringify({ statuses: [], requesters: ['__all__'] }));
    const service = TestBed.inject(RequestsService);
    const read = service.loadAsync();
    const request = TestBed.inject(HttpTestingController).expectOne((r) => r.url === '/api/requests/');
    expect(request.request.params.has('statuses')).toBe(false);
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.has('requesters')).toBe(false);
    request.flush({ requests: [], total: 0, page: 1, limit: 20 });
    await read;
  });
});
