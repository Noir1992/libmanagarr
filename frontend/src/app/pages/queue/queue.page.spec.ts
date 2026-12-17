import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { Subject, throwError } from 'rxjs';
import type { MockInstance } from 'vitest';
import { formatAppDate } from '../../utils/format-app-date';
import { restoreMatSort } from '../../utils/table-sort-utils';
import { QueueEntry, QueueInstanceStatus, QueueResponse, QueueState } from '../../interfaces/queue/queue-entry';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { QueueApiService } from '../../services/queue-api.service';
import { QueueRefreshService } from '../../services/queue-refresh.service';
import { InfoIconWidget } from '../../widgets/info-icon/info-icon.widget';
import { QueueActionDialog, QueueDialogData } from './queue-action-dialog';
import { QueuePage } from './queue.page';
import { queueComparator } from './queue-sort';

const translations: Record<string, string> = {
  'queue.actions': 'Actions',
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

const MEDIA: number = 1;
const YEAR_OR_EPISODE: number = 2;
const LANGUAGES: number = 3;
const QUALITY: number = 4;
const SCORE: number = 5;
const SIZE: number = 6;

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
  const openDialog = vi.fn<(component: typeof QueueActionDialog, config: { data: QueueDialogData }) => void>();

  function sortBy(section: 'Radarr' | 'Sonarr', column: string): void {
    const header = fixture.nativeElement.querySelector(`[data-application="${section}"] th.mat-column-${column}`);
    header.click();
    fixture.detectChanges();
  }

  function titles(section: 'Radarr' | 'Sonarr'): string[] {
    return rows(section).map((row) => row.querySelector('.queue-media-title')!.textContent!.trim());
  }

  afterEach(() => {
    localStorage.removeItem('sort:queue:radarr');
    localStorage.removeItem('sort:queue:sonarr');
  });

  function rows(section: 'Radarr' | 'Sonarr'): Element[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(`.queue-section[data-application="${section}"] tbody tr.mat-mdc-row`),
    );
  }

  function cellText(section: 'Radarr' | 'Sonarr', row: number, column: number): string {
    const cells: NodeListOf<HTMLTableCellElement> = rows(section)[row].querySelectorAll('td:not(.mat-column-select)');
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
    openDialog.mockClear();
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
        { provide: MatDialog, useValue: { open: openDialog } },
        { provide: AppSettingsService, useValue: appSettingsService },
        { provide: AppI18nService, useValue: appI18nService },
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(QueuePage);
  });

  it('groups selected queue IDs by instance, locks running rows and keeps failed rows selected', async () => {
    const first = sonarr([entry(), entry({ queueId: 2 })]);
    const second = instance({ instanceId: 'sonarr-2', application: 'Sonarr', entries: [entry()] });
    await render([first, second]);
    const table: HTMLElement = fixture.nativeElement.querySelector('[data-application="Sonarr"]');
    const all = table.querySelector<HTMLInputElement>('th input')!;
    all.click();
    fixture.detectChanges();
    const cancel: HTMLButtonElement = fixture.nativeElement.querySelector('.bulk button:last-child');
    cancel.click();
    const data = openDialog.mock.calls[0][1].data;
    expect(data.action).toBe('cancel');
    expect(data.selections).toEqual([
      { instance: first, queueIds: [1, 2] },
      { instance: second, queueIds: [1] },
    ]);
    data.report({ instance: first, queueIds: [1], issue: 'running' });
    data.report({ instance: first, queueIds: [2], issue: null });
    data.report({ instance: second, queueIds: [1], issue: 'changed' });
    fixture.detectChanges();
    expect(all.indeterminate).toBe(true);
    expect(table.querySelectorAll('tbody input:checked')).toHaveLength(2);
    expect(table.querySelectorAll('td.mat-column-actions button:disabled')).toHaveLength(2);
    expect(table.querySelector('[role=status].running')?.textContent).toContain('queue.running');
    cancel.click();
    expect(openDialog.mock.calls[1][1].data.selections).toEqual([{ instance: second, queueIds: [1] }]);
    data.report({ instance: first, queueIds: [1], issue: null });
    fixture.detectChanges();
    expect(table.querySelectorAll('td.mat-column-actions button:disabled')).toHaveLength(0);
    expect(table.querySelectorAll('tbody input:checked')).toHaveLength(1);
  });

  it('opens a row import independently of the current selection', async () => {
    const movies = instance({ entries: [entry()] });
    await render([movies, sonarr([entry()])]);
    rows('Sonarr')[0].querySelector('input')!.click();
    fixture.detectChanges();
    rows('Radarr')[0].querySelector<HTMLButtonElement>('.mat-column-actions button')!.click();
    const data = openDialog.mock.calls[0][1].data;
    expect(data.action).toBe('import');
    expect(data.selections).toEqual([{ instance: movies, queueIds: [1] }]);
    expect(rows('Sonarr')[0].querySelector('input')!.checked).toBe(true);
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

  it('shows selection, media details and actions in the requested order above the series table', async () => {
    await render([instance({ entries: [entry()] }), sonarr([entry({ seasonNumber: 2, episodeNumber: 7 })])]);

    const headings: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll('.queue-section-title');
    expect([...headings].map((heading: Element): string => heading.textContent?.trim())).toEqual(['Movies', 'Series']);

    const headers = (section: 'Radarr' | 'Sonarr'): string[] =>
      [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLTableCellElement>(
          `.queue-section[data-application="${section}"] th.mat-mdc-header-cell`,
        ),
      ].map((header: HTMLTableCellElement): string => (header.textContent ?? '').trim());

    expect(headers('Radarr')).toEqual(['', 'Status', 'Movie', 'Year', 'Languages', 'Quality', 'Custom Format Score', 'Size', 'Actions']);
    expect(headers('Sonarr')).toEqual([
      '',
      'Status',
      'Series',
      'Episode',
      'Languages',
      'Quality',
      'Custom Format Score',
      'Size',
      'Actions',
    ]);
  });

  it('combines season and episode in one cell, specials of season zero included', async () => {
    await render([
      sonarr([
        entry({ queueId: 1, seasonNumber: 2, episodeNumber: 7 }),
        entry({ queueId: 2, seasonNumber: 0, episodeNumber: 3 }),
        entry({ queueId: 3, seasonNumber: null, episodeNumber: null }),
      ]),
    ]);

    expect(cellText('Sonarr', 0, YEAR_OR_EPISODE)).toBe('0x03');
    expect(cellText('Sonarr', 1, YEAR_OR_EPISODE)).toBe('2x07');
    expect(cellText('Sonarr', 2, YEAR_OR_EPISODE)).toBe('N/A');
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
    expect(statusLabel('Sonarr', 0)).toBe('Import problem');
    expect(statusLabel('Sonarr', 2)).toBe('Paused');
    expect(rows('Sonarr').map((row) => row.querySelector('td.mat-column-status .queue-status')?.getAttribute('data-tone'))).toEqual([
      'problem',
      'active',
      'waiting',
    ]);
  });

  it('sorts across instances, independently cycles each header and clears the override on the third click', async () => {
    const a = entry({ mediaTitle: 'A', customFormatScore: 0 });
    const b = entry({ mediaTitle: 'B', customFormatScore: -10, state: 'failed' });
    const c = entry({ mediaTitle: 'C', queueId: 2, customFormatScore: 9 });
    await render([instance({ entries: [c, a] }), instance({ instanceId: 'other', entries: [b] }), sonarr([a, c])]);
    expect(titles('Radarr')).toEqual(['B', 'A', 'C']);
    sortBy('Radarr', 'movie');
    expect(titles('Radarr')).toEqual(['A', 'B', 'C']);
    sortBy('Radarr', 'movie');
    expect(titles('Radarr')).toEqual(['C', 'B', 'A']);
    sortBy('Sonarr', 'score');
    sortBy('Sonarr', 'score');
    expect(titles('Sonarr')).toEqual(['C', 'A']);
    expect(localStorage.getItem('sort:queue:radarr')).toBe('movie:desc');
    sortBy('Radarr', 'movie');
    expect(titles('Radarr')).toEqual(['B', 'A', 'C']);
    expect(localStorage.getItem('sort:queue:radarr')).toBeNull();
    expect(localStorage.getItem('sort:queue:sonarr')).toBe('score:desc');
    expect(titles('Sonarr')).toEqual(['C', 'A']);
    expect(api.fetchQueue).toHaveBeenCalledTimes(1);
  });

  it('restores a saved order and applies it to new rows after a live update', async () => {
    fixture.destroy();
    localStorage.setItem('sort:queue:radarr', 'size:desc');
    fixture = TestBed.createComponent(QueuePage);
    const small = entry({ queueId: 1, mediaTitle: 'A', size: 900 * 1024 });
    const large = entry({ queueId: 2, mediaTitle: 'B', size: 2 * 1024 * 1024 });
    await render([instance({ entries: [small, large] })]);
    expect(titles('Radarr')).toEqual(['B', 'A']);
    expect(fixture.nativeElement.querySelector('th.mat-column-size').getAttribute('aria-sort')).toBe('descending');
    const next = new Subject<QueueResponse>();
    api.fetchQueue.mockReturnValue(next);
    TestBed.inject(QueueRefreshService).receive(['queue']);
    next.next({
      fetchedAt: '2026-12-14T10:01:00Z',
      instances: [instance({ entries: [small, large, entry({ queueId: 3, mediaTitle: 'C' })] })],
    });
    fixture.detectChanges();
    expect(titles('Radarr')).toEqual(['C', 'B', 'A']);
  });

  it('renders each language as a separate badge and leaves the placeholder unstyled', async () => {
    await render([instance({ entries: [entry({ languages: ['German', 'English'] }), entry({ queueId: 2, languages: [] })] })]);
    const [first, second] = rows('Radarr');
    expect([...first.querySelectorAll('.queue-language')].map((badge) => badge.textContent?.trim())).toEqual(['German', 'English']);
    expect(second.querySelector('.queue-language')).toBeNull();
    expect(cellText('Radarr', 1, LANGUAGES)).toBe('N/A');
  });

  it('shows the library placeholder for values the instance did not report', async () => {
    await render([
      instance({
        entries: [entry({ mediaTitle: null, year: null, languages: [], quality: null, customFormatScore: null, size: null, details: {} })],
      }),
    ]);

    expect(cellText('Radarr', 0, MEDIA)).toBe('Sample.Release.2026');
    for (const column of [YEAR_OR_EPISODE, LANGUAGES, QUALITY, SCORE, SIZE]) {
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

  it('does not claim the queue is empty while another instance is still loading', async () => {
    await render([instance(), instance({ instanceId: 'other', loaded: false, fetchedAt: null })]);
    expect(fixture.nativeElement.querySelector('app-loading-section')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.queue-empty')).toBeNull();
  });

  it('does not claim the queue is empty when the only instance failed', async () => {
    await render([instance({ loaded: false, fetchedAt: null, error: 'Timeout' })]);
    expect(fixture.nativeElement.querySelector('app-loading-error-section')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.queue-empty')).toBeNull();
  });

  it('defers the first read until an initially hidden page becomes visible', () => {
    visibility = 'hidden';
    fixture.detectChanges();
    const updates = TestBed.inject(QueueRefreshService);
    updates.receive(['queue']);
    updates.receive(['queue']);
    expect(api.fetchQueue).not.toHaveBeenCalled();
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(api.fetchQueue).toHaveBeenCalledTimes(1);
  });

  it('keeps the focused score button when another instance with the same id changes position', async () => {
    const first = instance({ entries: [entry({ customFormatNames: ['HD'] })] });
    const other = instance({ instanceId: 'other', entries: [entry()] });
    await render([first, other]);
    const button = rows('Radarr')[0].querySelector<HTMLButtonElement>('.queue-score button')!;
    button.focus();
    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const next = new Subject<QueueResponse>();
    api.fetchQueue.mockReturnValue(next);
    TestBed.inject(QueueRefreshService).receive(['queue']);
    next.next({ fetchedAt: '2026-12-14T10:01:00Z', instances: [other, { ...first }] });
    fixture.detectChanges();
    expect(rows('Radarr')[1].querySelector('.queue-score button')).toBe(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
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

describe('Queue sorting', () => {
  function sorted(entries: QueueEntry[], active: string, direction: 'asc' | 'desc' | '' = 'asc'): QueueEntry[] {
    return entries.sort(queueComparator({ active, direction }, 'en'));
  }

  it('orders all states by priority and supports reversing the status column', () => {
    const states: QueueState[] = [
      'importProblem',
      'failed',
      'warning',
      'importing',
      'downloading',
      'importPending',
      'queued',
      'delayed',
      'paused',
      'unknown',
    ];
    const entries = states.map((state) => entry({ state })).reverse();
    expect(sorted(entries, '', '').map((item) => item.state)).toEqual(states);
    expect(sorted(entries, 'status', 'desc').map((item) => item.state)).toEqual([...states].reverse());
  });

  it('puts the earliest delay first and unknown deadlines last', () => {
    const delayed = (mediaTitle: string, delayedUntil: string | null) => entry({ mediaTitle, state: 'delayed', details: { delayedUntil } });
    const entries = [delayed('A', null), delayed('B', '2026-12-14T09:00:00Z'), delayed('C', '2026-12-14T10:00:00+02:00')];
    expect(sorted(entries, '', '').map((item) => item.mediaTitle)).toEqual(['C', 'B', 'A']);
  });

  it('uses the release title as fallback and year as a tiebreaker', () => {
    const entries = [
      entry({ mediaTitle: 'Film 10' }),
      entry({ mediaTitle: 'Film 2', year: 2005 }),
      entry({ mediaTitle: null, releaseTitle: 'Film 2', year: 1999 }),
    ];
    expect(sorted(entries, '', '').map((item) => item.year)).toEqual([1999, 2005, 2026]);
    expect(sorted(entries, 'year', 'desc').map((item) => item.year)).toEqual([2026, 2005, 1999]);
  });

  it('compares season and episode numerically', () => {
    const entries = [
      [10, 2],
      [2, 10],
      [2, 9],
      [0, 3],
    ].map(([seasonNumber, episodeNumber]) => entry({ seasonNumber, episodeNumber }));
    expect(sorted(entries, 'episode').map((item) => item.episodeNumber)).toEqual([3, 9, 10, 2]);
  });

  it('compares score numbers and leaves missing scores last in both directions', () => {
    const entries = [null, 0, 2, -10, 12].map((customFormatScore) => entry({ customFormatScore }));
    expect(sorted(entries, 'score').map((item) => item.customFormatScore)).toEqual([-10, 0, 2, 12, null]);
    expect(sorted(entries, 'score', 'desc').map((item) => item.customFormatScore)).toEqual([12, 2, 0, -10, null]);
  });

  it('orders languages alphabetically and quality by resolution then source', () => {
    const entries = [['German'], [], ['English', 'French']].map((languages) => entry({ languages }));
    expect(sorted(entries, 'languages').map((item) => item.languages)).toEqual([['English', 'French'], ['German'], []]);
    const names = ['SDTV', 'Bluray-720p', 'HDTV-1080p', 'WEBDL-1080p', 'Bluray-1080p', 'Remux-1080p', 'WEBRip-2160p', null];
    const releases = names.map((quality) => entry({ quality })).reverse();
    expect(sorted(releases, 'quality').map((item) => item.quality)).toEqual(names);
  });

  it('ignores stored columns that do not belong to the table', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue('series:desc');
    expect(restoreMatSort('sort:queue:radarr', ['movie', 'year'])).toEqual({ active: '', direction: '' });
  });
});
