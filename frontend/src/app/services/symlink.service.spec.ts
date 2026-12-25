import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SymlinkSettings } from '../interfaces/symlinks/symlink-settings';
import { SaveSymlinkLinkRequest } from '../interfaces/symlinks/symlink-decisions';
import { SymlinkLink } from '../interfaces/symlinks/symlink-link';
import { SymlinkSuggestion } from '../interfaces/symlinks/symlink-suggestion';
import { AppI18nService } from './app-i18n.service';
import { SymlinkService } from './symlink.service';

describe('SymlinkService', () => {
  let service: SymlinkService;
  let http: HttpTestingController;

  const base = '/api/settings/symlinks';
  const areaId = 'area-1';

  const settings = (revision = 0): SymlinkSettings => ({
    mediaRoot: '/media',
    storageAreas: [{ id: areaId, name: 'Media', moviesRoot: '/media/movies', seriesRoot: '/media/series' }],
    pathMappings: [{ id: 'map-1', instanceId: 'radarr-1', kind: 'Radarr', instanceRoot: '/data/movies', libManagarrRoot: '/media/movies' }],
    readerViews: [{ id: 'view-1', kind: 'Sonarr', root: '/media/series', verification: 'Unverified' }],
    revision,
    capabilityChecks: [
      { storageAreaId: areaId, status: 'NotTested', detail: 'Not tested yet.', checkedAt: null, configRevision: revision, stale: true },
    ],
  });

  const suggestion = (id = 'sug-1'): SymlinkSuggestion => ({
    id,
    matcherVersion: 'v1',
    status: 'Pending',
    radarrInstanceId: 'radarr-1',
    radarrMovieId: 70,
    radarrMovieTitle: 'Un Atto Di Violenza',
    radarrFileId: 4321,
    radarrFilePath: '/media/movies/un-atto.mkv',
    sonarrInstanceId: 'sonarr-1',
    sonarrSeriesId: 12,
    sonarrSeriesTitle: 'Specials',
    sonarrEpisodeId: 900,
    sonarrEpisodeTitle: 'Un Atto Di Violenza',
    seasonNumber: 0,
    episodeNumber: 1,
    reasons: [{ code: 'title-match', detail: 'Titles match.' }],
    alternatives: [],
    detail: null,
    configRevision: 0,
    stale: false,
    linkId: null,
    revision: 0,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
    decidedAt: null,
  });

  const link = (id = 'link-1', revision = 0): SymlinkLink => ({
    id,
    radarrInstanceId: 'radarr-1',
    radarrMovieId: 70,
    radarrMovieTitle: 'Un Atto Di Violenza',
    radarrFileId: 4321,
    sonarrInstanceId: 'sonarr-1',
    sonarrSeriesId: 12,
    sonarrSeriesTitle: 'Specials',
    sonarrEpisodeId: 900,
    sonarrEpisodeTitle: 'Un Atto Di Violenza',
    seasonNumber: 0,
    episodeNumber: 1,
    storageAreaId: areaId,
    linkPath: '/media/series/specials/s01e01.mkv',
    linkText: '/media/movies/un-atto.mkv',
    sourcePath: '/media/movies/un-atto.mkv',
    operationStatus: 'Active',
    setupStep: 'Completed',
    findings: [],
    monitoringOriginal: true,
    monitoringDisabled: true,
    autoFollowUp: true,
    desiredFilename: 'un-atto.mkv',
    appliedFilename: 'un-atto.mkv',
    sourceVersion: 'radarr:4321:5368709120',
    expectedMetadata: null,
    confirmedMetadata: null,
    suggestionId: 'sug-1',
    revision,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
    lastCheckedAt: null,
    lastSuccessfulCheckAt: null,
  });

  /** Drains the microtasks a flushed response hands through before the next request leaves. */
  const settle = async (times = 8): Promise<void> => {
    for (let index = 0; index < times; index += 1) {
      await Promise.resolve();
    }
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AppI18nService, useValue: { t: (key: string) => key } }],
    });
    service = TestBed.inject(SymlinkService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('updates an edited link in place instead of moving it to the front', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([link('first'), link('second')]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await load;
    const pending = service.saveLink({ revision: 0 } as SaveSymlinkLinkRequest, 'second');
    const request = http.expectOne(`${base}/links/second`);
    expect(request.request.method).toBe('PUT');
    request.flush({ ...link('second', 1), updatedAt: '2026-11-20T10:00:00Z' });
    await pending;
    expect(service.links().map((row) => row.id)).toEqual(['first', 'second']);
    expect(service.links()[1].revision).toBe(1);
  });

  it('reads the path configuration with its probe answers', async () => {
    const pending = service.loadSettings();
    expect(service.settingsLoading()).toBe(true);
    http.expectOne(base).flush(settings());
    await pending;
    expect(service.settings()?.storageAreas).toHaveLength(1);
    expect(service.settingsLoading()).toBe(false);
    expect(service.settingsError()).toBeNull();
  });

  it('reports a failed settings read instead of showing an empty form as unconfigured', async () => {
    const pending = service.loadSettings().catch((error: unknown) => error as Error);
    http.expectOne(base).flush({ title: 'Nope' }, { status: 500, statusText: 'Error' });
    expect((await pending)?.message).toBeDefined();
    expect(service.settingsError()).toBe('Nope');
    expect(service.settingsLoading()).toBe(false);
  });

  it('checks support automatically even while disabled and updates the returned effective state', async () => {
    const pending = service.checkCapabilities();
    expect(service.capabilityChecking()).toBe(true);
    const request = http.expectOne(`${base}/capability-check`);
    expect(request.request.method).toBe('POST');
    request.flush({
      ...settings(),
      enabled: false,
      capabilityChecks: [{ storageAreaId: areaId, status: 'Unsupported', detail: 'Symlinks are unsupported.', stale: false }],
    });
    await pending;
    expect(service.settings()?.enabled).toBe(false);
    expect(service.settings()?.capabilityChecks[0].status).toBe('Unsupported');
    expect(service.capabilityChecking()).toBe(false);
  });

  it('reports automatic verification failures separately from settings saves', async () => {
    const pending = service.checkCapabilities().catch(() => undefined);
    http.expectOne(`${base}/capability-check`).flush({ title: 'Verification unavailable' }, { status: 503, statusText: 'Unavailable' });
    await pending;
    expect(service.capabilityError()).toBe('Verification unavailable');
    expect(service.settingsError()).toBeNull();
    expect(service.capabilityChecking()).toBe(false);
  });

  it('does not let an old automatic check replace settings saved afterwards', async () => {
    const check = service.checkCapabilities();
    const oldRequest = http.expectOne(`${base}/capability-check`);
    const save = service.saveSettings({ mediaRoot: '/new-media', enabled: false });
    http.expectOne(base).flush({ ...settings(), mediaRoot: '/new-media', enabled: false });
    await save;
    oldRequest.flush({ ...settings(), mediaRoot: '/old-media', enabled: true });
    await check;
    expect(service.settings()?.mediaRoot).toBe('/new-media');
    expect(service.settings()?.enabled).toBe(false);
    expect(service.capabilityChecking()).toBe(false);
  });

  it('sends the three lists and keeps the revision with the server', async () => {
    const load = service.loadSettings();
    http.expectOne(base).flush(settings());
    await load;
    const current = service.settings()!;
    const pending = service.saveSettings({ mediaRoot: current.mediaRoot! });
    expect(service.saving()).toBe(true);
    const request = http.expectOne(base);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      mediaRoot: '/media',
      enabled: true,
    });
    request.flush(settings(1));
    await pending;
    expect(service.settings()?.revision).toBe(1);
    expect(service.saving()).toBe(false);
  });

  it('reloads the menu count immediately after enabling without opening the overview', async () => {
    const load = service.loadSettings();
    http.expectOne(base).flush({ ...settings(), enabled: false });
    await load;
    const disabledPoll = service.refreshCount();
    http.expectOne(`${base}/count`).flush({ count: 0 });
    await disabledPoll;
    expect(service.pendingCount()).toBe(0);

    const save = service.saveSettings({ mediaRoot: '/media', enabled: true });
    http.expectOne(base).flush({ ...settings(), enabled: true });
    await save;
    expect(service.saving()).toBe(false);
    const refresh = http.expectOne(`${base}/count`);
    expect(refresh.request.method).toBe('GET');
    refresh.flush({ count: 1 });
    await settle();
    expect(service.pendingCount()).toBe(1);
    http.expectNone(`${base}/links`);
    http.expectNone(`${base}/rejections`);
  });

  it('ignores a late disabled poll after the fresh enabled count has arrived', async () => {
    const load = service.loadSettings();
    http.expectOne(base).flush({ ...settings(), enabled: false });
    await load;
    const oldPoll = service.refreshCount();
    const oldRequest = http.expectOne(`${base}/count`);

    const save = service.saveSettings({ mediaRoot: '/media', enabled: true });
    http.expectOne(base).flush({ ...settings(), enabled: true });
    await save;
    http.expectOne(`${base}/count`).flush({ count: 1 });
    await settle();
    expect(service.pendingCount()).toBe(1);

    oldRequest.flush({ count: 0 });
    await oldPoll;
    expect(service.pendingCount()).toBe(1);
  });

  it('hides the count when disabled and ignores in-flight responses without starting another read', async () => {
    const oldPoll = service.refreshCount();
    const oldRequest = http.expectOne(`${base}/count`);
    const save = service.saveSettings({ mediaRoot: '/media', enabled: false });
    http.expectOne(base).flush({ ...settings(), enabled: false });
    await save;
    expect(service.pendingCount()).toBe(0);
    http.expectNone(`${base}/count`);
    oldRequest.flush({ count: 1 });
    await oldPoll;
    expect(service.suggestions()).toEqual([]);
    expect(service.pendingCount()).toBe(0);
  });

  it('keeps enabling successful if the subsequent count reload fails', async () => {
    const load = service.loadSettings();
    http.expectOne(base).flush({ ...settings(), enabled: false });
    await load;
    const save = service.saveSettings({ mediaRoot: '/media', enabled: true });
    http.expectOne(base).flush({ ...settings(), enabled: true });
    await save;
    http.expectOne(`${base}/count`).flush({ title: 'Count unavailable' }, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(service.settings()?.enabled).toBe(true);
    expect(service.settingsError()).toBeNull();
    expect(service.saving()).toBe(false);
    expect(service.overviewError()).toBe('Count unavailable');
  });

  it('keeps the refused field of a validation answer where the form can show it', async () => {
    const pending: Promise<string | null> = service.saveSettings({ mediaRoot: '' }).then(
      () => null,
      (error: unknown) => (error as Error).message,
    );
    http
      .expectOne(base)
      .flush(
        { title: 'One or more errors occurred.', errors: { 'symlinks.mediaRoot': ['The media root is required.'] } },
        { status: 400, statusText: 'Bad Request' },
      );
    expect(await pending).toBe('The media root is required.');
    expect(service.fieldErrors()['symlinks.mediaRoot']).toBe('The media root is required.');
    expect(service.settingsError()).toBe('The media root is required.');
    expect(service.saving()).toBe(false);
  });

  it('replaces the stored probe answer for the tested area only', async () => {
    const load = service.loadSettings();
    http.expectOne(base).flush({ ...settings(), capabilityChecks: [] } satisfies SymlinkSettings);
    await load;
    const pending = service.testCapability(areaId);
    const request = http.expectOne(`${base}/storage-areas/${areaId}/capability-test`);
    expect(request.request.method).toBe('POST');
    request.flush({
      storageAreaId: areaId,
      status: 'Available',
      detail: 'Symlink created and read back.',
      checkedAt: '2026-11-05T09:00:00Z',
      configRevision: 0,
      stale: false,
    });
    const check = await pending;
    expect(check.status).toBe('Available');
    expect(service.settings()?.capabilityChecks).toEqual([check]);
    expect(service.capabilityStates()[areaId].busy).toBe(false);
    expect(service.capabilityStates()[areaId].success).toBe(true);
  });

  it('reads suggestions, links and declines together', async () => {
    const pending = service.loadOverview();
    http.expectOne(`${base}/links`).flush([link()]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    http.expectOne(`${base}/rejections`).flush([]);
    await pending;
    expect(service.suggestions()).toHaveLength(1);
    expect(service.links()).toHaveLength(1);
    expect(service.overviewLoading()).toBe(false);
  });

  it('asks the preview route what confirming would do', async () => {
    const pending = service.previewLink({
      radarrInstanceId: 'radarr-1',
      radarrMovieId: 70,
      sonarrInstanceId: 'sonarr-1',
      sonarrSeriesId: 12,
      sonarrEpisodeId: 900,
      radarrFileId: null,
    });
    const request = http.expectOne(`${base}/preview`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      radarrInstanceId: 'radarr-1',
      radarrMovieId: 70,
      sonarrInstanceId: 'sonarr-1',
      sonarrSeriesId: 12,
      sonarrEpisodeId: 900,
      radarrFileId: null,
    });
    request.flush({
      runnable: false,
      draft: link('draft'),
      blockers: [{ code: 'no-file', detail: 'No file.', detectedAt: '2026-11-05T09:00:00Z' }],
      warnings: [],
    });
    const plan = await pending;
    expect(plan.runnable).toBe(false);
    expect(plan.blockers[0].code).toBe('no-file');
  });

  it('adds the accepted link and refreshes the offered pairs after a confirm', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    http.expectOne(`${base}/rejections`).flush([]);
    await load;

    const existingLink = { path: '/media/series/existing.mkv', linkText: '../movies/movie.mkv', sonarrFileId: 88 };
    const pending = service.confirmSuggestion('sug-1', 0, 'source-v1', existingLink);
    const confirm = http.expectOne(`${base}/suggestions/sug-1/confirm`);
    expect(confirm.request.body).toEqual({ configRevision: 0, sourceVersion: 'source-v1', existingLink });
    confirm.flush(link());
    await settle();
    http.expectOne(`${base}/suggestions`).flush([{ ...suggestion(), status: 'Creating', linkId: 'link-1' } satisfies SymlinkSuggestion]);
    const created = await pending;
    expect(created.id).toBe('link-1');
    expect(service.links()).toHaveLength(1);
    expect(service.suggestions()[0].status).toBe('Creating');
  });

  it('refreshes the path configuration when the confirmed revision was refused', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    http.expectOne(`${base}/rejections`).flush([]);
    await load;

    const pending: Promise<string | null> = service.confirmSuggestion('sug-1', 0).then(
      () => null,
      (error: unknown) => (error as Error).message,
    );
    http
      .expectOne(`${base}/suggestions/sug-1/confirm`)
      .flush({ title: 'The path configuration changed.' }, { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne(base).flush(settings(2));
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    expect(await pending).toBe('The path configuration changed.');
    expect(service.settings()?.revision).toBe(2);
    expect(service.suggestionStates()['sug-1'].error).toBe('The path configuration changed.');
  });

  it('shows the declined pair as decided and reads the archive again', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    http.expectOne(`${base}/rejections`).flush([]);
    await load;

    const pending = service.rejectSuggestion('sug-1', 'Documentary, not the same film.');
    http
      .expectOne(`${base}/suggestions/sug-1/reject`)
      .flush({ ...suggestion(), status: 'Rejected', detail: 'Documentary, not the same film.' });
    await settle();
    http.expectOne(`${base}/rejections`).flush([
      {
        radarrInstanceId: 'radarr-1',
        radarrMovieId: 70,
        radarrMovieTitle: 'Un Atto Di Violenza',
        sonarrInstanceId: 'sonarr-1',
        sonarrSeriesId: 12,
        sonarrSeriesTitle: 'Specials',
        sonarrEpisodeId: 900,
        sonarrEpisodeTitle: 'Un Atto Di Violenza',
        detail: 'Documentary, not the same film.',
        createdAt: '2026-11-05T09:00:00Z',
      },
    ]);
    const rejected = await pending;
    expect(rejected.status).toBe('Rejected');
    expect(service.suggestions()[0].status).toBe('Rejected');
    expect(service.rejections()).toHaveLength(1);
  });

  it('drops a decline from the archive and lets the pair be offered again', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([
      {
        radarrInstanceId: 'radarr-1',
        radarrMovieId: 70,
        radarrMovieTitle: null,
        sonarrInstanceId: 'sonarr-1',
        sonarrSeriesId: 12,
        sonarrSeriesTitle: null,
        sonarrEpisodeId: 900,
        sonarrEpisodeTitle: null,
        detail: null,
        createdAt: '2026-11-05T09:00:00Z',
      },
    ]);
    await load;

    const pending = service.reactivateRejection({
      radarrInstanceId: 'radarr-1',
      radarrMovieId: 70,
      sonarrInstanceId: 'sonarr-1',
      sonarrSeriesId: 12,
      sonarrEpisodeId: 900,
    });
    http.expectOne(`${base}/rejections/reactivate`).flush(null);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    await pending;
    expect(service.rejections()).toHaveLength(0);
    expect(service.suggestions()).toHaveLength(1);
  });

  it('presents the remembered revision when following upgrades is switched', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([link('link-1', 4)]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await load;

    const pending = service.setFollowUp('link-1', false, 4);
    const request = http.expectOne(`${base}/links/link-1/follow-up`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ autoFollowUp: false, revision: 4 });
    request.flush({ ...link('link-1', 5), autoFollowUp: false });
    const updated = await pending;
    expect(updated.revision).toBe(5);
    expect(service.links()[0].autoFollowUp).toBe(false);
    expect(service.linkStates()['link-1'].error).toBeNull();
  });

  it('reads the register again when another writer was faster', async () => {
    const pending: Promise<string | null> = service.setFollowUp('link-1', false, 2).then(
      () => null,
      (error: unknown) => (error as Error).message,
    );
    http.expectOne(`${base}/links/link-1/follow-up`).flush({ title: 'The entry changed.' }, { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne(`${base}/links`).flush([link('link-1', 9)]);
    expect(await pending).toBe('The entry changed.');
    expect(service.links()[0].revision).toBe(9);
    expect(service.linkStates()['link-1'].error).toBe('The entry changed.');
  });

  for (const fails of [false, true]) {
    it(`retains repair warnings and busy state beyond acceptance until the worker ${fails ? 'reports a failure' : 'finishes'}`, async () => {
      const finding = { code: 'metadata-mapping-unavailable', detail: 'Original problem.', detectedAt: '2026-11-20T12:00:00Z' };
      const original = { ...link('link-1', 3), findings: [finding] };
      const read = async (rows: SymlinkLink[]): Promise<void> => {
        const pending = service.refreshProgress();
        http.expectOne(`${base}/links`).flush(rows);
        await settle();
        http.expectOne(`${base}/suggestions`).flush([]);
        http.expectOne(`${base}/rejections`).flush([]);
        await pending;
      };
      await read([original]);
      const retry = service.retryLink('link-1', 3);
      expect(service.linkStates()['link-1'].repairing).toBe(true);
      const queued: SymlinkLink = { ...link('link-1', 4), setupStep: 'MonitoringDisabled' };
      http.expectOne(`${base}/links/link-1/retry`).flush(queued);
      await retry;
      expect(service.links()[0].findings).toEqual([finding]);
      expect(service.linkStates()['link-1'].busy).toBe(true);
      expect(service.linkStates()['link-1'].success).toBe(false);
      await expect(service.retryLink('link-1', 4)).rejects.toThrow();
      http.expectNone(`${base}/links/link-1/retry`);

      // An older completed snapshot must not finish a newer repair attempt.
      await read([link('link-1', 3)]);
      expect(service.links()[0].findings).toEqual([finding]);
      expect(service.linkStates()['link-1'].repairing).toBe(true);
      // A failed refresh is not an outcome of the background repair.
      const failedRead = service.refreshProgress();
      http.expectOne(`${base}/links`).flush('Unavailable', { status: 503, statusText: 'Unavailable' });
      await failedRead;
      expect(service.linkStates()['link-1'].repairing).toBe(true);
      await read([{ ...queued, revision: 5, setupStep: 'RescanRequested' }]);
      expect(service.links()[0].findings).toEqual([finding]);
      expect(service.linkStates()['link-1'].repairing).toBe(true);
      const nextFinding = { ...finding, detail: 'Repair did not fix the problem.' };
      await read([
        fails
          ? { ...queued, revision: 6, setupStep: 'MetadataMatched', findings: [nextFinding] }
          : { ...link('link-1', 6), findings: [{ ...finding, code: 'language-mapping-unavailable', detail: 'Telugu retained.' }] },
      ]);
      expect(service.linkStates()['link-1'].busy).toBe(false);
      expect(service.linkStates()['link-1'].repairing).not.toBe(true);
      expect(service.linkStates()['link-1'].success).toBe(!fails);
      expect(service.links()[0].findings[0].detail).toBe(fails ? nextFinding.detail : 'Telugu retained.');
    });
  }

  it('clears the repair lock after a rejected request and exposes the refusal', async () => {
    const pending = service.retryLink('link-1', 3).catch((error: Error) => error.message);
    http.expectOne(`${base}/links/link-1/retry`).flush({ detail: 'Repair refused.' }, { status: 400, statusText: 'Bad Request' });
    expect(await pending).toBe('Repair refused.');
    expect(service.linkStates()['link-1'].busy).toBe(false);
    expect(service.linkStates()['link-1'].repairing).not.toBe(true);
    expect(service.linkStates()['link-1'].error).toBe('Repair refused.');
  });

  it('tracks pending deletion refresh until its replacement suggestions arrive', async () => {
    const pending = service.refreshProgress();
    http.expectOne(`${base}/links`).flush([], { headers: { 'X-LibManagarr-Deletion-Refresh-Pending': 'true' } });
    await settle();
    expect(service.links()).toEqual([]);
    expect(service.deletionRefreshPending()).toBe(false);
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await pending;
    expect(service.deletionRefreshPending()).toBe(true);

    const finished = service.refreshProgress();
    http.expectOne(`${base}/links`).flush([], { headers: { 'X-LibManagarr-Deletion-Refresh-Pending': 'false' } });
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    http.expectOne(`${base}/rejections`).flush([]);
    await finished;
    expect(service.deletionRefreshPending()).toBe(false);
    expect(service.suggestions()).toHaveLength(1);
  });

  it('acknowledges the selected cleanup revision and reloads the register', async () => {
    const pending = service.acknowledgeCleanup('link-1', 3);
    const request = http.expectOne(`${base}/links/link-1/acknowledge-cleanup`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ revision: 3 });
    request.flush(null);
    await settle();
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await pending;
    expect(service.links()).toEqual([]);
  });

  it('retains the deletion until removal and refreshed suggestions can be published together', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([link('link-1', 3)]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await load;

    const pending = service.deleteLink('link-1', 3);
    expect(service.linkStates()['link-1'].deleting).toBe(true);
    expect(service.linkStates()['link-1'].busy).toBe(true);
    await service.deleteLink('link-1', 3);
    const request = http.expectOne(`${base}/links/link-1?revision=3`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    await settle();
    http.expectOne(`${base}/links`).flush([{ ...link('link-1', 4), operationStatus: 'CleanupPending' }]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await pending;
    expect(service.links()[0].operationStatus).toBe('CleanupPending');
    expect(service.linkStates()['link-1'].busy).toBe(false);
    expect(service.linkStates()['link-1'].deleting).toBe(true);

    const progress = service.refreshProgress();
    expect(service.refreshProgress()).toBe(progress);
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    expect(service.links()).toHaveLength(1);
    expect(service.suggestions()).toEqual([]);
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    expect(service.links()).toHaveLength(1);
    http.expectOne(`${base}/rejections`).flush([]);
    await progress;
    expect(service.links()).toEqual([]);
    expect(service.suggestions()).toEqual([suggestion()]);
    expect(service.rejections()).toEqual([]);
    expect(service.linkStates()['link-1'].deleting).toBe(false);
  });

  it('keeps count reads independent from an in-flight coherent overview', async () => {
    const overview = service.loadOverview();
    http.expectOne(`${base}/links`).flush([link('link-1')]);
    await settle();
    const suggestions = http.expectOne(`${base}/suggestions`);
    const rejections = http.expectOne(`${base}/rejections`);
    const count = service.refreshCount();
    http.expectOne(`${base}/count`).flush({ count: 1 });
    await count;
    suggestions.flush([suggestion()]);
    rejections.flush([]);
    await overview;
    expect(service.pendingCount()).toBe(1);
    expect(service.links()).toHaveLength(1);
    expect(service.suggestions()).toEqual([suggestion()]);
  });

  it('acknowledges a consistent overview revision for later SSE deduplication', async () => {
    const pending = service.loadOverview();
    const headers = { 'X-Symlink-Generation': 'server', 'X-Symlink-Revision': '7' };
    http.expectOne(`${base}/links`).flush([link()], { headers });
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()], { headers });
    http.expectOne(`${base}/rejections`).flush([], { headers });
    await pending;
    expect(service.isAreaCurrent('suggestions', 'server', 7)).toBe(true);
    expect(service.isAreaCurrent('links', 'server', 8)).toBe(false);
    expect(service.isAreaCurrent('links', 'restarted', 0)).toBe(false);
  });

  it('does not publish mixed list revisions from concurrent backend writes', async () => {
    const pending = service.loadOverview().catch(() => undefined);
    const headers = { 'X-Symlink-Generation': 'server', 'X-Symlink-Revision': '7' };
    http.expectOne(`${base}/links`).flush([link()], { headers });
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()], {
      headers: { ...headers, 'X-Symlink-Revision': '8' },
    });
    http.expectOne(`${base}/rejections`).flush([], { headers });
    await pending;
    expect(service.links()).toEqual([]);
    expect(service.suggestions()).toEqual([]);
    expect(service.isAreaCurrent('links', 'server', 7)).toBe(false);
    expect(service.overviewError()).toBeTruthy();
  });

  async function respondOverview(links: SymlinkLink[], suggestions: SymlinkSuggestion[] = []): Promise<void> {
    http.expectOne(`${base}/links`).flush(links);
    await settle();
    http.expectOne(`${base}/suggestions`).flush(suggestions);
    http.expectOne(`${base}/rejections`).flush([]);
  }

  it('deletes a freshly recreated link despite setup revision changes and an older progress response', async () => {
    const load = service.loadOverview();
    await respondOverview([link('old-link', 3)]);
    await load;
    const firstDelete = service.deleteLink('old-link', 3);
    http.expectOne(`${base}/links/old-link?revision=3`).flush(null);
    await settle();
    await respondOverview([], [suggestion('again')]);
    await firstDelete;

    const oldProgress = service.refreshProgress();
    const staleLinks = http.expectOne(`${base}/links`);
    const recreation = service.confirmSuggestion('again', 0);
    http.expectOne(`${base}/suggestions/again/confirm`).flush(link('new-link', 1));
    await settle();
    http.expectOne(`${base}/suggestions`).flush([{ ...suggestion('again'), status: 'Creating', linkId: 'new-link' }]);
    await recreation;
    staleLinks.flush([]);
    await oldProgress;
    expect(service.links().map((value) => value.id)).toEqual(['new-link']);

    const secondDelete = service.deleteLink('new-link', 1);
    http
      .expectOne(`${base}/links/new-link?revision=1`)
      .flush({ detail: 'Reload the register and apply the change again.' }, { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne(`${base}/links`).flush([{ ...link('new-link', 7), linkPath: '/media/series/specials/final-name.mkv' }]);
    await settle();
    expect(service.linkStates()['new-link'].busy).toBe(true);
    expect(service.linkStates()['new-link'].deleting).toBe(true);
    expect(service.linkStates()['new-link'].error).toBeNull();
    http.expectOne(`${base}/links/new-link?revision=7`).flush(null);
    await settle();
    await respondOverview([], [suggestion('again-2')]);
    await secondDelete;
    expect(service.links()).toEqual([]);
    expect(service.suggestions()).toEqual([suggestion('again-2')]);
    expect(service.linkStates()['new-link'].error).toBeNull();
    expect(service.linkStates()['new-link'].deleting).toBe(false);
    http.expectNone(`${base}/suggestions/refresh`);
  });

  for (const [name, changes] of [
    ['pairing', { sonarrEpisodeId: 901 }],
    ['source', { sourcePath: '/media/movies/other.mkv' }],
    ['source version', { sourceVersion: 'different-source-version' }],
    ['real conflict', { operationStatus: 'Conflict' }],
  ] as [string, Partial<SymlinkLink>][]) {
    it(`does not automatically delete a changed ${name} after a revision conflict`, async () => {
      const load = service.loadOverview();
      await respondOverview([link('link-1', 3)]);
      await load;
      const pending = service.deleteLink('link-1', 3).catch((error: Error) => error.message);
      http.expectOne(`${base}/links/link-1?revision=3`).flush({ detail: 'The entry changed.' }, { status: 409, statusText: 'Conflict' });
      await settle();
      const changed = { ...link('link-1', 7), ...changes };
      http.expectOne(`${base}/links`).flush([changed]);
      await settle();
      await respondOverview([changed]);
      expect(await pending).toBe('The entry changed.');
      http.expectNone(`${base}/links/link-1?revision=7`);
      expect(service.links()[0]).toEqual(changed);
      expect(service.linkStates()['link-1'].deleting).toBe(false);
    });
  }

  it('accepts a deletion already queued while refreshing a conflicting revision', async () => {
    const load = service.loadOverview();
    await respondOverview([link('link-1', 3)]);
    await load;
    const pending = service.deleteLink('link-1', 3);
    http.expectOne(`${base}/links/link-1?revision=3`).flush({}, { status: 409, statusText: 'Conflict' });
    await settle();
    const queued = { ...link('link-1', 4), operationStatus: 'CleanupPending' as const };
    http.expectOne(`${base}/links`).flush([queued]);
    await settle();
    await respondOverview([queued]);
    await pending;
    http.expectNone(`${base}/links/link-1?revision=4`);
    expect(service.linkStates()['link-1'].error).toBeNull();
    expect(service.linkStates()['link-1'].deleting).toBe(true);
  });

  it('bounds repeated revision conflicts and leaves the refreshed row available for another action', async () => {
    const load = service.loadOverview();
    await respondOverview([link('link-1', 1)]);
    await load;
    const pending = service.deleteLink('link-1', 1).catch((error: Error) => error.message);
    for (let revision = 1; revision <= 3; revision++) {
      http
        .expectOne(`${base}/links/link-1?revision=${revision}`)
        .flush({ detail: 'Still changing' }, { status: 409, statusText: 'Conflict' });
      await settle();
      if (revision < 3) {
        http.expectOne(`${base}/links`).flush([link('link-1', revision + 1)]);
        await settle();
      }
    }
    await respondOverview([link('link-1', 4)]);
    expect(await pending).toBe('Still changing');
    expect(service.links()[0].revision).toBe(4);
    expect(service.linkStates()['link-1'].deleting).toBe(false);
    http.expectNone(`${base}/links/link-1?revision=4`);
  });

  it('retains the deleting row when its replacement suggestions fail to load', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([{ ...link('link-1'), operationStatus: 'CleanupPending' }]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await load;

    const failed = service.refreshProgress();
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush({ title: 'Try again' }, { status: 503, statusText: 'Unavailable' });
    http.expectOne(`${base}/rejections`).flush([]);
    await failed;
    expect(service.links()[0].operationStatus).toBe('CleanupPending');
    expect(service.suggestions()).toEqual([]);

    const retry = service.refreshProgress();
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    http.expectOne(`${base}/rejections`).flush([]);
    await retry;
    expect(service.links()).toEqual([]);
    expect(service.suggestions()).toHaveLength(1);
    expect(service.overviewError()).toBeNull();
  });

  it('unlocks the row when the delete request itself is rejected', async () => {
    const pending = service.deleteLink('link-1', 3).catch((error: Error) => error.message);
    expect(service.linkStates()['link-1'].deleting).toBe(true);
    http.expectOne(`${base}/links/link-1?revision=3`).flush({ title: 'No permission' }, { status: 503, statusText: 'Unavailable' });
    await settle();
    http.expectOne(`${base}/links`).flush([link('link-1', 3)]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    expect(await pending).toBe('No permission');
    expect(service.linkStates()['link-1'].deleting).toBe(false);
    expect(service.linkStates()['link-1'].busy).toBe(false);
  });

  it('keeps an interrupted deletion queued on the server visible after a failed delete response', async () => {
    const pending = service.deleteLink('link-1', 3).catch(() => undefined);
    http.expectOne(`${base}/links/link-1?revision=3`).flush({ title: 'Write failed' }, { status: 503, statusText: 'Unavailable' });
    await settle();
    http.expectOne(`${base}/links`).flush([{ ...link('link-1', 4), operationStatus: 'DeletePending' }]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await pending;
    expect(service.links()[0].operationStatus).toBe('DeletePending');
    await service.deleteLink('link-1', 4);
    http.expectNone(`${base}/links/link-1?revision=4`);
  });

  it('removes a completed deletion with its suggestion and ignores an older overview response', async () => {
    const overview = service.loadOverview();
    const oldLinks = http.expectOne(`${base}/links`);
    const deletion = service.deleteLink('link-1', 3);
    http.expectOne(`${base}/links/link-1?revision=3`).flush(null);
    await settle();
    http.expectOne(`${base}/links`).flush([]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([suggestion()]);
    http.expectOne(`${base}/rejections`).flush([]);
    await deletion;
    oldLinks.flush([link('link-1', 3)]);
    await overview;
    http.expectNone(`${base}/suggestions`);
    http.expectNone(`${base}/rejections`);
    expect(service.links()).toEqual([]);
    expect(service.suggestions()).toEqual([suggestion()]);
  });

  it('answers the row a single check looked at', async () => {
    const load = service.loadOverview();
    http.expectOne(`${base}/links`).flush([link('link-1', 2)]);
    await settle();
    http.expectOne(`${base}/suggestions`).flush([]);
    http.expectOne(`${base}/rejections`).flush([]);
    await load;

    const pending = service.checkLink('link-1');
    const request = http.expectOne(`${base}/links/link-1/check`);
    expect(request.request.method).toBe('POST');
    request.flush({
      ...link('link-1', 3),
      findings: [
        { code: 'link-lost', detail: "'/media/series/specials/s01e01.mkv' is not there anymore.", detectedAt: '2026-11-06T14:00:00Z' },
      ],
      lastCheckedAt: '2026-11-06T14:00:00Z',
    });
    const checked = await pending;

    // The answer is the row the register holds now — findings and timestamp included, not the copy in hand.
    expect(checked.findings).toHaveLength(1);
    expect(service.links()[0].findings[0].code).toBe('link-lost');
    expect(service.links()[0].lastCheckedAt).toBe('2026-11-06T14:00:00Z');
    expect(service.linkStates()['link-1'].error).toBeNull();
    expect(service.linkStates()['link-1'].busy).toBe(false);
  });

  it('reads the register again when the checked row had moved underneath', async () => {
    const pending: Promise<string | null> = service
      .checkLink('link-1')
      .then(() => null)
      .catch((error: Error) => error.message);
    http.expectOne(`${base}/links/link-1/check`).flush({ title: 'The entry changed.' }, { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne(`${base}/links`).flush([link('link-1', 7)]);

    expect(await pending).toBe('The entry changed.');
    expect(service.links()[0].revision).toBe(7);
    expect(service.linkStates()['link-1'].error).toBe('The entry changed.');
  });

  it('reports a read failure without claiming the action failed', async () => {
    const pending = service.rejectSuggestion('sug-1', null);
    http.expectOne(`${base}/suggestions/sug-1/reject`).flush({ ...suggestion(), status: 'Rejected' });
    await settle();
    http.expectOne(`${base}/rejections`).flush({ title: 'Store busy' }, { status: 503, statusText: 'Unavailable' });
    const rejected = await pending;
    expect(rejected.status).toBe('Rejected');
    expect(service.overviewError()).toBe('Store busy');
    expect(service.suggestionStates()['sug-1'].error).toBeNull();
  });
});
