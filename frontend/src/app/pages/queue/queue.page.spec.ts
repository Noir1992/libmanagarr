import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import type { MockInstance } from 'vitest';
import { formatAppDate } from '../../utils/format-app-date';
import { restoreMatSort } from '../../utils/table-sort-utils';
import { QueueEntry, QueueInstanceStatus, QueueResponse, QueueState } from '../../interfaces/queue/queue-entry';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { QueueApiService } from '../../services/queue-api.service';
import { QueueRefreshService } from '../../services/queue-refresh.service';
import { InfoIconWidget } from '../../widgets/info-icon/info-icon.widget';
import { QueueActionDialogComponent, QueueDialogData } from './queue-action-dialog/queue-action-dialog.component';
import { entry, instance, sonarr } from './testing/queue.fixtures';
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
  'queue.column.progress': 'Progress',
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
const QUALITY: number = 3;
const LANGUAGES: number = 4;
const SCORE: number = 5;
const PROGRESS: number = 6;

describe('QueuePage', () => {
  let fixture: ComponentFixture<QueuePage>;
  let api: { fetchQueue: MockInstance; grab: MockInstance };
  const open = vi.fn();
  let current: Subject<QueueResponse>;
  let visibility: string;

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
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: (): string => visibility });
    current = new Subject<QueueResponse>();
    open.mockReset();
    api = { fetchQueue: vi.fn<QueueApiService['fetchQueue']>().mockReturnValue(current), grab: vi.fn<QueueApiService['grab']>() };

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
        { provide: MatDialog, useValue: { open } },
        { provide: AppSettingsService, useValue: appSettingsService },
        { provide: AppI18nService, useValue: appI18nService },
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(QueuePage);
  });

  function table(application: 'Radarr' | 'Sonarr'): HTMLElement {
    return fixture.nativeElement.querySelector(`[data-application="${application}"]`);
  }

  function publish(instances: QueueInstanceStatus[]): void {
    api.fetchQueue.mockReturnValue(of({ fetchedAt: '2026-12-14T10:01:00Z', instances }));
    TestBed.inject(QueueRefreshService).receive(['queue']);
    fixture.detectChanges();
  }

  it('blocks dismissal only while sending the queue command', async () => {
    await render([sonarr([entry()])]);
    table('Sonarr').querySelector<HTMLButtonElement>('tbody .remove')!.click();
    const { closePredicate } = open.mock.calls[0][1];
    const dialog = Object.create(QueueActionDialogComponent.prototype) as QueueActionDialogComponent;
    dialog.sending = true;
    expect(closePredicate(undefined, {}, dialog)).toBe(false);
    dialog.sending = false;
    expect(closePredicate(undefined, {}, dialog)).toBe(true);
  });

  it('links each media ID to its library instance and omits the link for unmatched releases', async () => {
    await render([
      instance({ entries: [entry({ mediaId: 7 }), entry({ queueId: 2, mediaId: null, mediaTitle: null })] }),
      sonarr([entry({ mediaId: 7 })]),
      instance({ instanceId: 'offline', connectionId: null, entries: [entry({ mediaId: 7 })] }),
    ]);
    const links = (app: 'Radarr' | 'Sonarr') =>
      Array.from(table(app).querySelectorAll('a.queue-library-link'), (link) => link.getAttribute('href'));
    expect(links('Radarr')).toEqual(['/library?instance=radarr-1&connectionId=connection-1&movie=7']);
    expect(links('Sonarr')).toEqual(['/library?instance=sonarr-1&connectionId=connection-1&series=7']);
  });

  it('keeps only live selections across sorting and scopes bulk actions to the application and instance', async () => {
    const first = instance({ instanceId: 'same', entries: [entry({ mediaTitle: 'Beta' }), entry({ queueId: 2, mediaTitle: 'Gamma' })] });
    const second = instance({ instanceId: 'second', entries: [entry({ mediaTitle: 'Alpha' })] });
    const series = instance({ ...sonarr([entry()]), instanceId: 'same' });
    await render([first, second, series]);
    const movies = table('Radarr');
    const remove = movies.querySelector<HTMLButtonElement>('.queue-section-header button')!;
    const selectAll = movies.querySelector<HTMLInputElement>('thead input')!;
    expect(remove.disabled).toBe(true);
    table('Sonarr').querySelector<HTMLInputElement>('tbody input')!.click();
    fixture.detectChanges();
    expect(remove.disabled).toBe(true);
    selectAll.click();
    fixture.detectChanges();
    sortBy('Radarr', 'movie');
    publish([series, second, { ...first, entries: [entry({ queueId: 2, mediaTitle: 'Gamma' })] }]);
    expect(movies.querySelectorAll('tbody input:checked')).toHaveLength(2);
    remove.click();
    const data: QueueDialogData = open.mock.calls[0][1].data;
    expect(data.action).toBe('cancel');
    expect(data.selections.map((s) => [s.instance.instanceId, s.queueIds])).toEqual([
      ['second', [1]],
      ['same', [2]],
    ]);
    data.monitor.report({ instance: second, queueIds: [1], issue: null });
    data.monitor.report({ instance: first, queueIds: [2], issue: 'changed' });
    publish([series, first, second]);
    expect(selectAll.indeterminate).toBe(true);
    expect(movies.querySelectorAll('tbody input:checked')).toHaveLength(1);
    expect(movies.querySelector('tbody input:checked')?.closest('tr')?.textContent).toContain('Gamma');
    expect(table('Sonarr').querySelector('tbody input:checked')).not.toBeNull();
    remove.click();
    expect(open.mock.calls[1][1].data.selections).toEqual([{ instance: first, queueIds: [2] }]);
  });

  it.each(['running', 'failed', 'unconfirmed'] as const)(
    'restores a %s action after navigation only for its original connection',
    async (issue) => {
      const movies = instance({ entries: [entry()] });
      await render([movies]);
      rows('Radarr')[0].querySelector<HTMLButtonElement>('.mat-column-actions button')!.click();
      const data: QueueDialogData = open.mock.calls[0][1].data;
      data.monitor.report({ instance: movies, queueIds: [1], issue: 'running' });
      fixture.destroy();
      data.monitor.report({ instance: movies, queueIds: [1], issue });

      api.fetchQueue.mockReturnValue(of({ fetchedAt: '', instances: [movies] }));
      fixture = TestBed.createComponent(QueuePage);
      fixture.detectChanges();
      expect(table('Radarr').querySelector('[role=status]')?.textContent).toContain('queue.' + issue);
      expect(rows('Radarr')[0].querySelector<HTMLButtonElement>('.mat-column-actions button')!.disabled).toBe(issue === 'running');
      publish([{ ...movies, connectionId: 'replacement' }]);
      data.monitor.report({ instance: movies, queueIds: [1], issue: 'failed' });
      fixture.detectChanges();
      expect(table('Radarr').querySelector('[role=status]')).toBeNull();
    },
  );

  it('edits only the clicked row and keeps a running import locked across refreshes', async () => {
    const movies = instance({ entries: [entry({ mediaTitle: 'Alpha' }), entry({ queueId: 2, mediaTitle: 'Beta' })] });
    await render([movies]);
    table('Radarr').querySelector<HTMLInputElement>('thead input')!.click();
    fixture.detectChanges();
    rows('Radarr')[1].querySelector<HTMLButtonElement>('.mat-column-actions button')!.click();
    const data: QueueDialogData = open.mock.calls[0][1].data;
    expect(data.action).toBe('import');
    expect(data.selections).toEqual([{ instance: movies, queueIds: [2] }]);
    data.monitor.report({ instance: movies, queueIds: [2], issue: 'running' });
    publish([movies]);
    expect(rows('Radarr')[1].querySelectorAll('button:disabled')).toHaveLength(2);
    table('Radarr').querySelector<HTMLButtonElement>('.queue-section-header button')!.click();
    expect(open.mock.calls[1][1].data.selections).toEqual([{ instance: movies, queueIds: [1] }]);
    rows('Radarr')[0].querySelector<HTMLInputElement>('input')!.click();
    fixture.detectChanges();
    table('Radarr').querySelector<HTMLButtonElement>('.queue-section-header button')!.click();
    expect(open).toHaveBeenCalledTimes(2);
    publish([{ ...movies, entries: [] }]);
    data.monitor.report({ instance: movies, queueIds: [2], issue: 'failed' });
    publish([movies]);
    expect(table('Radarr').querySelector('tbody input:checked')).toBeNull();
    expect(table('Radarr').querySelector('[role=status]')).toBeNull();
  });

  it.each(['Radarr', 'Sonarr'] as const)('locks and deselects a delayed %s row until the grab completes', async (application) => {
    const grab = new Subject<void>();
    api.grab.mockReturnValue(grab);
    const delayed = instance({ application, entries: [entry({ state: 'delayed', details: { status: 'delay' } })] });
    await render([delayed]);
    const section = table(application);
    const checkbox = section.querySelector<HTMLInputElement>('tbody input')!;
    const all = section.querySelector<HTMLInputElement>('thead input')!;
    const start = section.querySelector<HTMLButtonElement>('.mat-column-actions button')!;
    checkbox.click();
    fixture.detectChanges();
    start.click();
    start.click();
    fixture.detectChanges();
    expect(api.grab).toHaveBeenCalledExactlyOnceWith({
      application,
      instanceId: delayed.instanceId,
      connectionId: delayed.connectionId,
      queueId: 1,
      releaseTitle: 'Sample.Release.2026',
    });
    expect(start.querySelector('.spinning')?.textContent).toContain('progress_activity');
    expect(section.querySelector('[role=status]')).toBeNull();
    expect(section.querySelectorAll('.mat-column-actions button:disabled')).toHaveLength(2);
    expect(checkbox.checked).toBe(false);
    expect(checkbox.disabled).toBe(true);
    expect(all.disabled).toBe(true);
    publish([{ ...delayed, entries: [entry()] }]);
    expect(start.disabled).toBe(true);
    grab.next();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(start.textContent).toContain('edit');
    expect(checkbox.checked).toBe(false);
    expect(checkbox.disabled).toBe(false);
    expect(all.disabled).toBe(false);
  });

  it('shows a failed grab, allows retry and clears the error after success', async () => {
    api.grab.mockReturnValueOnce(throwError(() => new Error('lost'))).mockReturnValueOnce(of(undefined));
    await render([instance({ entries: [entry({ state: 'delayed' })] })]);
    const row = rows('Radarr')[0];
    const start = row.querySelector<HTMLButtonElement>('.mat-column-actions button')!;
    start.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(row.querySelector('[role=status]')?.textContent).toContain('queue.grabFailed');
    expect(start.disabled).toBe(false);
    start.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(row.querySelector('[role=status]')).toBeNull();
    expect(api.grab).toHaveBeenCalledTimes(2);
  });

  it.each(['success', 'failure'])('ignores a late grab %s after removal by a live update', async (outcome) => {
    const grab = new Subject<void>();
    api.grab.mockReturnValue(grab);
    const delayed = instance({ entries: [entry({ state: 'delayed' })] });
    await render([delayed]);
    rows('Radarr')[0].querySelector<HTMLButtonElement>('.mat-column-actions button')!.click();
    publish([instance()]);
    if (outcome === 'success') grab.next();
    else grab.error(new Error('late'));
    await fixture.whenStable();
    publish([delayed]);
    expect(table('Radarr').querySelector('[role=status]')).toBeNull();
    expect(table('Radarr').querySelector('tbody input:disabled')).toBeNull();
  });

  it('names stale instances and falls back when both titles are missing', async () => {
    await render([
      instance({ stale: true, entries: [entry({ mediaTitle: null, releaseTitle: null })] }),
      instance({ instanceId: 'other' }),
    ]);
    expect(table('Radarr').querySelector('.queue-stale')?.textContent).toContain('Radarr Main');
    expect(titles('Radarr')).toEqual(['N/A']);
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

    expect(headers('Radarr')).toEqual([
      '',
      'Status',
      'Movie',
      'Year',
      'Quality',
      'Languages',
      'Custom Format Score',
      'Progress',
      'Actions',
    ]);
    expect(headers('Sonarr')).toEqual([
      '',
      'Status',
      'Series',
      'Episode',
      'Quality',
      'Languages',
      'Custom Format Score',
      'Progress',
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
    for (const column of [YEAR_OR_EPISODE, LANGUAGES, QUALITY, SCORE, PROGRESS]) {
      expect(cellText('Radarr', 0, column)).toContain('N/A');
    }
  });

  it('falls back to the release title only when the media title is missing', async () => {
    await render([instance({ entries: [entry({ releaseTitle: null })] })]);

    expect(cellText('Radarr', 0, MEDIA)).toBe('Sample Movie');
  });

  it('shows the instance column for multiple instances of the same kind', async () => {
    await render([
      instance({ instanceId: 'radarr-1', name: 'Movies One', entries: [entry({ queueId: 1 })] }),
      instance({ instanceId: 'radarr-2', name: 'Movies Two', entries: [entry({ queueId: 2 })] }),
    ]);

    const names: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll(
      '.queue-section[data-application="Radarr"] td.mat-column-instance',
    );
    expect([...names].map((name: Element): string => name.textContent?.trim())).toEqual(['Movies One', 'Movies Two']);
  });

  it('hides the instance column for a single instance', async () => {
    await render([instance({ entries: [entry()] })]);

    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.mat-column-instance')).toHaveLength(0);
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

  it('updates the bar and downloaded bytes when only the remaining size changes', async () => {
    const snapshot = (sizeLeft: number) => instance({ entries: [entry({ sizeLeft })] });
    await render([snapshot(1073741824)]);
    const bar = table('Radarr').querySelector<HTMLElement>('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('0');
    expect(bar.textContent?.trim()).toBe('0 B / 1.0 GiB');
    publish([snapshot(536870912)]);
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    expect(bar.style.getPropertyValue('--progress')).toBe('50%');
    expect(bar.textContent?.trim()).toBe('512 MiB / 1.0 GiB');
    publish([snapshot(0)]);
    expect(bar.getAttribute('aria-valuenow')).toBe('100');
    expect(bar.getAttribute('aria-valuetext')).toBe('1.0 GiB / 1.0 GiB');
  });

  it('keeps paused progress but omits misleading bars for delayed releases and invalid sizes', async () => {
    await render([
      sonarr([
        entry({ state: 'paused', size: 400, sizeLeft: 100 }),
        entry({ queueId: 2, state: 'delayed', sizeLeft: 0 }),
        entry({ queueId: 3, size: 0, sizeLeft: 0 }),
        entry({ queueId: 4, size: 100, sizeLeft: 101 }),
        entry({ queueId: 5, size: 100, sizeLeft: -1 }),
      ]),
    ]);
    const bars = table('Sonarr').querySelectorAll('[role="progressbar"]');
    expect(bars).toHaveLength(1);
    expect(bars[0].getAttribute('aria-valuenow')).toBe('75');
    expect(bars[0].textContent?.trim()).toBe('300 B / 400 B');
  });

  it('sorts by completion with unknown progress last in both directions', () => {
    const entries = [entry({ size: 100, sizeLeft: 20 }), entry({ size: 200, sizeLeft: 150 }), entry({ size: 300 })];
    expect(entries.sort(queueComparator({ active: 'size', direction: 'asc' }, 'en')).map((item) => item.size)).toEqual([200, 100, 300]);
    expect(entries.sort(queueComparator({ active: 'size', direction: 'desc' }, 'en')).map((item) => item.size)).toEqual([100, 200, 300]);
  });

  it('reads sizes with the configured binary units', async () => {
    await render([instance({ entries: [entry({ size: 1073741824 })] })]);

    expect(cellText('Radarr', 0, PROGRESS)).toBe('1.0 GiB');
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

  it('recognises resolution aliases, source ranks and missing quality names', () => {
    const names = ['UHD Remux', '4K WEB-DL', 'HDTV-1080p', 'WEBRip-1080p', '1080p', 'DVD', 'CAM', 'Experimental', null];
    expect(
      sorted(
        names.map((quality) => entry({ quality })),
        'quality',
      ).map((item) => item.quality),
    ).toEqual(['CAM', 'DVD', '1080p', 'HDTV-1080p', 'WEBRip-1080p', '4K WEB-DL', 'UHD Remux', 'Experimental', null]);
    const same = ['Other-720p', 'Another-720p'].map((quality) => entry({ quality }));
    expect(sorted(same, 'quality')[0].quality).toBe('Another-720p');
  });

  it('uses the title to break equal delay deadlines', () => {
    const delayed = ['Beta', 'Alpha'].map((mediaTitle) =>
      entry({ mediaTitle, state: 'delayed', details: { delayedUntil: '2026-03-04T10:00:00Z' } }),
    );
    expect(sorted(delayed, 'status').map((item) => item.mediaTitle)).toEqual(['Alpha', 'Beta']);
  });

  it('ignores stored columns that do not belong to the table', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue('series:desc');
    expect(restoreMatSort('sort:queue:radarr', ['movie', 'year'])).toEqual({ active: '', direction: '' });
  });
});
