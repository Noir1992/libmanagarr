import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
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
    const subscribeArea = vi.fn().mockImplementation((_area: string, callback: () => Promise<void>) => {
      refresh = callback;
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
      activity = null;
      await refresh();
      expect(page['gridItems']().find((item) => item.kind === 'movie')?.downloadActivity).toBeNull();
      expect(page['gridItems']().find((item) => item.kind === 'series')?.downloadActivity?.state).toBe('manualIntervention');
    } finally {
      page.ngOnDestroy();
    }
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
