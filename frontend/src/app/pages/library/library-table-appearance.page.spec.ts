import { tooltipMessage } from '../../testing/tooltip-message';
import { page } from 'vitest/browser';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSelectHarness } from '@angular/material/select/testing';
import { of } from 'rxjs';
import { LibraryPage } from './library.page';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { MediaTitlesService } from '../../services/media-titles.service';
import { RadarrApiService } from '../../services/radarr-api.service';
import { SonarrApiService } from '../../services/sonarr-api.service';
import { SymlinkLiveService } from '../../services/symlink-live.service';
import { SonarrLibrarySeriesTable } from '../../interfaces/library/sonarr-library-series-table';

describe('Library table appearance', () => {
  let fixture: ComponentFixture<LibraryPage>;
  let series: SonarrLibrarySeriesTable;
  let element: HTMLElement;

  beforeEach(async () => {
    localStorage.removeItem('filters:library');
    const api = {
      fetchFilterValues: () => of({ genres: [], tags: [], statuses: [], qualityProfiles: [], audioLanguages: [], subtitleLanguages: [] }),
      fetchLibrary: () => of({ syncedAt: null, instances: [] }),
    };
    await TestBed.configureTestingModule({
      imports: [LibraryPage],
      providers: [
        { provide: SymlinkLiveService, useValue: { subscribeArea: () => () => undefined } },
        { provide: MediaTitlesService, useValue: { revision: signal('en:0') } },
        { provide: RadarrApiService, useValue: api },
        { provide: SonarrApiService, useValue: api },
        {
          provide: AppSettingsService,
          useValue: {
            sonarrInstances: signal([{ id: 's', name: 'Sonarr', baseUrl: 'http://sonarr', apiKey: '' }]),
            radarrInstances: signal([]),
            localeId: () => 'en-US',
            dateFormat: signal('Auto'),
            timeFormat: signal('Auto'),
            loadError: signal(null),
            titleSorting: signal({ enabled: false, ignoredLeadingWords: [] }),
            loadInstances: () => Promise.resolve(),
          },
        },
      ],
    }).compileComponents();
    TestBed.inject(AppI18nService).setLanguage('en');
    fixture = TestBed.createComponent(LibraryPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitUntil(() => fixture.componentInstance['initialLoadComplete']());
    series = {
      id: 1,
      title: 'Kabaneri of the Iron Fortress',
      titleSlug: 'series',
      url: 'http://sonarr/series/series',
      status: 'continuing',
      qualityProfileName: 'HD',
      monitored: true,
      upgradeUntilCustomFormatScore: 0,
      libraryStatus: 'partial',
      affectedSeasons: 2,
      affectedEpisodes: 3,
      seasons: [
        {
          number: 1,
          monitored: true,
          episodes: [
            { number: 1, title: 'Present', hasFile: true, monitored: true, customFormatScore: 0, airDateUtc: null },
            { number: 2, title: 'Missing', hasFile: false, monitored: true, customFormatScore: 100, airDateUtc: null },
          ],
        },
        {
          number: 2,
          monitored: false,
          episodes: [{ number: 1, title: 'Unmonitored', hasFile: false, monitored: false, customFormatScore: null, airDateUtc: null }],
        },
      ],
    };
    const page = fixture.componentInstance;
    page['viewMode'].set('table');
    page['initialLoadComplete'].set(true);
    page['loading'].set(false);
    page['sonarrInstanceTables'].set([{ instanceId: 's', instanceName: 'Sonarr', syncedAt: null, series: [series] }]);
    page['radarrInstanceTables'].set([
      {
        instanceId: 'r',
        instanceName: 'Radarr',
        syncedAt: null,
        movies: [
          {
            id: 2,
            title: 'My Neighbor Totoro',
            titleSlug: 'movie',
            url: 'http://radarr/movie/movie',
            status: 'released',
            qualityProfileName: 'HD',
            monitored: true,
            hasFile: true,
            customFormatScore: -1,
            upgradeUntilCustomFormatScore: 0,
            airDateUtc: null,
            resolution: null,
            size: null,
          },
        ],
      },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    element = fixture.nativeElement;
  });

  afterEach(() => localStorage.removeItem('filters:library'));

  it.each([
    ['Läuft', 'running'],
    ['Wird fortgesetzt', 'continuing'],
  ])('sends only the selected air status for %s even with raw Sonarr filter values', async (label, status) => {
    TestBed.inject(AppI18nService).setLanguage('de');
    const api = TestBed.inject(SonarrApiService);
    vi.spyOn(api, 'fetchFilterValues').mockReturnValue(
      of({ genres: [], tags: [], statuses: ['Continuing'], qualityProfiles: [], audioLanguages: [], subtitleLanguages: [] }),
    );
    const fetchLibrary = vi.spyOn(api, 'fetchLibrary');
    await fixture.componentInstance['loadFilterValues']();
    fixture.componentInstance['filteredCounts'].set({ 'status-filter': { continuing: 2, running: 1, __all__: 3 } });
    cell('.filter-toggle-button').click();
    await fixture.whenStable();

    const select = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatSelectHarness.with({ selector: '[aria-label="Ausstrahlungsstatus"]' }),
    );
    await select.open();
    const options = await select.getOptions();
    expect(await Promise.all(options.map((option) => option.getText()))).toEqual(['Alle(3)', 'Wird fortgesetzt(2)', 'Läuft(1)']);
    await select.clickOptions({ text: new RegExp('^' + label) });
    await select.close();

    expect(fetchLibrary).toHaveBeenLastCalledWith(expect.objectContaining({ statuses: [status] }));
    expect(await select.getValueText()).toBe(label);
  });

  it('distinguishes running and continuing series in the status column', async () => {
    const component = fixture.componentInstance;
    component['sonarrInstanceTables'].update((tables) => [
      { ...tables[0], series: [series, { ...series, id: 2, title: 'Second series', status: 'running' }] },
    ]);
    await fixture.whenStable();

    expect(page.getByText('Running', { exact: true }).element()).toHaveAttribute('data-tone', 'warning');
    expect(page.getByText('Continuing', { exact: true }).element()).toHaveAttribute('data-tone', 'info');
  });

  function cell(selector: string): HTMLElement {
    const result = element.querySelector<HTMLElement>(selector);
    if (!result) throw new Error(`Missing ${selector}`);
    return result;
  }

  it('finds movie and series titles by exact text independently of their link and expand icons', () => {
    expect(page.getByText('Kabaneri of the Iron Fortress', { exact: true }).element()).toBeVisible();
    expect(page.getByText('My Neighbor Totoro', { exact: true }).element()).toBeVisible();
  });

  it('renders plural headings, colored statuses, target-relative movie scores and icon-only links', () => {
    const headers = Array.from(element.querySelectorAll('app-sonarr-table th')).map((header) => header.textContent?.trim());
    expect(headers).toContain('Seasons');
    expect(headers).toContain('Episodes');
    expect(headers.at(-1)).toBe('Library status');
    expect(cell('app-sonarr-table .mat-column-status span').dataset['tone']).toBe('info');
    expect(cell('app-sonarr-table .mat-column-libraryStatus span').dataset['tone']).toBe('warning');
    expect(cell('app-radarr-table .mat-column-status span').dataset['tone']).toBe('success');
    expect(cell('app-radarr-table .mat-column-hasFile span').dataset['tone']).toBe('success');
    expect(cell('app-radarr-table .score-below').textContent?.trim()).toBe('-1');
    for (const link of element.querySelectorAll('a.instance-link')) {
      expect(link.textContent?.trim()).toBe('link');
      expect(link.getAttribute('aria-label')).toContain('Open in');
    }
  });

  it('renders availability and monitoring counts on series and season rows and uses the series target for episode scores', async () => {
    expect(cell('.mat-column-affectedSeasons .availability-count').textContent?.trim()).toBe('1/2');
    expect(tooltipMessage(cell('.mat-column-affectedSeasons .availability-count'))).toBe('Monitored: 1/2');
    expect(cell('.mat-column-affectedEpisodes .availability-count').textContent?.trim()).toBe('1/3');
    expect(tooltipMessage(cell('.mat-column-affectedEpisodes .availability-count'))).toBe('Monitored: 2/3');
    cell('app-sonarr-table .series-row').click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const seasonTable = cell('app-sonarr-table .detail-table');
    expect(Array.from(seasonTable.querySelectorAll('thead th')).map((header) => header.textContent?.trim())).toEqual([
      'Season',
      'Episodes',
    ]);
    const seasonCells = seasonTable.querySelectorAll('tbody > tr:first-child > td');
    expect(seasonCells[0].querySelector('.availability-count')).toBeNull();
    expect(seasonCells[1].querySelector('.availability-count')?.textContent?.trim()).toBe('1/2');
    const badges = element.querySelectorAll<HTMLElement>('app-sonarr-table .detail-table .availability-count');
    expect(Array.from(badges).map((badge) => badge.textContent?.trim())).toEqual(['1/2', '0/1']);
    expect(Array.from(badges).map((badge) => badge.dataset['tone'])).toEqual(['danger', 'warning']);
    expect(tooltipMessage(badges[1])).toContain('No');
    cell('app-sonarr-table .detail-table .clickable-row').click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const episodes = element.querySelectorAll('app-sonarr-table .episode-detail-row');
    expect(episodes[0].querySelector('.score-reached')?.textContent?.trim()).toBe('0');
    expect(episodes[1].querySelector('.score-reached')).toBeNull();
    expect(episodes[1].textContent).toContain('N/A');
  });

  it('lets series monitoring override season monitoring', () => {
    series.monitored = false;
    const count = fixture.componentInstance['seasonAvailability'](series.seasons[0], series);
    expect(count.tone).toBe('warning');
    expect(count.monitoringLabel).toContain('No');
  });
});
