import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { MediaTitlesService } from '../../services/media-titles.service';
import { RadarrApiService } from '../../services/radarr-api.service';
import { SonarrApiService } from '../../services/sonarr-api.service';
import { SymlinkLiveService } from '../../services/symlink-live.service';
import { RadarrLibraryMovieTable } from '../../interfaces/library/radarr-library-movie-table';
import { RadarrLibraryTable } from '../../interfaces/library/radarr-library-table';
import { LibraryPage } from './library.page';

function movie(id: number, title: string, customFormatScore: number | null, hasFile: boolean): RadarrLibraryMovieTable {
  return {
    id,
    title,
    titleSlug: `movie-${id}`,
    url: '',
    status: 'released',
    qualityProfileName: 'HD',
    monitored: true,
    hasFile,
    customFormatScore,
    upgradeUntilCustomFormatScore: 0,
    airDateUtc: null,
    resolution: null,
    size: null,
  };
}

const movies: RadarrLibraryMovieTable[] = [
  movie(1, 'Zoolander', 5, true),
  movie(2, 'Alpha Bravo', null, false),
  movie(3, 'Midnight Run', -2, true),
];

describe('Library table column sorting', () => {
  let fixture: ComponentFixture<LibraryPage>;
  let element: HTMLElement;

  beforeEach(async () => {
    globalThis.localStorage.clear();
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
            sonarrInstances: signal([]),
            radarrInstances: signal([{ id: 'r', name: 'Radarr', baseUrl: 'http://radarr', apiKey: '' }]),
            localeId: () => 'en-US',
            loadError: signal(null),
            titleSorting: signal({ enabled: false, ignoredLeadingWords: [] }),
            loadInstances: () => Promise.resolve(),
          },
        },
      ],
    }).compileComponents();
    TestBed.inject(AppI18nService).setLanguage('en');
  });

  afterEach(() => {
    globalThis.localStorage.clear();
  });

  // The page clears its tables while the first load runs, so the rows arrive after that load settles.
  async function startPage(storedTableSort: string | null = null, rows: readonly RadarrLibraryMovieTable[] = movies): Promise<LibraryPage> {
    if (storedTableSort !== null) {
      globalThis.localStorage.setItem('sort:library:radarr', storedTableSort);
    }

    fixture = TestBed.createComponent(LibraryPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitUntil(() => fixture.componentInstance['initialLoadComplete']());
    const page: LibraryPage = fixture.componentInstance;
    const table: RadarrLibraryTable = { instanceId: 'r', instanceName: 'Radarr', syncedAt: null, movies: [...rows] };
    page['viewMode'].set('table');
    page['radarrInstanceTables'].set([table]);
    fixture.detectChanges();
    await fixture.whenStable();
    element = fixture.nativeElement;
    return page;
  }

  function titles(): string[] {
    return Array.from(element.querySelectorAll('app-radarr-table td.mat-column-title')).map((cell) => cell.textContent?.trim() ?? '');
  }

  function clickHeader(column: string): void {
    const header = element.querySelector<HTMLElement>(`app-radarr-table th.mat-column-${column}`);
    if (!header) throw new Error(`Missing header: ${column}`);
    header.click();
    fixture.detectChanges();
  }

  it('keeps the loaded order while no header is sorted and cycles a header through ascending, descending and cleared', async () => {
    await startPage();
    expect(titles()).toEqual(['Zoolander', 'Alpha Bravo', 'Midnight Run']);

    clickHeader('title');
    expect(titles()).toEqual(['Alpha Bravo', 'Midnight Run', 'Zoolander']);
    expect(globalThis.localStorage.getItem('sort:library:radarr')).toBe('title:asc');

    clickHeader('title');
    expect(titles()).toEqual(['Zoolander', 'Midnight Run', 'Alpha Bravo']);
    expect(globalThis.localStorage.getItem('sort:library:radarr')).toBe('title:desc');

    clickHeader('title');
    expect(titles()).toEqual(['Zoolander', 'Alpha Bravo', 'Midnight Run']);
    expect(globalThis.localStorage.getItem('sort:library:radarr')).toBeNull();
  });

  it('restores the stored header sort and marks its aria-sort state', async () => {
    await startPage('title:desc');
    expect(titles()).toEqual(['Zoolander', 'Midnight Run', 'Alpha Bravo']);
    expect(element.querySelector('app-radarr-table th.mat-column-title')?.getAttribute('aria-sort')).toBe('descending');
  });

  it('sorts scores numerically and trails the movies shown without a score', async () => {
    await startPage();

    clickHeader('customFormatScore');
    expect(titles()).toEqual(['Midnight Run', 'Zoolander', 'Alpha Bravo']);

    clickHeader('customFormatScore');
    expect(titles()).toEqual(['Zoolander', 'Midnight Run', 'Alpha Bravo']);
  });

  it('shows the sort icon in the grid view only, because the table view sorts on its headers', async () => {
    await startPage();
    expect(element.querySelector('app-sort-control')).toBeNull();

    fixture.componentInstance['viewMode'].set('grid');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-sort-control')).toBeTruthy();
  });
});
