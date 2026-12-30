import { formatAppDate } from '../../utils/format-app-date';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatSnackBar } from '@angular/material/snack-bar';
import { CdkVirtualScrollViewport } from '@angular/cdk/scrolling';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal, WritableSignal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { MatTable } from '@angular/material/table';
import { MultiSelectFilterOption } from '../../interfaces/filter-option';
import { LogEntry } from '../../interfaces/log-entry';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { LogsPage } from './logs.page';

describe('LogsPage', () => {
  let fixture: ComponentFixture<LogsPage>;
  let httpTestingController: HttpTestingController;
  let appSettingsService: {
    loadError: WritableSignal<string | null>;
    localeId: WritableSignal<string>;
    formatDate: AppSettingsService['formatDate'];
    dateFormat: AppSettingsService['dateFormat'];
    timeFormat: AppSettingsService['timeFormat'];
  };

  beforeEach(async () => {
    globalThis.localStorage.clear();
    appSettingsService = {
      loadError: signal<string | null>(null),
      localeId: signal<string>('en-US'),
      dateFormat: signal('Auto'),
      timeFormat: signal('Auto'),
      formatDate: (value: string | number | Date, format = 'mediumDate') => formatAppDate(value, format, 'en-US'),
    };

    await TestBed.configureTestingModule({
      imports: [LogsPage],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        {
          provide: AppI18nService,
          useValue: {
            t: (key: string): string =>
              ({
                'settings.logs.title': 'Logs',
                'settings.logs.description': 'Logs description',
                'settings.logs.search': 'Search logs',
                'filter.title': 'Filter',
                'settings.logs.filter.levels': 'Log levels',
                'settings.logs.filter.range': 'Date range',
                'settings.logs.loading': 'Loading logs...',
                'settings.logs.empty': 'No logs found.',
                'settings.logs.column.timestamp': 'Timestamp',
                'settings.logs.column.level': 'Level',
                'settings.logs.column.source': 'Source',
                'settings.logs.column.message': 'Message',
                'settings.logs.loadError': 'Could not load logs.',
                'common.loading.error': 'Loading error',
                'common.noData': 'No logs found.',
                'common.noDataForFilter': 'No logs found for the selected filter.',
              })[key] ?? key,
          },
        },
        {
          provide: AppSettingsService,
          useValue: appSettingsService,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LogsPage);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  function getViewport(): CdkVirtualScrollViewport {
    const viewport = fixture.debugElement.query(By.directive(CdkVirtualScrollViewport));

    expect(viewport, 'virtual scroll viewport should exist').toBeTruthy();

    return viewport!.componentInstance as CdkVirtualScrollViewport;
  }

  afterEach(() => {
    httpTestingController.verify();
  });

  async function renderLogs(extra: LogEntry[] = []) {
    fixture.detectChanges();

    const logsRequest: TestRequest = httpTestingController.expectOne((request) => {
      return request.url === '/api/logs/' && request.params.has('startDateTime') && request.params.has('endDateTime');
    });

    expect(logsRequest.request.params.getAll('levels')).toEqual(['Debug', 'Information', 'Warning', 'Error']);

    logsRequest.flush([
      {
        timestamp: '2026-05-26T08:15:00Z',
        level: 'Information',
        source: 'Cleanup Task',
        message: 'Cleanup completed.',
      },
      ...extra,
    ]);

    const viewport = await vi.waitFor(() => {
      fixture.detectChanges();
      return getViewport();
    });
    viewport.elementRef.nativeElement.style.height = '300px';
    viewport.checkViewportSize();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('tbody tr')).toBeTruthy();
    });

    return fixture.nativeElement as HTMLElement;
  }

  it('renders the logs page and loads entries', async () => {
    const compiled = await renderLogs();
    expect(compiled.textContent).toContain('Logs');
    expect(compiled.textContent).toContain('Logs description');
    expect(fixture.componentInstance['logsState']()).toHaveLength(1);
    expect(fixture.componentInstance['logsState']()[0].message).toBe('Cleanup completed.');
    expect(compiled.querySelector('table')).not.toBeNull();
    expect(fixture.componentInstance['filters']()[1].persist).toBe(false);
  });

  it.each(['copyCell', 'copyRow'])('copies the displayed log text via %s', async (action) => {
    const root = await renderLogs();
    const row = root.querySelector<HTMLTableRowElement>('tbody tr')!;
    const cell = row.querySelector('td.mat-column-message')!;
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    try {
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
      await fixture.whenStable();
      const items = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
      items.find((item) => item.textContent.includes(action))!.click();
      await fixture.whenStable();
      const expected = action === 'copyCell' ? 'Cleanup completed.' : Array.from(row.cells, (cell) => cell.textContent).join('\t');
      expect(write).toHaveBeenCalledExactlyOnceWith(expected);
    } finally {
      write.mockRestore();
    }
  });

  it.each(['F10', 'ContextMenu'])('navigates log cells and opens the copy menu from the keyboard with %s', async (key) => {
    const root = await renderLogs([{ timestamp: '2026-05-26T08:14:00Z', level: 'Error', source: 'Other', message: 'Failed.' }]);
    const cells = root.querySelectorAll<HTMLTableCellElement>('tbody td');
    expect(Array.from(cells).filter((cell) => cell.tabIndex === 0)).toEqual([cells[0]]);
    cells[0].focus();
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          shiftKey: key === 'F10',
          bubbles: true,
          cancelable: true,
        }),
      );
    press('ArrowUp');
    press('ArrowLeft');
    expect(document.activeElement).toBe(cells[0]);
    press('ArrowRight');
    press('ArrowRight');
    press('ArrowDown');
    expect(document.activeElement).toBe(cells[6]);
    press('ArrowUp');
    press('ArrowLeft');
    expect(document.activeElement).toBe(cells[1]);
    press(key);
    await fixture.whenStable();
    expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(2);
    expect(fixture.componentInstance['cellText']).toBe('Information');
    expect(fixture.componentInstance['rowText']).toContain('Cleanup completed.');
  });

  it.each([true, false])('uses the clipboard fallback without a secure context (success=%s)', async (success) => {
    const clipboard = vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined!);
    const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(success);
    const feedback = vi.spyOn(TestBed.inject(MatSnackBar), 'openFromComponent').mockReturnValue(undefined!);
    try {
      await fixture.componentInstance['copyLogText']('Selected log');
      expect(copy).toHaveBeenCalledExactlyOnceWith('Selected log');
      expect(feedback.mock.calls[0][1]?.data).toEqual({
        type: success ? 'success' : 'error',
        message: success ? 'settings.logs.copySuccess' : 'settings.logs.copyError',
      });
    } finally {
      clipboard.mockRestore();
    }
  });

  it('searches loaded sources and messages as case-insensitive phrases without API requests', async () => {
    fixture.detectChanges();
    const entries: LogEntry[] = [
      { timestamp: '2026-05-26T08:15:00Z', level: 'Information', source: 'CleanupTask', message: 'Completed log cleanup.' },
      {
        timestamp: '2026-05-26T08:16:00Z',
        level: 'Error',
        source: 'SnapshotSyncService',
        message: 'Sync failed | Exception: Connection refused',
      },
      { timestamp: '2026-05-26T08:17:00Z', level: 'Information', source: 'OtherTask', message: 'Snapshot started; sync pending.' },
    ];
    httpTestingController.expectOne((request) => request.url === '/api/logs/').flush(entries);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type="search"]');
    expect(input.placeholder).toBe('Search logs');
    expect(input.getAttribute('aria-label')).toBe('Search logs');
    const search = async (query: string): Promise<void> => {
      input.value = query;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
      httpTestingController.expectNone((request) => request.url === '/api/logs/');
    };

    await search('  cLeAnUpTaSk  ');
    expect(fixture.componentInstance['visibleLogs']()).toEqual([entries[0]]);
    const table: MatTable<LogEntry> = fixture.debugElement.query(By.directive(MatTable)).componentInstance;
    expect(table.dataSource).toEqual([entries[0]]);

    await search('CONNECTION REFUSED');
    expect(fixture.componentInstance['visibleLogs']()).toEqual([entries[1]]);

    await search('snapshot sync');
    expect(fixture.componentInstance['visibleLogs']()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('.no-data-state')?.textContent).toContain('No logs found for the selected filter.');
    expect(fixture.nativeElement.querySelector('table')).toBeNull();

    await search('   ');
    expect(fixture.componentInstance['visibleLogs']()).toEqual([...entries].reverse());
    expect(fixture.componentInstance['isFiltered']()).toBe(false);
    (fixture.nativeElement.querySelector('app-search-clear button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(fixture.nativeElement.querySelector('app-search-clear')).toBeNull();
    expect(fixture.componentInstance['visibleLogs']()).toEqual([...entries].reverse());
    expect(fixture.componentInstance['logsState']()).toEqual(entries);
  });

  it('keeps the search applied when level filters reload the logs', async () => {
    fixture.detectChanges();
    httpTestingController.expectOne((request) => request.url === '/api/logs/').flush([]);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type="search"]');
    input.value = 'connection';
    input.dispatchEvent(new Event('input'));
    const levelFilter = fixture.componentInstance['filters']()[0] as MultiSelectFilterOption;
    levelFilter.onChanged(['Error']);
    fixture.detectChanges();
    await fixture.whenStable();
    const request = httpTestingController.expectOne((request) => request.url === '/api/logs/');
    expect(request.request.params.getAll('levels')).toEqual(['Error']);
    request.flush([
      { timestamp: '2026-05-26T08:16:00Z', level: 'Error', source: 'Sync', message: 'Connection refused' },
      { timestamp: '2026-05-26T08:17:00Z', level: 'Error', source: 'Cleanup', message: 'Access denied' },
    ]);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(fixture.componentInstance['visibleLogs']().map((entry) => entry.message)).toEqual(['Connection refused']);
    input.value = '';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.componentInstance['visibleLogs']()).toHaveLength(2);
    expect(fixture.componentInstance['isFiltered']()).toBe(true);
  });

  it('sorts filtered logs through the column header and persists the selection without reloading', async () => {
    function clickHeader(column: string): void {
      (fixture.nativeElement.querySelector(`th.mat-column-${column}`) as HTMLElement).click();
      fixture.detectChanges();
    }

    fixture.detectChanges();
    const entries: LogEntry[] = [
      { timestamp: '2026-05-26T08:15:00Z', level: 'Error', source: 'Zulu', message: 'Match first' },
      { timestamp: '2026-05-26T08:16:00Z', level: 'Debug', source: 'Alpha', message: 'Match second' },
      { timestamp: '2026-05-26T08:17:00Z', level: 'Warning', source: 'Beta', message: 'Other' },
    ];
    httpTestingController.expectOne((request) => request.url === '/api/logs/').flush(entries);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page['visibleLogs']()).toEqual([...entries].reverse());
    page['logSearch'].set('match');
    fixture.detectChanges();
    clickHeader('source');
    expect(page['visibleLogs']()).toEqual([entries[1], entries[0]]);
    clickHeader('source');
    expect(page['visibleLogs']()).toEqual([entries[0], entries[1]]);
    expect(globalThis.localStorage.getItem('sort:logs')).toBe('source:desc');
    expect(fixture.nativeElement.querySelector('th.mat-column-source').getAttribute('aria-sort')).toBe('descending');
    const restored = TestBed.createComponent(LogsPage);
    expect(restored.componentInstance['sort']()).toEqual({ active: 'source', direction: 'desc' });
    restored.destroy();
    expect(page['logsState']()).toEqual(entries);
    httpTestingController.expectNone((request) => request.url === '/api/logs/');
  });

  it('shows a no data section when no log entries are returned', async () => {
    fixture.detectChanges();

    const initialRequest: TestRequest = httpTestingController.expectOne((request) => request.url === '/api/logs/');
    initialRequest.flush([]);

    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.no-data-state')?.textContent).toContain('No logs found.');
    expect(compiled.querySelector('table')).toBeNull();
  });

  it('refreshes logs when the level filter changes', async () => {
    fixture.detectChanges();

    const initialRequest: TestRequest = httpTestingController.expectOne((request) => request.url === '/api/logs/');
    initialRequest.flush([]);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const levelFilter: MultiSelectFilterOption = fixture.componentInstance['filters']()[0] as MultiSelectFilterOption;
    levelFilter.onChanged(['Error']);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const nextRequest: TestRequest = httpTestingController.expectOne((request) => {
      return request.url === '/api/logs/' && request.params.getAll('levels')?.length === 1;
    });
    expect(nextRequest.request.params.getAll('levels')).toEqual(['Error']);
    nextRequest.flush([]);
  });

  it('loads all log levels when the level filter is cleared completely', async () => {
    fixture.detectChanges();

    const initialRequest: TestRequest = httpTestingController.expectOne((request) => request.url === '/api/logs/');
    initialRequest.flush([]);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const levelFilter: MultiSelectFilterOption = fixture.componentInstance['filters']()[0] as MultiSelectFilterOption;
    levelFilter.onChanged(['Error']);
    fixture.detectChanges();
    await fixture.whenStable();
    httpTestingController.expectOne((request) => request.url === '/api/logs/').flush([]);
    levelFilter.onChanged([]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const nextRequest: TestRequest = httpTestingController.expectOne((request) => {
      return request.url === '/api/logs/' && request.params.getAll('levels')?.length === 4;
    });

    expect(nextRequest.request.params.getAll('levels')).toEqual(['Debug', 'Information', 'Warning', 'Error']);
    nextRequest.flush([]);

    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance['logsState']()).toHaveLength(0);
    expect(fixture.componentInstance['isFiltered']()).toBe(false);
    expect(fixture.nativeElement.querySelector('.no-data-state')?.textContent).toContain('No logs found.');
  });

  it('shows a settings load error when settings failed to load', async () => {
    appSettingsService.loadError.set('Settings could not be loaded.');

    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    httpTestingController.expectNone((request) => request.url === '/api/logs/');

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.loading-error-state-message')?.textContent).toContain('Settings could not be loaded.');
    expect(compiled.querySelector('app-page-filter')).toBeNull();
  });

  it('shows a loading error when the logs request fails', async () => {
    fixture.detectChanges();

    const logsRequest: TestRequest = httpTestingController.expectOne((request) => request.url === '/api/logs/');
    logsRequest.error(new ErrorEvent('error', { message: 'Could not load logs.' }));

    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const compiled: HTMLElement = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.loading-error-state-message')?.textContent).toContain('Could not load logs.');
    expect(compiled.querySelector('app-page-filter')).not.toBeNull();
  });
  it('keeps focus and distinct duplicate rows through unchanged and growing refreshes', async () => {
    const entry: LogEntry = {
      timestamp: '2026-05-26T08:15:00Z',
      level: 'Information',
      source: 'Cleanup Task',
      message: 'Cleanup completed.',
    };
    const root = await renderLogs([{ ...entry }]);
    const cells = root.querySelectorAll<HTMLTableCellElement>('tbody tr td:first-child');
    cells[1].focus();
    const page = fixture.componentInstance;
    const initial = page['logsState']();
    async function refresh(entries: LogEntry[]) {
      const done = page['refreshLogsAsync'](true);
      httpTestingController.expectOne((req) => req.url === '/api/logs/').flush(entries);
      await done;
      fixture.detectChanges();
      await fixture.whenStable();
    }
    await refresh([{ ...entry }, { ...entry }]);
    expect(page['logsState']()).toBe(initial);
    expect(document.activeElement).toBe(cells[1]);
    await refresh([{ ...entry, timestamp: '2026-05-26T08:16:00Z' }, { ...entry }, { ...entry }]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelectorAll('tbody tr')).toHaveLength(3);
    });
    expect(document.activeElement).toBe(root.querySelectorAll('tbody tr td:first-child')[2]);
    expect(page['logsState']()[1]).toBe(initial[0]);
    expect(page['logsState']()[2]).toBe(initial[1]);
    await refresh([{ ...entry, message: 'Changed' }, { ...entry }]);
    expect(page['logsState']()[0].message).toBe('Changed');
  });

  it('refreshes quietly, keeps entries on temporary errors and stops on destroy', async () => {
    const timer = vi.spyOn(window, 'setInterval');
    const clear = vi.spyOn(window, 'clearInterval');
    await renderLogs();
    const index = timer.mock.calls.findIndex(([, delay]) => delay === 5000);
    const tick = timer.mock.calls[index][0] as () => void;
    tick();
    tick();
    const request = httpTestingController.expectOne((req) => req.url === '/api/logs/');
    expect(fixture.componentInstance['loading']()).toBe(false);
    request.flush(null, { status: 503, statusText: 'Unavailable' });
    await vi.waitFor(() => expect(fixture.componentInstance['refreshing']).toBe(false));
    expect(fixture.componentInstance['logsState']()).toHaveLength(1);
    tick();
    httpTestingController.expectOne((req) => req.url === '/api/logs/').flush([]);
    await vi.waitFor(() => expect(fixture.componentInstance['refreshing']).toBe(false));
    expect(fixture.componentInstance['logsState']()).toHaveLength(0);
    fixture.destroy();
    expect(clear).toHaveBeenCalledWith(timer.mock.results[index].value);
  });
});
