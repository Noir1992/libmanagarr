import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { Subject, throwError } from 'rxjs';
import type { MockInstance } from 'vitest';
import { formatAppDate } from '../../utils/format-app-date';
import { QueueEntry, QueueInstanceStatus, QueueResponse } from '../../interfaces/queue/queue-entry';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { QueueApiService } from '../../services/queue-api.service';
import { InfoIconWidget } from '../../widgets/info-icon/info-icon.widget';
import { QueuePage } from './queue.page';

const translations: Record<string, string> = {
  'queue.title': 'Queue',
  'queue.description': 'Every queue entry.',
  'queue.movies': 'Movies',
  'queue.series': 'Series',
  'queue.column.movie': 'Movie',
  'queue.column.series': 'Series',
  'queue.column.year': 'Year',
  'queue.column.episode': 'Episode',
  'queue.column.languages': 'Languages',
  'queue.column.quality': 'Quality',
  'queue.column.customFormatScore': 'Custom Format Score',
  'queue.column.size': 'Size',
  'queue.column.status': 'Status',
  'queue.empty': 'The queue is empty.',
  'queue.instanceError': 'The queue could not be read from: {names}.',
  'queue.stale': 'Outdated data. Last successful read: {time}.',
  'queue.status.failed': 'Failed',
  'queue.status.warning': 'Warning',
  'queue.status.raw': 'Reported status: {status}',
  'common.na': 'N/A',
  'common.error.loadData': 'An error occurred while loading the data',
  'common.loading': 'Loading data...',
  'downloadStatus.importProblem': 'Import problem',
  'downloadStatus.importing': 'Importing',
  'downloadStatus.importPending': 'Waiting to import',
  'downloadStatus.loading': 'Downloading',
  'downloadStatus.paused': 'Paused',
  'downloadStatus.delayed': 'Delayed',
  'downloadStatus.queued': 'Queued',
  'downloadStatus.stale': 'Status unknown',
  'downloadStatus.reason': 'Reason: {reason}',
  'downloadStatus.delayedUntil': 'Delayed until {time}',
  'downloadStatus.delayEndUnknown': 'Delay end time unavailable.',
};

const MEDIA: number = 0;
const FIRST: number = 1;
const LANGUAGES: number = 2;
const QUALITY: number = 3;
const SCORE: number = 4;
const SIZE: number = 5;

function entry(overrides: Partial<QueueEntry> = {}): QueueEntry {
  return {
    queueId: 1,
    releaseTitle: 'Sample.Release.2026',
    mediaTitle: 'Sample Movie',
    year: 2026,
    seasonNumber: null,
    episodeNumber: null,
    languages: ['German'],
    quality: 'WEBDL-1080p',
    customFormatScore: 12,
    customFormatNames: [],
    size: 1073741824,
    state: 'downloading',
    details: { status: 'downloading', messages: null, delayedUntil: null },
    ...overrides,
  };
}

function instance(overrides: Partial<QueueInstanceStatus> = {}): QueueInstanceStatus {
  return {
    instanceId: 'radarr-1',
    name: 'Radarr Main',
    application: 'Radarr',
    loaded: true,
    stale: false,
    error: null,
    fetchedAt: '2026-12-14T10:00:00.000Z',
    entries: [],
    ...overrides,
  };
}

function sonarr(entries: readonly QueueEntry[]): QueueInstanceStatus {
  return instance({ instanceId: 'sonarr-1', name: 'Sonarr Main', application: 'Sonarr', entries });
}

describe('QueuePage', () => {
  let fixture: ComponentFixture<QueuePage>;
  let api: { fetchQueue: MockInstance };
  let current: Subject<QueueResponse>;
  let visibility: string;

  function rows(section: 'Radarr' | 'Sonarr'): Element[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(`.queue-section[data-application="${section}"] tbody tr.mat-mdc-row`),
    );
  }

  function cellText(section: 'Radarr' | 'Sonarr', row: number, column: number): string {
    const cells: NodeListOf<HTMLTableCellElement> = rows(section)[row].querySelectorAll('td');
    return (cells[column].textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  // The status cell also holds its info icon, so the label is read on its own.
  function statusLabel(section: 'Radarr' | 'Sonarr', row: number): string {
    return (rows(section)[row].querySelector('.queue-status-label')?.textContent ?? '').trim();
  }

  async function render(instances: readonly QueueInstanceStatus[]): Promise<void> {
    // The first pass runs ngOnInit, which is when the read is subscribed; only then can it answer.
    fixture.detectChanges();
    current.next({ fetchedAt: '2026-12-14T10:00:00.000Z', instances });
    current.complete();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: (): string => visibility });
    current = new Subject<QueueResponse>();
    api = { fetchQueue: vi.fn<QueueApiService['fetchQueue']>().mockReturnValue(current) };

    const appSettingsService: Pick<AppSettingsService, 'formatDate' | 'localeId' | 'sizeUnitSystem'> = {
      sizeUnitSystem: signal('Binary'),
      localeId: vi.fn().mockReturnValue('en-US'),
      formatDate: (value: string | number | Date, format = 'mediumDate') => formatAppDate(value, format, 'en-US'),
    };
    const appI18nService: Pick<AppI18nService, 't'> = {
      t: (key: string, replace?: Record<string, string>): string => {
        const text: string = translations[key] ?? key;
        if (replace === undefined) {
          return text;
        }

        return Object.entries(replace).reduce(
          (value: string, [name, replacement]: [string, string]): string => value.replaceAll(`{${name}}`, replacement),
          text,
        );
      },
    };

    await TestBed.configureTestingModule({
      imports: [QueuePage],
      providers: [
        { provide: QueueApiService, useValue: api },
        { provide: AppSettingsService, useValue: appSettingsService },
        { provide: AppI18nService, useValue: appI18nService },
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(QueuePage);
  });

  it('answers the first read with the loading section', async () => {
    fixture.detectChanges();
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).querySelectorAll('app-loading-section')).toHaveLength(2);
  });

  it('points to the arr instance settings when nothing is configured', async () => {
    await render([]);

    expect((fixture.nativeElement as HTMLElement).querySelectorAll('app-no-arr-instances-configured-section')).toHaveLength(2);
  });

  it('shows the seven movie columns in the requested order above the series table', async () => {
    await render([instance({ entries: [entry()] }), sonarr([entry({ seasonNumber: 2, episodeNumber: 7 })])]);

    const headings: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll('.queue-section-title');
    expect([...headings].map((heading: Element): string => heading.textContent?.trim())).toEqual(['Movies', 'Series']);

    const headers = (section: 'Radarr' | 'Sonarr'): string[] =>
      [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLTableCellElement>(
          `.queue-section[data-application="${section}"] th.mat-mdc-header-cell`,
        ),
      ].map((header: HTMLTableCellElement): string => (header.textContent ?? '').trim());

    expect(headers('Radarr')).toEqual(['Movie', 'Year', 'Languages', 'Quality', 'Custom Format Score', 'Size', 'Status']);
    expect(headers('Sonarr')).toEqual(['Series', 'Episode', 'Languages', 'Quality', 'Custom Format Score', 'Size', 'Status']);
  });

  it('combines season and episode in one cell, specials of season zero included', async () => {
    await render([
      sonarr([
        entry({ queueId: 1, seasonNumber: 2, episodeNumber: 7 }),
        entry({ queueId: 2, seasonNumber: 0, episodeNumber: 3 }),
        entry({ queueId: 3, seasonNumber: null, episodeNumber: null }),
      ]),
    ]);

    expect(cellText('Sonarr', 0, FIRST)).toBe('2x07');
    expect(cellText('Sonarr', 1, FIRST)).toBe('0x03');
    expect(cellText('Sonarr', 2, FIRST)).toBe('N/A');
  });

  it('keeps every record of one download on its own row with its own status', async () => {
    await render([
      sonarr([
        entry({ queueId: 1, seasonNumber: 2, episodeNumber: 7, state: 'downloading' }),
        entry({ queueId: 2, seasonNumber: 2, episodeNumber: 8, state: 'importProblem' }),
        entry({ queueId: 3, seasonNumber: 2, episodeNumber: 9, state: 'paused' }),
      ]),
    ]);

    expect(rows('Sonarr')).toHaveLength(3);
    expect(statusLabel('Sonarr', 1)).toBe('Import problem');
    expect(statusLabel('Sonarr', 2)).toBe('Paused');
  });

  it('shows the library placeholder for values the instance did not report', async () => {
    await render([
      instance({
        entries: [entry({ mediaTitle: null, year: null, languages: [], quality: null, customFormatScore: null, size: null, details: {} })],
      }),
    ]);

    expect(cellText('Radarr', 0, MEDIA)).toBe('Sample.Release.2026');
    for (const column of [FIRST, LANGUAGES, QUALITY, SCORE, SIZE]) {
      expect(cellText('Radarr', 0, column)).toContain('N/A');
    }
  });

  it('falls back to the release title only when the media title is missing', async () => {
    await render([instance({ entries: [entry({ releaseTitle: null })] })]);

    expect(cellText('Radarr', 0, MEDIA)).toBe('Sample Movie');
  });

  it('names every instance of the same kind below the title', async () => {
    await render([
      instance({ instanceId: 'radarr-1', name: 'Movies One', entries: [entry({ queueId: 1 })] }),
      instance({ instanceId: 'radarr-2', name: 'Movies Two', entries: [entry({ queueId: 2 })] }),
    ]);

    const names: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll(
      '.queue-section[data-application="Radarr"] .queue-media-instance',
    );
    expect([...names].map((name: Element): string => name.textContent?.trim())).toEqual(['Movies One', 'Movies Two']);
  });

  it('leaves the instance name away for a single instance', async () => {
    await render([instance({ entries: [entry()] })]);

    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.queue-media-instance')).toHaveLength(0);
  });

  it('keeps a scored zero and a negative score apart from an unreported score', async () => {
    await render([
      instance({
        entries: [
          entry({ queueId: 1, customFormatScore: 0 }),
          entry({ queueId: 2, customFormatScore: -12 }),
          entry({ queueId: 3, customFormatScore: null }),
        ],
      }),
    ]);

    expect(cellText('Radarr', 0, SCORE)).toBe('0');
    expect(cellText('Radarr', 1, SCORE)).toBe('-12');
    expect(cellText('Radarr', 2, SCORE)).toBe('N/A');
  });

  it('opens one bubble per reported custom format', async () => {
    await render([instance({ entries: [entry({ customFormatNames: ['Remux 1080p', 'English Dub'] })] })]);

    const bubbles: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll('.queue-bubble');
    expect([...bubbles].map((bubble: Element): string => bubble.textContent?.trim())).toEqual(['Remux 1080p', 'English Dub']);
    const score: InfoIconWidget = fixture.debugElement.query(By.css('.queue-score app-info-icon')).componentInstance as InfoIconWidget;
    expect(score.contentTemplate()).not.toBeNull();
  });

  it('leaves the score icon away without reported formats', async () => {
    await render([instance({ entries: [entry({ customFormatNames: [] })] })]);

    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.queue-score app-info-icon')).toHaveLength(0);
  });

  it('keeps the format bubbles apart from the status reasons of the same row', async () => {
    await render([
      instance({
        entries: [
          entry({
            customFormatNames: ['Remux 1080p'],
            state: 'importProblem',
            details: {
              status: 'completed',
              messages: ['Not a Custom Format upgrade.', 'Not a Custom Format upgrade.'],
              delayedUntil: null,
            },
          }),
        ],
      }),
    ]);

    const score: InfoIconWidget = fixture.debugElement.query(By.css('.queue-score app-info-icon')).componentInstance as InfoIconWidget;
    const status: InfoIconWidget = fixture.debugElement.query(By.css('.queue-status app-info-icon')).componentInstance as InfoIconWidget;
    expect(score.messageText()).toBe('Remux 1080p');
    expect(status.messageText()).toBe('Reason: Not a Custom Format upgrade.');
  });

  it('names the delay end in the status note', async () => {
    await render([
      instance({
        entries: [entry({ state: 'delayed', details: { status: 'delay', messages: null, delayedUntil: '2026-12-14T20:30:00.000Z' } })],
      }),
    ]);

    const status: InfoIconWidget = fixture.debugElement.query(By.css('.queue-status app-info-icon')).componentInstance as InfoIconWidget;
    expect(statusLabel('Radarr', 0)).toBe('Delayed');
    expect(status.messageText()).toMatch(/^Delayed until /);
  });

  it('reports the raw value of a status the rules do not know', async () => {
    await render([
      instance({ entries: [entry({ state: 'unknown', details: { status: 'movingFiles', messages: null, delayedUntil: null } })] }),
    ]);

    const status: InfoIconWidget = fixture.debugElement.query(By.css('.queue-status app-info-icon')).componentInstance as InfoIconWidget;
    expect(statusLabel('Radarr', 0)).toBe('Status unknown');
    expect(status.messageText()).toBe('Reported status: movingFiles');
  });

  it('reads sizes with the configured binary units', async () => {
    await render([instance({ entries: [entry({ size: 1073741824 })] })]);

    expect(cellText('Radarr', 0, SIZE)).toBe('1.0 GiB');
  });

  it('keeps the rows of the instances that answered and names the one that failed', async () => {
    await render([
      instance({ instanceId: 'radarr-1', name: 'Movies One', entries: [entry({ queueId: 1 })] }),
      instance({ instanceId: 'radarr-2', name: 'Movies Two', loaded: false, error: 'The queue could not be read.', entries: [] }),
    ]);

    expect(rows('Radarr')).toHaveLength(1);
    const errors: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll('app-loading-error-section');
    expect(errors).toHaveLength(1);
    expect(errors[0].textContent).toContain('Movies Two');
  });

  it('marks the retained rows of a failed read as outdated with their timestamp', async () => {
    await render([instance({ stale: true, fetchedAt: '2026-12-14T09:30:00.000Z', entries: [entry()] })]);

    expect((fixture.nativeElement as HTMLElement).querySelector('.queue-stale')?.textContent).toContain(
      'Outdated data. Last successful read:',
    );
  });

  it('separates an empty queue from a missing instance', async () => {
    await render([instance({ entries: [] })]);

    expect((fixture.nativeElement as HTMLElement).querySelector('.queue-empty')?.textContent).toContain('The queue is empty.');
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('app-no-arr-instances-configured-section')).toHaveLength(1);
  });

  it('reports a failed queue read for the whole page', async () => {
    api.fetchQueue.mockReturnValue(throwError(() => new Error('no route')));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('app-loading-error-section')?.textContent).toContain(
      'An error occurred while loading the data',
    );
  });

  it('polls every 30 seconds and never lets two reads overlap', () => {
    vi.useFakeTimers();
    try {
      fixture.detectChanges();
      expect(api.fetchQueue).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(30_000);
      expect(api.fetchQueue).toHaveBeenCalledTimes(1);

      current.next({ fetchedAt: '2026-12-14T10:00:00.000Z', instances: [instance({ entries: [entry()] })] });
      current.complete();
      vi.advanceTimersByTime(30_000);
      expect(api.fetchQueue).toHaveBeenCalledTimes(2);

      fixture.destroy();
      vi.advanceTimersByTime(60_000);
      expect(api.fetchQueue).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reloads at once when the browser tab comes back', () => {
    fixture.detectChanges();
    current.next({ fetchedAt: '2026-12-14T10:00:00.000Z', instances: [instance({ entries: [entry()] })] });
    current.complete();
    fixture.detectChanges();
    expect(api.fetchQueue).toHaveBeenCalledTimes(1);

    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(api.fetchQueue).toHaveBeenCalledTimes(2);

    fixture.destroy();
  });
});
