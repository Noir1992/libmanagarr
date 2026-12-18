import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { QueueApiService } from './queue-api.service';

describe('QueueApiService', () => {
  let api: QueueApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(QueueApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads the queue and navigation count from separate snapshots', async () => {
    const queue = firstValueFrom(api.fetchQueue());
    const count = firstValueFrom(api.fetchCount());
    const snapshot = { fetchedAt: '2026-01-02T03:04:05Z', instances: [] };
    http.expectOne({ method: 'GET', url: '/api/queue' }).flush(snapshot);
    http.expectOne({ method: 'GET', url: '/api/queue/count' }).flush({ count: 0, stale: true });
    await expect(queue).resolves.toEqual(snapshot);
    await expect(count).resolves.toEqual({ count: 0, stale: true });
  });

  it.each(['cancel', 'import'] as const)('sends only the instance identity and queue ids for a %s preview', (action) => {
    const instance = {
      application: 'Sonarr' as const,
      instanceId: 'sonarr',
      connectionId: 'connection-1',
      name: 'Display name',
      entries: [],
      loaded: true,
      stale: false,
      error: null,
      fetchedAt: null,
    };
    api.preview(action, { instance, queueIds: [2, 3] }).subscribe();
    const request = http.expectOne({ method: 'POST', url: '/api/queue/actions/preview' });
    expect(request.request.body).toEqual({ action, application: 'Sonarr', instanceId: 'sonarr', queueIds: [2, 3] });
    request.flush({ groups: [], options: null });
  });

  it('addresses a delayed release by its queue id and release title', () => {
    const grab = {
      application: 'Radarr' as const,
      instanceId: 'movies',
      connectionId: 'connection-1',
      queueId: 42,
      releaseTitle: 'Example.Release',
    };
    api.grab(grab).subscribe();
    const request = http.expectOne({ method: 'POST', url: '/api/queue/actions/grab' });
    expect(request.request.body).toEqual(grab);
    request.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('scopes episodes, checks, confirmations and status to their respective tokens', async () => {
    api.episodes('draft', 8).subscribe();
    http.expectOne({ method: 'GET', url: '/api/queue/actions/draft/episodes/8' }).flush([]);
    const edit = { fileId: 'opaque-id', mediaId: 8, episodeIds: [2, 3], languageIds: [1], qualityId: 4, releaseGroup: 'GRP' };
    const checked = firstValueFrom(api.check('draft', [edit]));
    const check = http.expectOne({ method: 'POST', url: '/api/queue/actions/draft/check' });
    expect(check.request.body).toEqual([edit]);
    check.flush({ token: 'checked' });
    const token = (await checked).token!;
    const options = { blocklist: false, search: false, removeFromClient: false, importMode: 'auto' as const };
    api.confirm(token, options).subscribe();
    const confirm = http.expectOne({ method: 'POST', url: '/api/queue/actions/checked/confirm' });
    expect(confirm.request.body).toEqual(options);
    confirm.flush({ state: 'running', commandId: 77 });
    const result = firstValueFrom(api.status(token));
    http
      .expectOne({ method: 'GET', url: '/api/queue/actions/checked' })
      .flush({ state: 'success', succeeded: [2], imported: ['opaque-id'], commandId: 77 });
    await expect(result).resolves.toMatchObject({ state: 'success', imported: ['opaque-id'] });
  });

  it('propagates stale-preview conflicts without repeating a write', async () => {
    const result = firstValueFrom(api.confirm('old', { blocklist: false, search: false, removeFromClient: true, importMode: null }));
    http
      .expectOne({ method: 'POST', url: '/api/queue/actions/old/confirm' })
      .flush({ code: 'changed' }, { status: 409, statusText: 'Conflict' });
    await expect(result).rejects.toMatchObject({ status: 409, error: { code: 'changed' } });
  });
});
