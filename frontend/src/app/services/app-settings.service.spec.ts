import { ActivityService } from './activity.service';
import { provideHttpClient } from '@angular/common/http';
import type { MockInstance } from 'vitest';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ArrInstanceSettings } from '../interfaces/settings/arr-instance-settings';
import { SeerrInstanceSettings } from '../interfaces/settings/seerr-instance-settings';
import { AppI18nService } from './app-i18n.service';
import { AppSettingsService, ValidationProblemError } from './app-settings.service';

describe('AppSettingsService', () => {
  let service: AppSettingsService;
  let http: HttpTestingController;
  let i18n: Record<'t' | 'setLanguage', MockInstance>;
  let originalLanguage: string;
  let originalAccent: string | undefined;
  let originalTheme: string | undefined;

  beforeEach(() => {
    originalLanguage = document.documentElement.lang;
    originalAccent = document.documentElement.dataset['accent'];
    originalTheme = document.documentElement.dataset['theme'];
    i18n = {
      t: vi.fn<AppI18nService['t']>(),
      setLanguage: vi.fn<AppI18nService['setLanguage']>(),
    };
    i18n.t.mockImplementation((key) => key);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AppI18nService, useValue: i18n }],
    });
    service = TestBed.inject(AppSettingsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    document.documentElement.lang = originalLanguage;
    if (originalAccent === undefined) delete document.documentElement.dataset['accent'];
    else document.documentElement.dataset['accent'] = originalAccent;
    if (originalTheme === undefined) delete document.documentElement.dataset['theme'];
    else document.documentElement.dataset['theme'] = originalTheme;
  });

  function instance(id = 's1'): ArrInstanceSettings {
    return { id, name: 'Sonarr Main', baseUrl: 'http://sonarr', apiKey: 'test-key' };
  }

  async function loadInstances(): Promise<void> {
    const pending = service.loadInstances();
    http.expectOne('/api/settings/instances').flush({ sonarrInstances: [instance()], radarrInstances: [] });
    await pending;
  }

  it('shares instance reads and allows a new attempt after a failed request', async () => {
    const first = service.loadInstances();
    expect(service.loadInstances()).toBe(first);
    http.expectOne('/api/settings/instances').flush(null, { status: 503, statusText: 'Unavailable' });
    await expect(first).rejects.toThrow();
    await loadInstances();
    expect(service.sonarrInstances()).toEqual([instance()]);
  });

  it('discards late instance responses after sign-out without clearing the next session request', async () => {
    await loadInstances();
    const first = service.loadInstances();
    const stale = http.expectOne('/api/settings/instances');
    service.clearInstances();
    const next = service.loadInstances();
    stale.flush({ sonarrInstances: [instance()], radarrInstances: [instance()] });
    await first;
    expect(service.sonarrInstances()).toEqual([]);
    expect(service.radarrInstances()).toEqual([]);
    expect(service.loadInstances()).toBe(next);
    http.expectOne('/api/settings/instances').flush({ sonarrInstances: [], radarrInstances: [instance('new')] });
    await next;
    expect(service.radarrInstances()).toEqual([instance('new')]);
  });

  it.each(['save', 'delete'])('ignores a stale instance read after a successful %s', async (operation) => {
    await loadInstances();
    const pending = service.loadInstances();
    const stale = http.expectOne('/api/settings/instances');
    const change =
      operation === 'save' ? service.saveSonarrInstance(0, { ...instance(), name: 'Changed' }) : service.deleteSonarrInstance(0);
    http.expectOne('/api/settings/Sonarr/0').flush(null);
    await change;
    stale.flush({ sonarrInstances: [instance()], radarrInstances: [] });
    await pending;
    expect(service.sonarrInstances().map((item) => item.name)).toEqual(operation === 'save' ? ['Changed'] : []);
  });

  it('refreshes the busy state after a concurrent sync wins', async () => {
    TestBed.inject(ActivityService).start();
    const pending = service.syncInstance('Sonarr', 's1');
    http.expectOne('/api/settings/sync').flush({ code: 'sync_in_progress' }, { status: 409, statusText: 'Conflict' });
    await expect(pending).rejects.toThrow('settings.sync.conflict');
    http
      .expectOne('/api/notifications')
      .flush({ failedTasks: [], syncTimes: [], activities: [{ type: 'instanceSync', kind: 'Sonarr', instanceId: 's1', state: 'queued' }] });
    expect(service.isSyncing('Sonarr', 's1')).toBe(true);
    expect(service.syncState('Sonarr', 's1')).toBe('queued');
  });

  it('shares simultaneous base settings requests and caches the loaded state', async () => {
    const first = service.load();
    const second = service.load();
    const request = http.expectOne('/api/settings/general');
    request.flush({ language: 'De', theme: 'Dark' });
    await Promise.all([first, second]);
    await service.load();

    http.expectNone('/api/settings/general');
    expect(service.language()).toBe('de');
    expect(service.localeId()).toBe('de');
    expect(service.theme()).toBe('dark');
    expect(service.sizeUnitSystem()).toBe('Decimal');
    expect(service.loadError()).toBeNull();
    expect(i18n.setLanguage).toHaveBeenCalledExactlyOnceWith('de');
    expect(document.documentElement.lang).toBe('de');
    expect(document.documentElement.dataset['theme']).toBe('dark');
  });

  it('keeps usable defaults and a readable error when initial settings fail', async () => {
    const pending = service.load();
    http.expectOne('/api/settings/general').flush({ detail: 'Settings unavailable' }, { status: 503, statusText: 'Unavailable' });
    await pending;

    expect(service.language()).toBe('en');
    expect(service.theme()).toBe('system');
    expect(service.loadError()).toBe('Settings unavailable');
    expect(service.accentColor()).toBe('blue');
    expect(document.documentElement.dataset['accent']).toBe('blue');
    expect(i18n.setLanguage).toHaveBeenCalledWith('en');
  });

  it('resolves the default theme from the operating-system preference', () => {
    const matchMediaSpy: MockInstance = vi.spyOn(globalThis, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);

    service.applyDefaultTheme();
    expect(document.documentElement.dataset['theme']).toBe('dark');

    matchMediaSpy.mockReturnValue({ matches: false } as MediaQueryList);
    service.applyDefaultTheme();
    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it.each([
    ['Blue', 'blue'],
    ['Violet', 'violet'],
    ['Teal', 'teal'],
    ['Green', 'green'],
    ['Pink', 'pink'],
    ['green', 'blue'],
    ['unknown', 'blue'],
    [undefined, 'blue'],
  ])('maps %s to a safe accent while keeping the other settings', async (accentColor, expected) => {
    const loading = service.load();
    http.expectOne('/api/settings/general').flush({ language: 'Fr', theme: 'Dark', accentColor });
    await loading;
    expect(service.language()).toBe('fr');
    expect(service.theme()).toBe('dark');
    expect(service.accentColor()).toBe(expected);
    expect(document.documentElement.dataset['accent']).toBe(expected);
  });

  it.each([true, false])('keeps the accent independent of the system preference (dark: %s)', async (dark) => {
    vi.spyOn(globalThis, 'matchMedia').mockReturnValue({ matches: dark } as MediaQueryList);
    const loading = service.load();
    http.expectOne('/api/settings/general').flush({ language: 'En', theme: 'System', accentColor: 'Teal' });
    await loading;
    expect(document.documentElement.dataset['theme']).toBe(dark ? 'dark' : 'light');
    expect(document.documentElement.dataset['accent']).toBe('teal');
    service.applyDefaultTheme();
    expect(service.accentColor()).toBe('blue');
    expect(document.documentElement.dataset['accent']).toBe('blue');
  });

  it('applies the accent only on success and preserves it when omitted or rejected', async () => {
    service.applyDefaultTheme();
    const saving = service.saveGeneral({ language: 'de', theme: 'light', accentColor: 'violet' });
    const request = http.expectOne('/api/settings/general');
    expect(request.request.body.accentColor).toBe('Violet');
    expect(service.accentColor()).toBe('blue');
    expect(document.documentElement.dataset['accent']).toBe('blue');
    request.flush(null);
    await saving;
    expect(service.accentColor()).toBe('violet');
    expect(document.documentElement.dataset['accent']).toBe('violet');

    const switching = service.saveGeneral({ language: 'de', theme: 'dark' });
    const change = http.expectOne('/api/settings/general');
    expect(change.request.body).not.toHaveProperty('accentColor');
    change.flush(null);
    await switching;
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(document.documentElement.dataset['accent']).toBe('violet');

    const failed = service.saveGeneral({ language: 'de', theme: 'dark', accentColor: 'pink' });
    http.expectOne('/api/settings/general').flush({}, { status: 500, statusText: 'Error' });
    await expect(failed).rejects.toThrow();
    expect(service.accentColor()).toBe('violet');
    expect(document.documentElement.dataset['accent']).toBe('violet');
  });

  it('defaults older settings to decimal and loads persisted binary units', async () => {
    expect(service.sizeUnitSystem()).toBe('Decimal');
    const loading = service.load();
    http.expectOne('/api/settings/general').flush({ language: 'En', theme: 'System', sizeUnitSystem: 'Binary' });
    await loading;
    expect(service.sizeUnitSystem()).toBe('Binary');
    const saving = service.saveGeneral({ language: 'de', theme: 'dark' });
    const request = http.expectOne('/api/settings/general');
    expect(request.request.body.sizeUnitSystem).toBe('Binary');
    request.flush(null);
    await saving;
    expect(service.sizeUnitSystem()).toBe('Binary');
  });

  it('defaults legacy settings to automatic and persists format overrides after successful saves', async () => {
    expect(service.dateFormat()).toBe('Auto');
    expect(service.timeFormat()).toBe('Auto');
    const loading = service.load();
    http.expectOne('/api/settings/general').flush({ language: 'De', theme: 'System', dateFormat: 'YearMonthDay', timeFormat: 'Hour12' });
    await loading;
    expect(service.formatDate(new Date(2026, 11, 13, 17, 4, 5), 'medium')).toBe('2026-12-13, 5:04:05 PM');
    const saving = service.saveGeneral({ language: 'fr', theme: 'light' });
    const request = http.expectOne('/api/settings/general');
    expect(request.request.body).toEqual(expect.objectContaining({ dateFormat: 'YearMonthDay', timeFormat: 'Hour12' }));
    request.flush(null);
    await saving;
    const failure = service.saveGeneral({ language: 'fr', theme: 'light', dateFormat: 'Auto' }).catch((error: unknown) => error);
    http.expectOne('/api/settings/general').flush({}, { status: 500, statusText: 'Error' });
    await failure;
    expect(service.dateFormat()).toBe('YearMonthDay');
  });

  it('changes size units only after a successful save', async () => {
    const saving = service.saveGeneral({ language: 'en', theme: 'system', sizeUnitSystem: 'Binary' });
    expect(service.sizeUnitSystem()).toBe('Decimal');
    const request = http.expectOne('/api/settings/general');
    expect(request.request.body.sizeUnitSystem).toBe('Binary');
    request.flush(null);
    await saving;
    expect(service.sizeUnitSystem()).toBe('Binary');
    const failing = service.saveGeneral({ language: 'en', theme: 'system', sizeUnitSystem: 'Decimal' }).catch((error: unknown) => error);
    http.expectOne('/api/settings/general').flush({}, { status: 500, statusText: 'Error' });
    expect(await failing).toBeInstanceOf(Error);
    expect(service.sizeUnitSystem()).toBe('Binary');
  });

  it('updates language and theme only after a successful save', async () => {
    const pending = service.saveGeneral({ language: 'fr', theme: 'light' });
    const request = http.expectOne('/api/settings/general');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      language: 'Fr',
      theme: 'Light',
      sizeUnitSystem: 'Decimal',
      dateFormat: 'Auto',
      timeFormat: 'Auto',
    });
    expect(service.language()).toBe('en');
    request.flush(null);
    await pending;

    expect(service.language()).toBe('fr');
    expect(service.localeId()).toBe('fr');
    expect(service.theme()).toBe('light');
    expect(document.documentElement.lang).toBe('fr');
  });

  it('maps validation errors without changing saved settings', async () => {
    const pending = service.saveGeneral({ language: 'de', theme: 'dark' }).then(
      (): never => {
        throw new Error('Expected request failure');
      },
      (error) => error as ValidationProblemError,
    );
    http.expectOne('/api/settings/general').flush(
      {
        title: 'Validation failed',
        detail: 'Invalid settings',
        errors: { language: ['Unsupported language', '', 42], theme: 'malformed', other: ['  '] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    const error = await pending;

    expect(error).toEqual(expect.any(ValidationProblemError));
    expect(error!.message).toBe('Unsupported language');
    expect(error!.fieldErrors).toEqual({ language: ['Unsupported language'] });
    expect(service.language()).toBe('en');
    expect(service.theme()).toBe('system');
    expect(i18n.setLanguage).not.toHaveBeenCalled();
  });

  it('does not replace an instance in memory when saving fails', async () => {
    await loadInstances();
    const pending = service.saveSonarrInstance(0, { ...instance(), name: 'Changed' }).then(
      (): never => {
        throw new Error('Expected request failure');
      },
      (error) => error as Error,
    );
    http.expectOne('/api/settings/Sonarr/0').flush({ detail: 'Cannot save' }, { status: 500, statusText: 'Error' });

    expect((await pending)!.message).toBe('Cannot save');
    expect(service.sonarrInstances()).toEqual([instance()]);
  });

  it('updates and deletes instances after successful responses without affecting the other application', async () => {
    await loadInstances();
    const updated = { ...instance(), name: 'Updated' };
    const publicInstance = { id: updated.id, name: updated.name, baseUrl: updated.baseUrl };
    const saving = service.saveSonarrInstance(0, updated);
    http.expectOne('/api/settings/Sonarr/0').flush(null);
    await saving;
    expect(service.sonarrInstances()).toEqual([publicInstance]);
    expect(service.radarrInstances()).toEqual([]);

    const deleting = service.deleteSonarrInstance(0);
    const request = http.expectOne('/api/settings/Sonarr/0');
    expect(request.request.method).toBe('DELETE');
    expect(service.sonarrInstances()).toEqual([publicInstance]);
    request.flush(null);
    await deleting;
    expect(service.sonarrInstances()).toEqual([]);
  });

  function seerrInstance(): SeerrInstanceSettings {
    return { id: 'seerr-1', baseUrl: 'http://seerr', apiKey: 'test-key' };
  }

  it('loads the Seerr instance and clears the state when none is configured', async () => {
    const pending = service.loadSeerrInstance();
    http.expectOne('/api/settings/seerr').flush(seerrInstance());
    await pending;
    expect(service.seerrInstance()).toEqual(seerrInstance());

    const pendingEmpty = service.loadSeerrInstance();
    http.expectOne('/api/settings/seerr').flush(null, { status: 204, statusText: 'No Content' });
    await pendingEmpty;
    expect(service.seerrInstance()).toBeNull();
  });

  it('saves and deletes the Seerr instance only after successful responses', async () => {
    const saved: SeerrInstanceSettings = { ...seerrInstance(), baseUrl: 'http://updated-seerr' };
    const saving = service.saveSeerrInstance(saved);
    const saveRequest = http.expectOne('/api/settings/seerr');
    expect(saveRequest.request.method).toBe('PUT');
    expect(saveRequest.request.body).toEqual(saved);
    saveRequest.flush(null);
    await saving;
    expect(service.seerrInstance()).toEqual({ id: saved.id, baseUrl: saved.baseUrl });

    const deleting = service.deleteSeerrInstance();
    const deleteRequest = http.expectOne('/api/settings/seerr');
    expect(deleteRequest.request.method).toBe('DELETE');
    expect(service.seerrInstance()).toEqual({ id: saved.id, baseUrl: saved.baseUrl });
    deleteRequest.flush(null);
    await deleting;
    expect(service.seerrInstance()).toBeNull();
  });

  it('keeps the saved Seerr instance when saving fails', async () => {
    const loading = service.loadSeerrInstance();
    http.expectOne('/api/settings/seerr').flush(seerrInstance());
    await loading;

    const pending = service.saveSeerrInstance({ ...seerrInstance(), baseUrl: 'http://changed-seerr' }).then(
      (): never => {
        throw new Error('Expected request failure');
      },
      (error) => error as Error,
    );
    http.expectOne('/api/settings/seerr').flush({ detail: 'Cannot save' }, { status: 500, statusText: 'Error' });

    expect((await pending)!.message).toBe('Cannot save');
    expect(service.seerrInstance()).toEqual(seerrInstance());
  });

  it('clears the syncing state after a successful response with missing optional fields', async () => {
    const pending = service.syncInstance('Sonarr', 's1');
    expect(service.isSyncing('Sonarr', 's1')).toBe(true);
    const request = http.expectOne('/api/settings/sync');
    expect(request.request.body).toEqual({ kind: 'Sonarr', instanceId: 's1' });
    request.flush({});

    expect(await pending).toEqual({ message: '', syncedAt: null, itemCount: 0 });
    expect(service.isSyncing('Sonarr', 's1')).toBe(false);
  });

  it('clears the syncing state and propagates server errors after a failed sync', async () => {
    const pending = service.syncInstance('Radarr', 'r1').then(
      (): never => {
        throw new Error('Expected request failure');
      },
      (error) => error as Error,
    );
    expect(service.isSyncing('Radarr', 'r1')).toBe(true);
    http.expectOne('/api/settings/sync').flush({ title: 'Sync failed' }, { status: 502, statusText: 'Bad Gateway' });

    expect((await pending)!.message).toBe('Sync failed');
    expect(service.isSyncing('Radarr', 'r1')).toBe(false);
  });

  it('keeps a running synchronization of another instance while one finishes', async () => {
    const firstSync = service.syncInstance('Sonarr', 's1');
    const secondSync = service.syncInstance('Radarr', 'r2');
    const requests = http.match('/api/settings/sync');

    expect(requests).toHaveLength(2);
    expect(service.isSyncing('Sonarr', 's1')).toBe(true);
    expect(service.isSyncing('Radarr', 'r2')).toBe(true);

    requests[0].flush({ itemCount: 3 });
    expect(await firstSync).toEqual({ message: '', syncedAt: null, itemCount: 3 });
    expect(service.isSyncing('Sonarr', 's1')).toBe(false);
    expect(service.isSyncing('Radarr', 'r2')).toBe(true);

    requests[1].flush({ itemCount: 1 });
    await secondSync;
    expect(service.isSyncing('Radarr', 'r2')).toBe(false);
  });

  it('keeps the fixed log path and updates settings only after success', async () => {
    const logging = { path: 'new-logs', retentionDays: 7, minimumLevel: 'Warning' as const };
    const pending = service.saveLoggingSettings(logging);
    const request = http.expectOne('/api/settings/logging');
    expect(request.request.body).toEqual({ logging: { ...logging, path: './logs' } });
    expect(service.logging().path).toBe('./logs');
    request.flush(null);
    await pending;
    expect(service.logging()).toEqual({ ...logging, path: './logs' });
  });

  it('loads title rules with defaults for old installations', async () => {
    const pending = service.load();
    http.expectOne('/api/settings/general').flush({ language: 'En', theme: 'System' });
    await pending;
    expect(service.titleSorting()).toEqual({ enabled: false, ignoredLeadingWords: [] });
  });

  it('loads sign-in protection limits with defaults for old installations', async () => {
    const pending = service.load();
    http.expectOne('/api/settings/general').flush({ language: 'En', theme: 'System' });
    await pending;
    expect(service.authProtection()).toEqual({ requestsPerMinute: 10, maxFailedAttempts: 5 });
  });

  it('fills only the missing half of a partial sign-in protection section', async () => {
    const pending = service.load();
    http.expectOne('/api/settings/general').flush({ language: 'En', theme: 'System', authProtection: { requestsPerMinute: 3 } });
    await pending;
    expect(service.authProtection()).toEqual({ requestsPerMinute: 3, maxFailedAttempts: 5 });
  });

  it('uses confirmed normalized title rules and preserves them during general saves', async () => {
    const rules = { enabled: true, ignoredLeadingWords: ['  The ', 'the', 'A'] };
    const pending = service.saveTitleSorting(rules);
    const request = http.expectOne('/api/settings/title-sorting');
    expect(request.request.body).toEqual(rules);
    expect(service.titleSorting()).toEqual({ enabled: false, ignoredLeadingWords: [] });
    request.flush({ enabled: true, ignoredLeadingWords: ['The', 'A'] });
    await pending;
    rules.ignoredLeadingWords.push('An');
    expect(service.titleSorting()).toEqual({ enabled: true, ignoredLeadingWords: ['The', 'A'] });
    const generalSave = service.saveGeneral({ language: 'de', theme: 'dark' });
    const generalRequest = http.expectOne('/api/settings/general');
    expect(generalRequest.request.body).toEqual({
      language: 'De',
      theme: 'Dark',
      sizeUnitSystem: 'Decimal',
      dateFormat: 'Auto',
      timeFormat: 'Auto',
    });
    generalRequest.flush(null);
    await generalSave;
    expect(service.titleSorting()).toEqual({ enabled: true, ignoredLeadingWords: ['The', 'A'] });
  });

  it('preserves saved title rules on validation and network failures', async () => {
    const loaded = service.load();
    http
      .expectOne('/api/settings/general')
      .flush({ language: 'En', theme: 'System', titleSorting: { enabled: true, ignoredLeadingWords: ['The'] } });
    await loaded;
    const pending = service.saveTitleSorting({ enabled: false, ignoredLeadingWords: ['two words'] });
    http
      .expectOne('/api/settings/title-sorting')
      .flush({ errors: { 'titleSorting.ignoredLeadingWords[0]': ['Single word required'] } }, { status: 400, statusText: 'Bad Request' });
    await expect(pending).rejects.toBeInstanceOf(ValidationProblemError);
    expect(service.titleSorting()).toEqual({ enabled: true, ignoredLeadingWords: ['The'] });
    const network = service.saveTitleSorting({ enabled: false, ignoredLeadingWords: [] });
    http.expectOne('/api/settings/title-sorting').error(new ProgressEvent('error'));
    await expect(network).rejects.toBeInstanceOf(Error);
    expect(service.titleSorting()).toEqual({ enabled: true, ignoredLeadingWords: ['The'] });
  });
});
