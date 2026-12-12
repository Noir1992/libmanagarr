import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { RadarrLibraryBatchResponse } from '../../interfaces/library/radarr-library-batch-response';
import { LibraryFilterValues } from '../../interfaces/library/library-filter-values';
import { LibraryPage } from './library.page';
import { AppSettingsService } from '../../services/app-settings.service';
import { AppI18nService } from '../../services/app-i18n.service';
import { MediaTitlesService } from '../../services/media-titles.service';
import { SonarrApiService } from '../../services/sonarr-api.service';
import { RadarrApiService } from '../../services/radarr-api.service';
import { SymlinkLiveService } from '../../services/symlink-live.service';
import { DownloadActivity } from '../../interfaces/library/download-activity';

describe('Library download activity', () => {
  it('keeps instance-specific activity in table, card and movie details and reloads through its live subscription', async () => {
    let activity: DownloadActivity | null = { state: 'loading', observedAt: '2026-12-11T12:00:00Z', correlated: true };
    let refresh!: () => Promise<void>;
    let refreshDownloads!: () => Promise<void>;
    const unsubscribe = vi.fn();
    const radarr = {
      fetchFilterValues: vi.fn().mockReturnValue(of({})),
      fetchLibrary: vi.fn<RadarrApiService['fetchLibrary']>().mockImplementation(() =>
        of({
          syncedAt: null,
          instances: [
            {
              instanceId: 'radarr',
              instanceName: 'Radarr',
              rows: [
                {
                  movieId: 1,
                  movieTitle: 'Movie',
                  movieTitleSlug: 'movie',
                  instanceName: 'Radarr',
                  qualityProfileName: 'HD',
                  status: 'released',
                  airDateUtc: null,
                  monitored: true,
                  hasFile: true,
                  customFormatScore: null,
                  resolution: null,
                  size: null,
                  downloadActivity: activity,
                },
              ],
            },
          ],
        }),
      ),
    };
    const sonarr = {
      fetchFilterValues: vi.fn().mockReturnValue(of({})),
      fetchLibrary: vi.fn<SonarrApiService['fetchLibrary']>().mockImplementation(() =>
        of({
          syncedAt: null,
          instances: [
            {
              instanceId: 'sonarr',
              instanceName: 'Sonarr',
              rows: [
                {
                  seriesId: 1,
                  seriesTitle: 'Series',
                  seriesTitleSlug: 'series',
                  instanceName: 'Sonarr',
                  qualityProfileName: 'HD',
                  status: 'continuing',
                  monitored: true,
                  seasons: [
                    {
                      number: 1,
                      monitored: true,
                      episodes: [
                        {
                          episodeId: 10,
                          number: 1,
                          title: 'Active',
                          airDateUtc: null,
                          hasFile: false,
                          customFormatScore: null,
                          downloadActivity: activity,
                        },
                        { episodeId: 11, number: 2, title: 'Other', airDateUtc: null, hasFile: true, customFormatScore: null },
                      ],
                    },
                  ],
                  totalEpisodes: 0,
                  airedEpisodes: 0,
                  downloadActivity: { state: 'manualIntervention', observedAt: '2026-12-11T12:00:00Z', correlated: true },
                },
              ],
            },
          ],
        }),
      ),
    };
    const subscribeArea = vi.fn().mockImplementation((area: string, callback: () => Promise<void>) => {
      if (area === 'library') refresh = callback;
      else refreshDownloads = callback;
      return unsubscribe;
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: AppI18nService, useValue: { t: (key: string) => key } },
        { provide: MediaTitlesService, useValue: { revision: signal('en:0') } },
        { provide: RadarrApiService, useValue: radarr },
        { provide: SonarrApiService, useValue: sonarr },
        { provide: SymlinkLiveService, useValue: { subscribeArea } },
        {
          provide: AppSettingsService,
          useValue: {
            loadInstances: vi.fn().mockResolvedValue(undefined),
            loadError: signal(null),
            titleSorting: signal({ enabled: false, ignoredLeadingWords: [] }),
            sonarrInstances: signal([{ id: 'sonarr', name: 'Sonarr', baseUrl: 'http://sonarr', apiKey: 'key' }]),
            radarrInstances: signal([{ id: 'radarr', name: 'Radarr', baseUrl: 'http://radarr', apiKey: 'key' }]),
          },
        },
      ],
    });
    const page = TestBed.runInInjectionContext(() => new LibraryPage());
    try {
      page.ngOnInit();
      for (let index = 0; index < 20; index++) await Promise.resolve();
      expect(subscribeArea).toHaveBeenCalledWith('library', expect.any(Function));
      expect(page['radarrInstanceTables']()[0].movies[0].downloadActivity?.state).toBe('loading');
      expect(page['sonarrInstanceTables']()[0].series[0].downloadActivity?.state).toBe('manualIntervention');
      expect(page['gridItems']().find((item) => item.kind === 'movie')?.movieData?.downloadActivity?.state).toBe('loading');
      expect(page['radarrColumns']().some((column) => column.key === 'downloadActivity')).toBe(false);
      expect(page['sonarrSeriesColumns']().some((column) => column.key === 'downloadActivity')).toBe(false);
      const episodes = page['gridItems']().find((item) => item.kind === 'series')?.seriesData?.seasons[0].episodes;
      expect(episodes?.[0].downloadActivity?.state).toBe('loading');
      expect(episodes?.[0].details?.downloadActivity?.state).toBe('loading');
      expect(episodes?.[1].downloadActivity).toBeUndefined();
      const initialResponse = await firstValueFrom<RadarrLibraryBatchResponse>(radarr.fetchLibrary.mock.results[0].value);
      const previousTable = page['radarrInstanceTables']()[0];
      const pending = new Subject<RadarrLibraryBatchResponse>();
      radarr.fetchLibrary.mockReturnValueOnce(pending.asObservable());
      activity = null;
      page['loadError'].set('Previous failure');
      const update = refreshDownloads();
      expect(page['loading']()).toBe(false);
      expect(page['loadError']()).toBe('Previous failure');
      expect(page['radarrInstanceTables']()[0]).toBe(previousTable);
      expect(radarr.fetchFilterValues).toHaveBeenCalledTimes(1);
      expect(sonarr.fetchFilterValues).toHaveBeenCalledTimes(1);
      pending.next({
        ...initialResponse,
        instances: initialResponse.instances.map((instance) => ({
          ...instance,
          rows: instance.rows.map((row) => ({ ...row, downloadActivity: null })),
        })),
      });
      pending.complete();
      await update;
      expect(page['loadError']()).toBeNull();
      expect(page['gridItems']().find((item) => item.kind === 'movie')?.downloadActivity).toBeNull();
      expect(page['gridItems']().find((item) => item.kind === 'series')?.downloadActivity?.state).toBe('manualIntervention');
      // Snapshot changes refresh filter values too, while the existing rows remain visible.
      const filters = new Subject<LibraryFilterValues>();
      radarr.fetchFilterValues.mockReturnValueOnce(filters.asObservable());
      const fullUpdate = refresh();
      expect(page['loading']()).toBe(false);
      expect(page['radarrInstanceTables']()[0].movies).toHaveLength(1);
      filters.next({ genres: [], tags: [], statuses: [], qualityProfiles: [], audioLanguages: [], subtitleLanguages: [] });
      filters.complete();
      await fullUpdate;
      expect(radarr.fetchFilterValues).toHaveBeenCalledTimes(2);
      // A failed silent read keeps the last successful data and lets the live service retry.
      const beforeFailure = page['radarrInstanceTables']()[0];
      radarr.fetchLibrary.mockReturnValueOnce(throwError(() => new Error('Temporary outage')));
      await expect(refreshDownloads()).rejects.toThrow('Temporary outage');
      expect(page['radarrInstanceTables']()[0]).toBe(beforeFailure);
      expect(page['loading']()).toBe(false);
      expect(page['loadError']()).toBeNull();
      // Live reads cannot cancel a foreground filter request.
      const foreground = new Subject<RadarrLibraryBatchResponse>();
      radarr.fetchLibrary.mockReturnValueOnce(foreground.asObservable());
      const userRequest = page['loadData']();
      expect(page['loading']()).toBe(true);
      await expect(refreshDownloads()).rejects.toThrow('Library user request in progress');
      expect(foreground.observed).toBe(true);
      foreground.next(initialResponse);
      foreground.complete();
      await userRequest;
      expect(page['loading']()).toBe(false);
    } finally {
      page.ngOnDestroy();
    }
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  });
});
