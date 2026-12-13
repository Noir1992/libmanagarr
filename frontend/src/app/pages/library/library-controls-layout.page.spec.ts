import { formatAppDate } from '../../utils/format-app-date';
import { MediaTitlesService } from '../../services/media-titles.service';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { RadarrApiService } from '../../services/radarr-api.service';
import { SonarrApiService } from '../../services/sonarr-api.service';
import { LibraryPage } from './library.page';
import { SymlinkLiveService } from '../../services/symlink-live.service';

describe('LibraryPage control layout', () => {
  let fixture: ComponentFixture<LibraryPage>;

  beforeEach(async () => {
    const radarr = {
      fetchFilterValues: vi.fn<RadarrApiService['fetchFilterValues']>(),
      fetchLibrary: vi.fn<RadarrApiService['fetchLibrary']>(),
    };
    const sonarr = {
      fetchFilterValues: vi.fn<SonarrApiService['fetchFilterValues']>(),
      fetchLibrary: vi.fn<SonarrApiService['fetchLibrary']>(),
    };
    const filterValues = of({ genres: [], tags: [], statuses: [], qualityProfiles: [], audioLanguages: [], subtitleLanguages: [] });
    radarr.fetchFilterValues.mockReturnValue(filterValues);
    sonarr.fetchFilterValues.mockReturnValue(filterValues);
    radarr.fetchLibrary.mockReturnValue(of({ syncedAt: null, instances: [] }));
    sonarr.fetchLibrary.mockReturnValue(of({ syncedAt: null, instances: [] }));

    TestBed.configureTestingModule({
      providers: [
        { provide: SymlinkLiveService, useValue: { subscribeArea: () => () => undefined } },
        { provide: MediaTitlesService, useValue: { revision: signal('en:0') } },
        {
          provide: AppSettingsService,
          useValue: {
            dateFormat: signal('Auto'),
            timeFormat: signal('Auto'),
            localeId: () => 'en-US',
            formatDate: (value: string | number | Date, format = 'mediumDate') => formatAppDate(value, format, 'en-US'),
            sonarrInstances: signal([{ id: 's', name: 'Sonarr', baseUrl: '', apiKey: '' }]),
            radarrInstances: signal([{ id: 'r', name: 'Radarr', baseUrl: '', apiKey: '' }]),
            loadError: signal(null),
            titleSorting: signal({ enabled: false, ignoredLeadingWords: [] }),
            loadInstances: () => Promise.resolve(),
          },
        },
        { provide: RadarrApiService, useValue: radarr },
        { provide: SonarrApiService, useValue: sonarr },
      ],
    });
    TestBed.inject(AppI18nService).setLanguage('en');

    fixture = TestBed.createComponent(LibraryPage);
    fixture.nativeElement.style.cssText = 'position: fixed; top: 0; left: 0; width: 980px;';
    fixture.detectChanges();
  });

  function panel(selector: string): HTMLElement {
    const element: HTMLElement | null = fixture.nativeElement.querySelector(selector);
    if (!(element instanceof HTMLElement)) {
      throw new Error(`Missing element: ${selector}`);
    }
    return element;
  }

  it('shows the filter and sort icon buttons side by side at the same height', () => {
    const filterButton = panel('.list-controls app-page-filter .filter-toggle-button');
    const sortButton = panel('.list-controls app-sort-control .sort-toggle-button');

    expect(Math.round(sortButton.getBoundingClientRect().height)).toBe(Math.round(filterButton.getBoundingClientRect().height));
  });

  it('keeps the sort icon visible while the filter editor popover is open', () => {
    panel('.list-controls app-page-filter .filter-toggle-button').click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.filter-editor')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-sort-control .sort-toggle-button')).toBeTruthy();
  });

  it('places the title search left of the filter icon in the same toolbar row', () => {
    const search = panel('.list-controls .title-search input[type="search"]');
    const filterButton = panel('.list-controls app-page-filter .filter-toggle-button');
    const searchRect = search.getBoundingClientRect();
    const filterRect = filterButton.getBoundingClientRect();

    expect(searchRect.right).toBeLessThanOrEqual(filterRect.left);
    expect(searchRect.top).toBeLessThan(filterRect.bottom);
    expect(filterRect.top).toBeLessThan(searchRect.bottom);
  });

  it('keeps the search field and all icon buttons in one row at phone width', () => {
    fixture.nativeElement.style.width = '360px';
    fixture.detectChanges();

    const centerY = (selector: string): number => {
      const rect = panel(selector).getBoundingClientRect();
      return rect.top + rect.height / 2;
    };
    const searchCenter = centerY('.list-controls .title-search input');

    for (const selector of [
      '.list-controls app-page-filter .filter-toggle-button',
      '.list-controls app-sort-control .sort-toggle-button',
      '.list-controls .view-toggle-button',
    ]) {
      expect(Math.abs(centerY(selector) - searchCenter)).toBeLessThanOrEqual(2);
    }
  });
});
