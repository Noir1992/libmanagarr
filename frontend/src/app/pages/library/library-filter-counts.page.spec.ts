import { MediaTitlesService } from '../../services/media-titles.service';
import type { MockInstance } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { FilterOptionType } from '../../enums/filter-option-type';
import { RadarrLibraryBatchResponse } from '../../interfaces/library/radarr-library-batch-response';
import { MultiSelectFilterOption } from '../../interfaces/filter-option';
import { LibraryFilterValues } from '../../interfaces/library/library-filter-values';
import { AppSettingsService } from '../../services/app-settings.service';
import { RadarrApiService } from '../../services/radarr-api.service';
import { SonarrApiService } from '../../services/sonarr-api.service';
import { LibraryPage } from './library.page';
import { SymlinkLiveService } from '../../services/symlink-live.service';

describe('LibraryPage filter counts', () => {
  let page: LibraryPage;
  let radarr: Record<'fetchFilterValues' | 'fetchLibrary', MockInstance>;
  let sonarr: Record<'fetchFilterValues' | 'fetchLibrary', MockInstance>;
  const empty: LibraryFilterValues = {
    genres: [],
    tags: [],
    statuses: [],
    qualityProfiles: [],
    audioLanguages: [],
    subtitleLanguages: [],
  };

  beforeEach(() => {
    radarr = {
      fetchFilterValues: vi.fn<RadarrApiService['fetchFilterValues']>(),
      fetchLibrary: vi.fn<RadarrApiService['fetchLibrary']>(),
    };
    sonarr = {
      fetchFilterValues: vi.fn<SonarrApiService['fetchFilterValues']>(),
      fetchLibrary: vi.fn<SonarrApiService['fetchLibrary']>(),
    };
    radarr.fetchLibrary.mockReturnValue(of({ syncedAt: null, instances: [], counts: {} }));
    sonarr.fetchLibrary.mockReturnValue(of({ syncedAt: null, instances: [], counts: {} }));
    TestBed.configureTestingModule({
      providers: [
        { provide: SymlinkLiveService, useValue: { subscribeArea: () => () => undefined } },
        { provide: MediaTitlesService, useValue: { revision: signal('en:0') } },
        {
          provide: AppSettingsService,
          useValue: {
            sonarrInstances: signal([{ id: 's', name: 'Sonarr', baseUrl: '', apiKey: '' }]),
            radarrInstances: signal([{ id: 'r', name: 'Radarr', baseUrl: '', apiKey: '' }]),
            loadError: signal(null),
            titleSorting: signal({ enabled: false, ignoredLeadingWords: [] }),
          },
        },
        { provide: RadarrApiService, useValue: radarr },
        { provide: SonarrApiService, useValue: sonarr },
      ],
    });
    page = TestBed.runInInjectionContext(() => new LibraryPage());
  });

  it('combines the watched status and multiple selected accounts in the library query', async () => {
    const playbackUsers = [
      { id: 'home/a', name: 'Alex' },
      { id: 'home/b', name: 'Bo' },
    ];
    radarr.fetchFilterValues.mockReturnValue(of({ ...empty, playbackUsers }));
    sonarr.fetchFilterValues.mockReturnValue(of({ ...empty, playbackUsers }));
    await page['loadFilterValues']();
    const status = page['filterOptions']().find((option) => option.id === 'watched-filter');
    const users = page['filterOptions']().find((option) => option.id === 'watched-by-filter');
    if (status?.type !== FilterOptionType.SELECT || users?.type !== FilterOptionType.MULTISELECT)
      throw new Error('Missing playback filters');
    expect(status.options.map((option) => option.value)).toEqual(['all', 'watched', 'started', 'unwatched']);
    expect(users.options).toHaveLength(2);
    status.selectedValue = 'started';
    users.selectedValues = ['home/a', 'home/b'];
    expect(page['buildLibraryRequestFilters']()).toMatchObject({ watched: 'started', watchedBy: users.selectedValues });
  });

  it('adds movie and episode counts without creating duplicate options for casing differences', async () => {
    radarr.fetchFilterValues.mockReturnValue(
      of({
        ...empty,
        videoCodecs: ['HEVC'],
        counts: {
          'video-codec-filter': { HEVC: 3, __all__: 3 },
          'monitored-filter': { monitored: 2, notMonitored: 1, __all__: 3 },
        },
      }),
    );
    sonarr.fetchFilterValues.mockReturnValue(
      of({
        ...empty,
        videoCodecs: ['hevc', 'AV1'],
        counts: {
          'video-codec-filter': { hevc: 2, AV1: 1, __all__: 3 },
          'monitored-filter': { monitored: 1, __all__: 1 },
        },
      }),
    );
    await page['loadFilterValues']();
    const codec = page['filterOptions']().find((filter) => filter.id === 'video-codec-filter');
    if (codec?.type !== FilterOptionType.MULTISELECT) throw new Error('Missing codec filter');
    expect(codec.options).toEqual([
      { value: 'AV1', label: 'AV1', count: 1 },
      { value: 'HEVC', label: 'HEVC', count: 5 },
    ]);
    expect(codec.totalCount).toBe(6);
    const monitored = page['filterOptions']().find((filter) => filter.id === 'monitored-filter');
    if (monitored?.type !== FilterOptionType.SELECT) throw new Error('Missing monitored filter');
    expect(monitored.options.map((option) => option.count)).toEqual([4, 3, 1]);
  });

  it('keeps counts absent when an older backend response does not supply them', async () => {
    radarr.fetchFilterValues.mockReturnValue(of({ ...empty, videoCodecs: ['HEVC'] }));
    sonarr.fetchFilterValues.mockReturnValue(of(empty));
    await page['loadFilterValues']();
    const codec = page['filterOptions']().find((filter) => filter.id === 'video-codec-filter');
    if (codec?.type !== FilterOptionType.MULTISELECT) throw new Error('Missing codec filter');
    expect(codec.options[0].count).toBeUndefined();
    expect(codec.totalCount).toBeUndefined();
  });
  it('replaces full-library counts with current results while keeping options and selections', async () => {
    radarr.fetchFilterValues.mockReturnValue(
      of({ ...empty, videoCodecs: ['HEVC', 'AV1'], counts: { 'video-codec-filter': { HEVC: 100, AV1: 50, __all__: 150 } } }),
    );
    sonarr.fetchFilterValues.mockReturnValue(of(empty));
    await page['loadFilterValues']();
    const codec = () => page['filterOptions']().find((filter) => filter.id === 'video-codec-filter') as MultiSelectFilterOption;
    codec().selectedValues = ['HEVC'];
    radarr.fetchLibrary.mockReturnValue(
      of({
        syncedAt: null,
        instances: [],
        counts: { 'video-codec-filter': { HEVC: 1, __all__: 1 }, 'episode-type-filter': { movie: 1, __all__: 1 } },
      }),
    );
    sonarr.fetchLibrary.mockReturnValue(
      of({
        syncedAt: null,
        instances: [],
        counts: { 'video-codec-filter': { hevc: 2, __all__: 2 }, 'episode-type-filter': { regular: 2, __all__: 2 } },
      }),
    );
    page['loadData']();
    expect(codec().selectedValues).toEqual(['HEVC']);
    expect(codec().options.map((option) => [option.value, option.count])).toEqual([
      ['AV1', 0],
      ['HEVC', 3],
    ]);
    expect(codec().totalCount).toBe(3);
    const type = page['filterOptions']().find((filter) => filter.id === 'episode-type-filter') as MultiSelectFilterOption;
    expect(type.options.map((option) => option.count)).toEqual([1, 2, 0]);
    expect(type.totalCount).toBe(3);
    radarr.fetchLibrary.mockReturnValue(of({ syncedAt: null, instances: [], counts: {} }));
    sonarr.fetchLibrary.mockReturnValue(of({ syncedAt: null, instances: [], counts: {} }));
    page['loadData']();
    expect(codec().options.map((option) => option.count)).toEqual([0, 0]);
    expect(codec().totalCount).toBe(0);
    expect(codec().selectedValues).toEqual(['HEVC']);
  });

  it('ignores an older result arriving after a newer filter request', async () => {
    radarr.fetchFilterValues.mockReturnValue(of({ ...empty, videoCodecs: ['HEVC'] }));
    sonarr.fetchFilterValues.mockReturnValue(of(empty));
    await page['loadFilterValues']();
    const oldResult = new Subject<RadarrLibraryBatchResponse>();
    const newResult = new Subject<RadarrLibraryBatchResponse>();
    radarr.fetchLibrary.mockReturnValueOnce(oldResult).mockReturnValueOnce(newResult);
    page['loadData']();
    page['loadData']();
    newResult.next({ syncedAt: null, instances: [], counts: { 'video-codec-filter': { HEVC: 1, __all__: 1 } } });
    newResult.complete();
    oldResult.next({ syncedAt: null, instances: [], counts: { 'video-codec-filter': { HEVC: 99, __all__: 99 } } });
    oldResult.complete();
    const codec = page['filterOptions']().find((filter) => filter.id === 'video-codec-filter') as MultiSelectFilterOption;
    expect(codec.options[0].count).toBe(1);
    expect(codec.totalCount).toBe(1);
    expect(page['loading']()).toBe(false);
  });
});
