import { MatInputModule } from '@angular/material/input';
import { PageFilterWidget } from '../../widgets/page-filter/page-filter.widget';
import { SearchClearWidget } from '../../widgets/search-clear/search-clear.widget';
import { FilterOptionType } from '../../enums/filter-option-type';
import { DEFAULT_FILTER_ALL, FilterOption } from '../../interfaces/filter-option';
import { MatTooltip } from '@angular/material/tooltip';
import { AppDatePipe } from '../../pipes/app-date.pipe';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, OnDestroy, Signal, signal, WritableSignal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RequestSortField, SeerrRequest, SeerrRequestStatus, SeerrRequestType } from '../../interfaces/requests/seerr-request';
import { SeerrRequestEditOptions } from '../../interfaces/requests/seerr-request-edit-options';
import { SeerrRequestUpdate } from '../../interfaces/requests/seerr-request-update';
import { AppI18nService } from '../../services/app-i18n.service';
import { TranslationKey } from '../../services/i18n/_i18n-key';
import { RequestsService } from '../../services/requests.service';
import { RequestLiveService } from '../../services/request-live.service';
import { openErrorToast, openSuccessToast } from '../../utils/feedback-toast-utils';
import { RequestDeclineDialogWidget } from '../../widgets/request-decline-dialog/request-decline-dialog.widget';
import { RequestDeleteDialogWidget } from '../../widgets/request-delete-dialog/request-delete-dialog.widget';
import { RequestEditDialogWidget } from '../../widgets/request-edit-dialog/request-edit-dialog.widget';
import { LoadingErrorSectionWidget } from '../../widgets/sections/loading-error-section/loading-error-section.widget';
import { LoadingSectionWidget } from '../../widgets/sections/loading-section/loading-section.widget';
import { NoDataSectionWidget } from '../../widgets/sections/no-data-section/no-data-section.widget';
import { SortControlWidget, SortFieldOption } from '../../widgets/sort-control/sort-control.widget';

const STATUS_LABEL_KEYS: Record<SeerrRequestStatus, TranslationKey> = {
  pending: 'requests.status.pending',
  approved: 'requests.status.approved',
  declined: 'requests.status.declined',
  processing: 'requests.status.processing',
  available: 'requests.status.available',
  failed: 'requests.status.failed',
  unknown: 'requests.status.unknown',
};

@Component({
  selector: 'app-requests-page',
  imports: [
    MatTooltip,
    MatInputModule,
    PageFilterWidget,
    SearchClearWidget,
    AppDatePipe,
    MatIcon,
    SortControlWidget,
    RouterLink,
    LoadingErrorSectionWidget,
    LoadingSectionWidget,
    NoDataSectionWidget,
  ],
  templateUrl: './requests.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './requests.page.scss',
})
export class RequestsPage implements OnInit, OnDestroy {
  private readonly live = inject(RequestLiveService);
  private unsubscribe?: () => void;
  protected readonly requestsService: RequestsService = inject(RequestsService);
  private readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly dialog: MatDialog = inject(MatDialog);
  private readonly snackBar: MatSnackBar = inject(MatSnackBar);
  private readonly runningActionState: WritableSignal<boolean> = signal<boolean>(false);

  /* I18n signals */
  protected readonly title: Signal<string> = computed((): string => this.i18n.t('requests.title'));
  protected readonly description: Signal<string> = computed((): string => this.i18n.t('requests.description'));
  protected readonly notConfiguredText: Signal<string> = computed((): string => this.i18n.t('requests.notConfigured'));
  protected readonly goToSettingsText: Signal<string> = computed((): string => this.i18n.t('requests.goToSettings'));
  protected readonly requestedByLabel: Signal<string> = computed((): string => this.i18n.t('requests.requestedBy'));
  protected readonly requestedAtLabel: Signal<string> = computed((): string => this.i18n.t('requests.requestedAt'));
  protected readonly seasonsLabel: Signal<string> = computed((): string => this.i18n.t('requests.seasons'));
  protected readonly statusHeadingLabel: Signal<string> = computed((): string => this.i18n.t('requests.status'));
  protected readonly previousLabel: Signal<string> = computed((): string => this.i18n.t('requests.previous'));
  protected readonly nextLabel: Signal<string> = computed((): string => this.i18n.t('requests.next'));
  protected readonly approveLabel: Signal<string> = computed((): string => this.i18n.t('requests.action.approve'));
  protected readonly declineLabel: Signal<string> = computed((): string => this.i18n.t('requests.action.decline'));
  protected readonly editLabel: Signal<string> = computed((): string => this.i18n.t('requests.action.edit'));
  protected readonly deleteLabel: Signal<string> = computed((): string => this.i18n.t('requests.action.delete'));
  protected readonly modifiedAtLabel = computed(() => this.i18n.t('requests.modifiedAt'));
  protected readonly runningAction: Signal<boolean> = computed((): boolean => this.runningActionState());

  /* State signals */
  protected readonly requests = this.requestsService.requests;
  protected readonly loading = this.requestsService.loading;
  protected readonly loadError = this.requestsService.loadError;
  protected readonly notConfigured = this.requestsService.notConfigured;
  protected readonly searchLabel = computed(() => this.i18n.t('requests.search'));
  protected readonly search = signal(this.requestsService.filters().search);
  private searchTimer?: ReturnType<typeof setTimeout>;
  protected readonly failedPosters = signal(new Set<string>());
  protected posterFailed(url: string): void {
    this.failedPosters.update((previous) => new Set(previous).add(url));
  }
  protected readonly sortOptions = computed<readonly SortFieldOption<RequestSortField>[]>(() => [
    { value: 'createdAt', label: this.requestedAtLabel() },
    { value: 'requestedBy', label: this.requestedByLabel() },
    { value: 'title', label: this.i18n.t('common.column.title') },
    { value: 'updatedAt', label: this.i18n.t('requests.lastModified') },
  ]);
  protected readonly filters = computed<FilterOption[]>(() => {
    const current = this.requestsService.filters();
    const names = new Set([...this.requestsService.requesters(), ...current.requesters]);
    return [
      {
        id: 'statuses',
        label: this.i18n.t('requests.filter.status'),
        type: FilterOptionType.MULTISELECT,
        options: (Object.keys(STATUS_LABEL_KEYS) as SeerrRequestStatus[]).map((value) => ({ value, label: this.statusLabel(value) })),
        selectedValues: current.statuses,
        onChanged: (statuses) =>
          void this.requestsService.setFiltersAsync({ statuses: statuses.includes(DEFAULT_FILTER_ALL) ? [] : statuses }),
      },
      {
        id: 'requesters',
        label: this.requestedByLabel(),
        type: FilterOptionType.MULTISELECT,
        options: [...names].map((value) => ({ value, label: value })),
        selectedValues: current.requesters,
        onChanged: (requesters) =>
          void this.requestsService.setFiltersAsync({ requesters: requesters.includes(DEFAULT_FILTER_ALL) ? [] : requesters }),
      },
      {
        id: 'requested',
        label: this.requestedAtLabel(),
        type: FilterOptionType.DATE_TIME_RANGE,
        ...current.requested,
        onChanged: (requested) => void this.requestsService.setFiltersAsync({ requested }),
      },
      {
        id: 'modified',
        label: this.modifiedAtLabel(),
        type: FilterOptionType.DATE_TIME_RANGE,
        ...current.modified,
        onChanged: (modified) => void this.requestsService.setFiltersAsync({ modified }),
      },
      {
        id: 'mediaType',
        label: this.i18n.t('requests.filter.mediaType'),
        type: FilterOptionType.SELECT,
        validateRestoredValue: true,
        options: [
          { value: null, label: this.i18n.t('requests.filter.all') },
          { value: 'movie', label: this.i18n.t('requests.type.movie') },
          { value: 'tv', label: this.i18n.t('requests.type.tv') },
        ],
        selectedValue: current.mediaType,
        onChanged: (mediaType) => void this.requestsService.setFiltersAsync({ mediaType }),
      },
    ];
  });
  protected readonly isFiltered = computed(() => {
    const f = this.requestsService.filters();
    return !!(
      f.search.trim() ||
      f.statuses.length ||
      f.requesters.length ||
      f.mediaType ||
      f.requested.startDate ||
      f.requested.endDate ||
      f.modified.startDate ||
      f.modified.endDate
    );
  });
  protected readonly totalPages: Signal<number> = computed((): number =>
    Math.max(1, Math.ceil(this.requestsService.pageableTotal() / Math.max(1, this.requestsService.limit()))),
  );
  protected readonly paginationLimit: Signal<string | null> = computed((): string | null => {
    const size = this.requestsService.filteredWindowSize();
    if (size !== null) return this.i18n.t('requests.filteredLimit', { count: String(size) });
    const total = this.requestsService.total();
    const count = this.requestsService.pageableTotal();
    return count < total ? this.i18n.t('requests.paginationLimit', { count: String(count), total: String(total) }) : null;
  });
  protected readonly canGoPrevious: Signal<boolean> = computed((): boolean => this.requestsService.page() > 1);
  protected readonly canGoNext: Signal<boolean> = computed((): boolean => this.requestsService.page() < this.totalPages());
  protected readonly paginationInfo: Signal<string> = computed((): string =>
    this.i18n.t('requests.paginationInfo', {
      page: String(this.requestsService.page()),
      totalPages: String(this.totalPages()),
    }),
  );

  ngOnInit(): void {
    this.unsubscribe = this.live.subscribe(() => this.requestsService.loadAsync('background'));
    void this.requestsService.loadAsync();
    void this.live.reconcile();
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
    this.unsubscribe?.();
  }

  protected updateSearch(search: string): void {
    this.search.set(search);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.requestsService.setFiltersAsync({ search }), 250);
  }

  protected moveRequestFocus(event: Event, direction: -1 | 1): void {
    event.preventDefault();
    const item = event.currentTarget as HTMLLIElement;
    const target = direction === 1 ? item.nextElementSibling : item.previousElementSibling;
    if (target instanceof HTMLLIElement) target.focus();
  }

  protected previousPage(): void {
    void this.requestsService.setPageAsync(this.requestsService.page() - 1);
  }

  protected nextPage(): void {
    void this.requestsService.setPageAsync(this.requestsService.page() + 1);
  }

  protected async approveAsync(request: SeerrRequest): Promise<void> {
    await this.runActionAsync(
      async (): Promise<void> => await this.requestsService.approveAsync(Number(request.id)),
      'requests.action.approveSuccess',
    );
  }

  protected async declineWithDialogAsync(request: SeerrRequest): Promise<void> {
    const reason: string | undefined = await firstValueFrom(
      this.dialog.open(RequestDeclineDialogWidget, { data: { title: request.title }, width: '480px', maxWidth: '95vw' }).afterClosed(),
    );

    if (reason === undefined) {
      return;
    }

    await this.runActionAsync(
      async (): Promise<void> => await this.requestsService.declineAsync(Number(request.id), reason),
      'requests.action.declineSuccess',
    );
  }

  protected async deleteWithDialogAsync(request: SeerrRequest): Promise<void> {
    const confirmed: boolean | undefined = await firstValueFrom(
      this.dialog.open(RequestDeleteDialogWidget, { data: { title: request.title }, width: '480px', maxWidth: '95vw' }).afterClosed(),
    );

    if (confirmed !== true) {
      return;
    }

    await this.runActionAsync(
      async (): Promise<void> => await this.requestsService.deleteAsync(Number(request.id)),
      'requests.action.deleteSuccess',
    );
  }

  protected async editWithDialogAsync(request: SeerrRequest): Promise<void> {
    let options: SeerrRequestEditOptions;
    try {
      options = await this.requestsService.loadEditOptionsAsync(Number(request.id));
    } catch (error: unknown) {
      openErrorToast(this.snackBar, this.requestsService.describeActionError(error));
      return;
    }

    const update: SeerrRequestUpdate | undefined = await firstValueFrom(
      this.dialog
        .open(RequestEditDialogWidget, {
          autoFocus: RequestEditDialogWidget.initialFocus(options),
          data: { title: request.title, options },
          width: '480px',
          maxWidth: '95vw',
        })
        .afterClosed(),
    );

    if (update === undefined) {
      return;
    }

    // Saving is not a plain edit: like in Seerr the adjusted request is approved right away.
    await this.runActionAsync(async (): Promise<void> => {
      await this.requestsService.updateAsync(Number(request.id), update);
      await this.requestsService.approveAsync(Number(request.id));
    }, 'requests.action.approveSuccess');
  }

  private async runActionAsync(action: () => Promise<void>, successKey: TranslationKey): Promise<void> {
    if (this.runningActionState()) {
      return;
    }

    this.runningActionState.set(true);
    try {
      await action();
      openSuccessToast(this.snackBar, this.i18n.t(successKey));
      await this.requestsService.loadAsync();
    } catch (error: unknown) {
      openErrorToast(this.snackBar, this.requestsService.describeActionError(error));
    } finally {
      this.runningActionState.set(false);
    }
  }

  protected statusLabel(status: SeerrRequestStatus): string {
    return this.i18n.t(STATUS_LABEL_KEYS[status]);
  }

  protected typeLabel(type: SeerrRequestType | null): string | null {
    if (type === null) {
      return null;
    }

    return this.i18n.t(type === 'movie' ? 'requests.type.movie' : 'requests.type.tv');
  }

  protected typeIcon(type: SeerrRequestType | null): string {
    if (type === 'movie') {
      return 'movie';
    }

    return type === 'tv' ? 'tv' : 'help';
  }

  // Season 0 carries the specials and is labeled like in the Sonarr dialogs.
  protected seasonLabel(season: number): string {
    return season === 0 ? this.i18n.t('filter.episodeSpecial') : String(season);
  }

  protected posterUrl(request: SeerrRequest): string | null {
    const posterPath: string | null = request.posterPath;
    if (!posterPath || this.failedPosters().has(posterPath)) {
      return null;
    }

    // This app's poster cache endpoint and absolute urls render directly; other relative paths
    // belong to a foreign base url and keep the placeholder icon instead.
    if (posterPath.startsWith('/api/') || posterPath.startsWith('http://') || posterPath.startsWith('https://')) {
      return posterPath;
    }

    return null;
  }
}
