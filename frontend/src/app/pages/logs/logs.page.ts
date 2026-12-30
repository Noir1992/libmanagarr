import { persistMatSort, restoreMatSort, sortByColumn, SortValue } from '../../utils/table-sort-utils';
import { SearchClearWidget } from '../../widgets/search-clear/search-clear.widget';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { openErrorToast, openSuccessToast } from '../../utils/feedback-toast-utils';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  OnInit,
  signal,
  Signal,
  WritableSignal,
} from '@angular/core';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatInputModule } from '@angular/material/input';
import { FilterOption } from '../../interfaces/filter-option';
import { FilterOptionType } from '../../enums/filter-option-type';
import { AppLogLevel } from '../../interfaces/general/app-log-level';
import { LogEntry } from '../../interfaces/log-entry';
import { AppDatePipe } from '../../pipes/app-date.pipe';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppLogsService } from '../../services/app-logs.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { PageFilterWidget } from '../../widgets/page-filter/page-filter.widget';
import { LoadingErrorSectionWidget } from '../../widgets/sections/loading-error-section/loading-error-section.widget';
import { LoadingSectionWidget } from '../../widgets/sections/loading-section/loading-section.widget';
import { NoDataSectionWidget } from '../../widgets/sections/no-data-section/no-data-section.widget';

type LogSortField = 'timestamp' | 'level' | 'source' | 'message';
const SORT_FIELDS: readonly LogSortField[] = ['timestamp', 'level', 'source', 'message'];

const LOG_LEVELS: readonly AppLogLevel[] = ['Debug', 'Information', 'Warning', 'Error'];

const SORT_KEY: string = 'sort:logs';

// The API has no row IDs. Reuse each matching object once, including repeated identical messages,
// so the table keeps its existing DOM nodes and keyboard focus during background refreshes.
function reconcileLogs(previous: readonly LogEntry[], incoming: readonly LogEntry[]): readonly LogEntry[] {
  if (
    previous.length === incoming.length &&
    previous.every((row, i) => {
      const other = incoming[i];
      return row.timestamp === other.timestamp && row.level === other.level && row.source === other.source && row.message === other.message;
    })
  )
    return previous;
  const key = ({ timestamp, level, source, message }: LogEntry) => JSON.stringify([timestamp, level, source, message]);
  const matches = new Map<string, LogEntry[]>();
  for (let i = previous.length - 1; i >= 0; i--) {
    const entry = previous[i];
    const id = key(entry);
    const group = matches.get(id);
    if (group) group.push(entry);
    else matches.set(id, [entry]);
  }
  return incoming.map((entry) => matches.get(key(entry))?.pop() ?? entry);
}

// Levels sort by severity, not by the alphabetical order of their labels.
function logSortValue(entry: LogEntry, column: string): SortValue {
  switch (column) {
    case 'timestamp':
      return new Date(entry.timestamp).getTime();
    case 'level':
      return LOG_LEVELS.indexOf(entry.level);
    case 'source':
      return entry.source;
    case 'message':
      return entry.message;
    default:
      return null;
  }
}

@Component({
  selector: 'app-logs-page',
  imports: [
    SearchClearWidget,
    MatSortModule,
    MatTableModule,
    MatInputModule,
    MatMenuModule,
    PageFilterWidget,
    AppDatePipe,
    LoadingErrorSectionWidget,
    LoadingSectionWidget,
    NoDataSectionWidget,
    ScrollingModule,
  ],
  templateUrl: './logs.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './logs.page.scss',
})
export class LogsPage implements OnInit {
  /* Injections */
  private readonly clipboard = inject(Clipboard);
  private readonly snackBar = inject(MatSnackBar);
  protected readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly appLogsService: AppLogsService = inject(AppLogsService);
  private readonly appSettingsService: AppSettingsService = inject(AppSettingsService);

  /* Constants */
  protected readonly trackLog = (_index: number, entry: LogEntry) => entry;
  protected readonly displayedColumns: readonly string[] = ['timestamp', 'level', 'source', 'message'];

  /* I18n signals */
  protected readonly title: Signal<string> = computed((): string => this.i18n.t('settings.logs.title'));
  protected readonly description: Signal<string> = computed((): string => this.i18n.t('settings.logs.description'));
  protected readonly searchLabel: Signal<string> = computed((): string => this.i18n.t('settings.logs.search'));
  protected readonly filterLevelLabel: Signal<string> = computed((): string => this.i18n.t('settings.logs.filter.levels'));
  protected readonly filterRangeLabel: Signal<string> = computed((): string => this.i18n.t('settings.logs.filter.range'));
  protected readonly logsTimestampColumnLabel: Signal<string> = computed((): string => this.i18n.t('settings.logs.column.timestamp'));
  protected readonly logsLevelColumnLabel: Signal<string> = computed((): string => this.i18n.t('settings.logs.column.level'));
  protected readonly logsSourceColumnLabel: Signal<string> = computed((): string => this.i18n.t('settings.logs.column.source'));
  protected readonly logsMessageColumnLabel: Signal<string> = computed((): string => this.i18n.t('settings.logs.column.message'));

  /* Signals */
  protected readonly loadSettingsError: Signal<string | null> = this.appSettingsService.loadError;
  protected readonly logsState: WritableSignal<readonly LogEntry[]> = signal<readonly LogEntry[]>([]);
  protected readonly loadError: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly initialLoadComplete: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly selectedStartDate: WritableSignal<Date | null> = signal<Date | null>(null);
  protected readonly selectedEndDate: WritableSignal<Date | null> = signal<Date | null>(null);
  protected readonly selectedLevels: WritableSignal<readonly AppLogLevel[]> = signal<readonly AppLogLevel[]>([]);
  protected readonly logSearch: WritableSignal<string> = signal<string>('');
  private readonly hasActiveFilters: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly isFiltered: Signal<boolean> = computed((): boolean => this.hasActiveFilters() || this.logSearch().trim().length > 0);
  protected readonly visibleLogs: Signal<readonly LogEntry[]> = computed((): readonly LogEntry[] => {
    const query: string = this.logSearch().trim().toLowerCase();
    const entries =
      query.length === 0
        ? this.logsState()
        : this.logsState().filter((entry) => entry.source.toLowerCase().includes(query) || entry.message.toLowerCase().includes(query));
    return sortByColumn(entries, this.sort(), this.appSettingsService.localeId(), logSortValue);
  });
  protected readonly noDataAvailable: Signal<boolean> = computed((): boolean => this.visibleLogs().length === 0);
  protected readonly filters: Signal<readonly FilterOption[]> = computed((): readonly FilterOption[] => [
    {
      id: 'log-levels',
      label: this.filterLevelLabel(),
      type: FilterOptionType.MULTISELECT,
      options: LOG_LEVELS.map((level) => ({ value: level, label: level })),
      selectedValues: [...this.selectedLevels()],
      onChanged: (values: string[]) => this.updateSelectedLevels(values),
    },
    {
      id: 'log-range',
      label: this.filterRangeLabel(),
      type: FilterOptionType.DATE_TIME_RANGE,
      persist: false,
      startDate: this.selectedStartDate(),
      endDate: this.selectedEndDate(),
      onChanged: (value: { startDate: Date | null; endDate: Date | null }) => this.updateSelectedDateRange(value),
    },
  ]);
  protected readonly querySignature = computed(
    (): string =>
      `${this.selectedStartDate()?.toISOString() ?? ''}|${this.selectedEndDate()?.toISOString() ?? ''}|${this.selectedLevels().join(',')}`,
  );
  protected readonly logsRefreshEffect = effect(() => {
    this.querySignature();
    if (!this.initialLoadComplete()) {
      return;
    }

    if (this.skipInitialRefreshEffect) {
      this.skipInitialRefreshEffect = false;
      return;
    }

    void this.refreshLogsAsync();
  });

  protected readonly sort = signal<Sort>(restoreMatSort(SORT_KEY, SORT_FIELDS, { active: 'timestamp', direction: 'desc' }));

  protected onSortChanged(sort: Sort): void {
    this.sort.set(sort);
    persistMatSort(SORT_KEY, sort);
  }

  /* Runtime state */
  protected cellText = '';
  protected rowText = '';
  private readonly destroyRef = inject(DestroyRef);
  private requestId = 0;
  private refreshing = false;
  private focusedLog?: { entry: LogEntry; cell: HTMLTableCellElement };
  private pendingFocus?: { index: number; column: number };
  private filtersReady: boolean = false;
  private skipInitialRefreshEffect: boolean = true;

  /* Lifecycle */
  ngOnInit(): void {
    this.initializeDefaultDates();
    void this.initializeAsync();
    const timer = window.setInterval(() => {
      if (this.initialLoadComplete() && !this.loadSettingsError() && !this.refreshing && !document.hidden) {
        void this.refreshLogsAsync(true);
      }
    }, 5000);
    this.destroyRef.onDestroy(() => window.clearInterval(timer));
  }

  /* Handlers */
  protected rememberLogFocus(entry: LogEntry, event: FocusEvent): void {
    if (event.target instanceof HTMLTableCellElement) this.focusedLog = { entry, cell: event.target };
  }

  // A new first row can temporarily push the focused row outside the virtual range.
  protected restoreLogFocus(viewport: CdkVirtualScrollViewport): void {
    const target = this.pendingFocus;
    if (!target) return;
    if (document.activeElement !== document.body) {
      this.pendingFocus = undefined;
      return;
    }
    const range = viewport.getRenderedRange();
    if (target.index < range.start || target.index >= range.end) {
      this.pendingFocus = undefined;
      return;
    }
    const index = target.index - range.start;
    const cell = viewport.elementRef.nativeElement.querySelectorAll<HTMLTableRowElement>('tbody tr')[index]?.cells[target.column];
    if (cell) {
      this.pendingFocus = undefined;
      cell.focus({ preventScroll: true });
    }
  }

  protected onLogKeydown(event: KeyboardEvent): void {
    const cell = event.target;
    if (!(cell instanceof HTMLTableCellElement)) return;
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      const bounds = cell.getBoundingClientRect();
      cell.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: bounds.left,
          clientY: bounds.bottom,
        }),
      );
      return;
    }

    const row = event.currentTarget as HTMLTableRowElement;
    const targets: Record<string, Element | null | undefined> = {
      ArrowLeft: cell.previousElementSibling,
      ArrowRight: cell.nextElementSibling,
      ArrowUp: row.previousElementSibling?.children[cell.cellIndex],
      ArrowDown: row.nextElementSibling?.children[cell.cellIndex],
    };
    const target = targets[event.key];
    if (target instanceof HTMLTableCellElement) {
      event.preventDefault();
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  protected captureLogText(event: MouseEvent): void {
    const row = event.currentTarget as HTMLTableRowElement;
    // Snapshot the displayed values before virtual scrolling can recycle the row.
    this.cellText = (event.target as HTMLElement).closest('td')?.textContent ?? '';
    this.rowText = Array.from(row.cells, (cell) => cell.textContent).join('\t');
  }

  protected async copyLogText(text: string): Promise<void> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else if (!this.clipboard.copy(text)) {
        throw new Error('Clipboard unavailable');
      }
      openSuccessToast(this.snackBar, this.i18n.t('settings.logs.copySuccess'));
    } catch {
      openErrorToast(this.snackBar, this.i18n.t('settings.logs.copyError'));
    }
  }

  protected onLogSearchChanged(event: Event): void {
    this.logSearch.set((event.target as HTMLInputElement).value);
  }

  protected async refreshLogsAsync(background = false): Promise<void> {
    const id = ++this.requestId;
    this.refreshing = true;
    if (!background) {
      this.loading.set(true);
      this.loadError.set(null);
    }

    try {
      const startDateTime: string = this.selectedStartDate()?.toISOString() ?? this.buildTodayStart();
      const endDateTime: string = this.selectedEndDate()?.toISOString() ?? this.buildTodayEnd();
      const levels = this.selectedLevels().length > 0 ? this.selectedLevels() : LOG_LEVELS;
      const entries: readonly LogEntry[] = await this.appLogsService.loadLogs(startDateTime, endDateTime, levels);
      if (id !== this.requestId) return;
      this.loadError.set(null);
      const next = background ? reconcileLogs(this.logsState(), entries) : entries;
      if (next === this.logsState()) return;
      this.logsState.set(next);
      this.pendingFocus = undefined;
      const focused = this.focusedLog;
      if (background && focused && focused.cell === document.activeElement) {
        const index = this.visibleLogs().indexOf(focused.entry);
        if (index >= 0) this.pendingFocus = { index, column: focused.cell.cellIndex };
      }
    } catch (error) {
      if (id !== this.requestId || (background && this.logsState().length)) return;
      this.loadError.set(
        error instanceof Error && error.message.trim().length > 0 ? error.message.trim() : this.i18n.t('settings.logs.loadError'),
      );
      this.logsState.set([]);
    } finally {
      if (id === this.requestId) {
        this.refreshing = false;
        this.loading.set(false);
      }
    }
  }

  protected isLoading(): boolean {
    return this.loading();
  }

  /* Helpers */
  private initializeDefaultDates(): void {
    const today: Date = new Date();
    const start: Date = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
    const end: Date = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 0);
    this.selectedStartDate.set(start);
    this.selectedEndDate.set(end);
  }

  private async initializeAsync(): Promise<void> {
    this.filtersReady = false;
    this.loading.set(true);

    if (this.loadSettingsError()) {
      this.loading.set(false);
      this.initialLoadComplete.set(true);
      this.filtersReady = true;
      return;
    }

    await this.refreshLogsAsync();
    this.initialLoadComplete.set(true);
    await Promise.resolve();
    this.filtersReady = true;
  }

  private updateSelectedLevels(values: string[]): void {
    const nextLevels: AppLogLevel[] = values.filter((value): value is AppLogLevel => LOG_LEVELS.includes(value as AppLogLevel));

    this.selectedLevels.set(nextLevels);
    if (this.filtersReady) {
      this.updateIsFiltered();
    }
  }

  private updateSelectedDateRange(value: { startDate: Date | null; endDate: Date | null }): void {
    this.selectedStartDate.set(value.startDate);
    this.selectedEndDate.set(value.endDate);
    if (this.filtersReady) {
      this.updateIsFiltered();
    }
  }

  private buildTodayStart(): string {
    const today: Date = new Date();
    const start: Date = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
    return start.toISOString();
  }

  private buildTodayEnd(): string {
    const today: Date = new Date();
    const end: Date = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 0);
    return end.toISOString();
  }

  private updateIsFiltered(): void {
    const hasFilteredLevels: boolean = this.selectedLevels().length > 0 && this.selectedLevels().length !== LOG_LEVELS.length;

    const defaultStart: Date = new Date();
    defaultStart.setHours(0, 0, 0, 0);
    const defaultEnd: Date = new Date();
    defaultEnd.setHours(23, 59, 0, 0);

    const hasFilteredDateRange: boolean =
      !this.datesEqual(this.selectedStartDate(), defaultStart) || !this.datesEqual(this.selectedEndDate(), defaultEnd);

    this.hasActiveFilters.set(hasFilteredLevels || hasFilteredDateRange);
  }

  private datesEqual(a: Date | null, b: Date): boolean {
    if (a === null) {
      return false;
    }
    return a.getTime() === b.getTime();
  }
}
