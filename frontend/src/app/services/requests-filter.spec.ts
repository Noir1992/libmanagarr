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
    TestBed.inject(HttpTestingController).verify();
  });

  it.each([
    ['approved', 'approved'],
    ['all', null],
    ['invalid', 'pending'],
  ])('restores %s as %s', (stored, expected) => {
    localStorage.setItem('requests:status', stored!);
    expect(TestBed.inject(RequestsService).statusFilter()).toBe(expected);
  });

  it('persists all and resets pagination when switching status', async () => {
    const service = TestBed.inject(RequestsService);
    const read = service.setStatusFilterAsync(null);
    const request = TestBed.inject(HttpTestingController).expectOne((r) => r.url === '/api/requests/');
    expect(request.request.params.has('status')).toBe(false);
    expect(request.request.params.get('page')).toBe('1');
    expect(localStorage.getItem('requests:status')).toBe('all');
    request.flush({ requests: [], total: 0, page: 1, limit: 20 });
    await read;
  });
});
