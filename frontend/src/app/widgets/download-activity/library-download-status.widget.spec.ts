import { formatAppDate } from '../../utils/format-app-date';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MediaDetailData } from '../../interfaces/general/media-detail-data';
import { MediaGridItem } from '../../interfaces/general/media-grid-item';
import { DownloadActivity } from '../../interfaces/library/download-activity';
import { AppSettingsService } from '../../services/app-settings.service';
import { MediaCardWidget } from '../media-card/media-card.widget';
import { MediaDetailsDialogWidget } from '../media-details-dialog/media-details-dialog.widget';
import { SonarrSeriesDialogWidget } from '../sonarr-series-dialog/sonarr-series-dialog.widget';

const loading: DownloadActivity = { state: 'loading', observedAt: '2026-12-11T12:00:00Z', correlated: true };

describe('Download status placement', () => {
  it.each(['movie', 'series'] as const)('shows %s activity only inside its card Library status row', async (kind) => {
    const fixture = TestBed.createComponent(MediaCardWidget);
    fixture.componentRef.setInput('item', {
      kind,
      id: 1,
      title: 'Title',
      url: '',
      posterUrl: null,
      downloadActivity: loading,
      detailRows: [
        { key: 'libraryStatus', label: 'Library status', value: 'Missing' },
        { label: 'Instance', value: 'ARR' },
      ],
    } satisfies MediaGridItem);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('app-download-activity')).toHaveLength(1);
    expect(element.querySelector('.media-card-details > app-download-activity')).toBeNull();
    expect(element.querySelector('.media-card-detail-row')?.textContent).toContain('Downloading');
    expect(element.querySelector('.media-card-detail-row')?.textContent).not.toContain('Missing');
    const status = element.querySelector('.download-activity-label') as HTMLElement;
    const value = status.closest('.media-card-detail-row-value') as HTMLElement;
    expect(getComputedStyle(status).fontSize).toBe(getComputedStyle(value).fontSize);
  });

  it.each([undefined, 1])(
    'keeps movie/episode detail activity in Library status and updates an open dialog (%s)',
    async (episodeNumber) => {
      const current = signal<MediaDetailData>({
        title: 'Title',
        url: '',
        instanceName: 'ARR',
        hasFile: false,
        episodeNumber,
        downloadActivity: loading,
      });
      TestBed.configureTestingModule({
        providers: [
          { provide: MAT_DIALOG_DATA, useValue: { ...current(), liveData: current } },
          { provide: MatDialogRef, useValue: { close: () => undefined } },
          {
            provide: AppSettingsService,
            useValue: {
              sizeUnitSystem: signal('Decimal'),
              formatDate: (value: string | number | Date, format = 'mediumDate') => formatAppDate(value, format, 'en-US'),
              localeId: signal('en-US'),
            },
          },
        ],
      });
      const fixture = TestBed.createComponent(MediaDetailsDialogWidget);
      await fixture.whenStable();
      const element = fixture.nativeElement as HTMLElement;
      const status = () =>
        [...element.querySelectorAll('.detail-row')].find((row) => row.querySelector('dt')?.textContent?.trim() === 'Library status');
      expect(status()?.querySelector('.download-activity-label')?.textContent?.trim()).toBe('Downloading');
      expect(status()?.querySelector('dd')?.hasAttribute('title')).toBe(false);
      expect([...element.querySelectorAll('dt')].some((label) => label.textContent?.trim() === 'Download')).toBe(false);
      current.update((value) => ({ ...value, downloadActivity: null, hasFile: true }));
      await fixture.whenStable();
      expect(status()?.querySelector('app-download-activity')).toBeNull();
      expect(status()?.querySelector('dd')?.textContent?.trim()).toBe('Available');
    },
  );

  it.each(['partial', 'present'] as const)('shows %s availability without finished download icons', async (libraryStatus) => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            kind: 'series',
            id: 1,
            title: 'Series',
            url: '',
            posterUrl: null,
            detailRows: [],
            downloadActivity: null,
            seriesData: {
              libraryStatus,
              seasons: [{ number: 1, episodes: [{ number: 1, title: 'Imported', hasFile: true, downloadActivity: null }] }],
            },
          } satisfies MediaGridItem,
        },
        { provide: MatDialogRef, useValue: { close: () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(SonarrSeriesDialogWidget);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('app-download-activity')).toBeNull();
    expect(element.querySelector('.episode-number app-info-icon')).toBeNull();
    const status = [...element.querySelectorAll('.series-dialog-info-row')].find(
      (row) => row.querySelector('dt')?.textContent?.trim() === 'Library status',
    );
    expect(status?.querySelector('dd')?.textContent?.trim()).toBe(libraryStatus === 'partial' ? 'Partially available' : 'Available');
    expect(status?.querySelector('dd')?.hasAttribute('title')).toBe(false);
  });

  it('marks only the affected episode number and updates the open series dialog', async () => {
    const current = signal<MediaGridItem>({
      kind: 'series',
      id: 1,
      title: 'Series',
      url: '',
      posterUrl: null,
      detailRows: [],
      downloadActivity: loading,
      seriesData: {
        libraryStatus: 'missing',
        seasons: [
          {
            number: 1,
            episodes: [
              { number: 123, title: 'Active', downloadActivity: loading },
              { number: 2, title: 'Other' },
            ],
          },
        ],
      },
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { ...current(), liveData: current } },
        { provide: MatDialogRef, useValue: { close: () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(SonarrSeriesDialogWidget);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<HTMLButtonElement>('.series-dialog-season-header button')!.click();
    fixture.detectChanges();
    const rows = element.querySelectorAll('tbody tr');
    expect(rows[0].querySelector('td:first-child app-download-activity button')?.getAttribute('aria-label')).toBe('Downloading');
    const numberCell = rows[0].querySelector('td:first-child') as HTMLElement;
    const numberAndIcon = numberCell.querySelector('.episode-number') as HTMLElement;
    expect(getComputedStyle(numberCell).textOverflow).toBe('clip');
    expect(numberCell.clientWidth).toBeGreaterThan(0);
    expect(numberAndIcon.getBoundingClientRect().right).toBeLessThanOrEqual(numberCell.getBoundingClientRect().right);
    expect(rows[1].querySelector('app-download-activity')).toBeNull();
    expect([...element.querySelectorAll('dt')].some((label) => label.textContent?.trim() === 'Download')).toBe(false);
    current.update((value) => ({
      ...value,
      downloadActivity: null,
      seriesData: {
        ...value.seriesData!,
        seasons: [
          {
            number: 1,
            episodes: [
              { number: 1, title: 'Active' },
              { number: 2, title: 'Other' },
            ],
          },
        ],
      },
    }));
    await fixture.whenStable();
    expect(element.querySelector('app-download-activity')).toBeNull();
    const status = [...element.querySelectorAll('.series-dialog-info-row')].find(
      (row) => row.querySelector('dt')?.textContent?.trim() === 'Library status',
    );
    expect(status?.querySelector('dd')?.textContent?.trim()).toBe('Missing');
  });
});
