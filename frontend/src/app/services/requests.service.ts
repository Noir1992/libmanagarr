import { DEFAULT_FILTER_ALL } from '../interfaces/filter-option';
import { initialRequestFilters, RequestFilters, RequestRange } from '../interfaces/requests/request-filters';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { computed, inject, Injectable, Signal, signal, WritableSignal } from '@angular/core';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';
import { LibrarySortDirection } from '../enums/library-sort-direction';
import { RequestSortField, SeerrRequest } from '../interfaces/requests/seerr-request';
import { SeerrRequestEditOptions } from '../interfaces/requests/seerr-request-edit-options';
import { SeerrRequestUpdate } from '../interfaces/requests/seerr-request-update';
import { SeerrRequestsResponse } from '../interfaces/requests/seerr-requests-response';
import { AppI18nService } from './app-i18n.service';
import { TranslationKey } from './i18n/_i18n-key';

const DEFAULT_PAGE: number = 1;
const DEFAULT_LIMIT: number = 20;
const NOT_CONFIGURED_PROBLEM_CODE: string = 'seerr-not-configured';
const STATUS_STORAGE_KEY = 'requests:status';
const FILTERS = new Set(['pending', 'approved', 'processing', 'available', 'failed', 'declined', 'unknown']);

function selection(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return undefined;
  return value.includes(DEFAULT_FILTER_ALL) ? [] : value;
}

type StoredRange = Record<keyof RequestRange, string | null>;
type StoredFilters = Partial<
  Pick<RequestFilters, 'statuses' | 'requesters' | 'mediaType'> & { requested: StoredRange; modified: StoredRange }
>;

function restoreRange(range?: StoredRange): RequestRange {
  const date = (value: unknown): Date | null => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value) : null);
  return { startDate: date(range?.startDate), endDate: date(range?.endDate) };
}

// PageFilterWidget persists changes. Restore its values before the first API call.
function readRequestFilters(): RequestFilters {
  const filters = initialRequestFilters(['pending']);
  try {
    const stored: StoredFilters = JSON.parse(globalThis.localStorage.getItem('filters:requests') ?? '{}') ?? {};
    const legacy = globalThis.localStorage.getItem(STATUS_STORAGE_KEY);
    const statuses = selection(stored.statuses) ?? (legacy === 'all' ? [] : legacy?.split(','));
    if (statuses?.every((status) => FILTERS.has(status))) filters.statuses = statuses;
    filters.requesters = selection(stored.requesters) ?? [];
    filters.requested = restoreRange(stored.requested);
    filters.modified = restoreRange(stored.modified);
    if (stored.mediaType === 'movie' || stored.mediaType === 'tv') filters.mediaType = stored.mediaType;
  } catch {
    // Invalid JSON or unavailable storage leaves the defaults in place.
  }
  return filters;
}

@Injectable({ providedIn: 'root' })
export class RequestsService {
  private readonly http: HttpClient = inject(HttpClient);
  private readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly apiUrl: string = '/api/requests/';
  private readonly requestsState: WritableSignal<readonly SeerrRequest[]> = signal<readonly SeerrRequest[]>([]);
  private readonly pageableTotalState: WritableSignal<number> = signal<number>(0);
  private readonly totalState: WritableSignal<number> = signal<number>(0);
  private readonly pageState: WritableSignal<number> = signal<number>(DEFAULT_PAGE);
  private readonly limitState: WritableSignal<number> = signal<number>(DEFAULT_LIMIT);
  private readonly filterState = signal(readRequestFilters());
  private readonly filteredWindowSizeState = signal<number | null>(null);
  readonly filteredWindowSize = this.filteredWindowSizeState.asReadonly();
  private readonly requesterState = signal<string[]>([]);
  private readonly cancelRead = new Subject<void>();
  private readVersion = 0;
  private readonly sortFieldState = signal<RequestSortField>('createdAt');
  private readonly sortDirectionState = signal(LibrarySortDirection.DESCENDING);
  private readonly loadingState: WritableSignal<boolean> = signal<boolean>(false);
  private readonly loadErrorState: WritableSignal<string | null> = signal<string | null>(null);
  private readonly notConfiguredState: WritableSignal<boolean> = signal<boolean>(false);
  readonly requests: Signal<readonly SeerrRequest[]> = computed((): readonly SeerrRequest[] => this.requestsState());
  readonly pageableTotal: Signal<number> = this.pageableTotalState.asReadonly();
  readonly total: Signal<number> = computed((): number => this.totalState());
  readonly page: Signal<number> = computed((): number => this.pageState());
  readonly limit: Signal<number> = computed((): number => this.limitState());
  readonly filters = this.filterState.asReadonly();
  readonly requesters = this.requesterState.asReadonly();
  readonly sortField = this.sortFieldState.asReadonly();
  readonly sortDirection = this.sortDirectionState.asReadonly();
  readonly loading: Signal<boolean> = computed((): boolean => this.loadingState());
  readonly loadError: Signal<string | null> = computed((): string | null => this.loadErrorState());
  readonly notConfigured: Signal<boolean> = computed((): boolean => this.notConfiguredState());

  async loadAsync(mode: 'foreground' | 'background' = 'foreground'): Promise<void> {
    const version = ++this.readVersion;
    // Stop obsolete searches before they resolve the remaining Seerr metadata.
    this.cancelRead.next();
    // Keep the focused request mounted when a live update refreshes the list.
    if (mode === 'foreground' || !this.requestsState().length) this.loadingState.set(true);
    this.loadErrorState.set(null);
    this.notConfiguredState.set(false);

    try {
      let params: HttpParams = new HttpParams()
        .set('page', this.pageState())
        .set('limit', this.limitState())
        .set('sortField', this.sortFieldState())
        .set('sortOrder', this.sortDirection() === LibrarySortDirection.ASCENDING ? 'asc' : 'desc');

      const filter = this.filters();
      params = params.set('includeRequesters', true);
      for (const status of filter.statuses) params = params.append('statuses', status);
      for (const name of filter.requesters) params = params.append('requesters', name);
      if (filter.mediaType) params = params.set('mediaType', filter.mediaType);
      if (filter.search.trim()) params = params.set('search', filter.search.trim());
      for (const key of ['requested', 'modified'] as const) {
        const { startDate, endDate } = filter[key];
        if (startDate) params = params.set(key + 'From', startDate.toISOString());
        if (endDate) params = params.set(key + 'To', endDate.toISOString());
      }

      const response: SeerrRequestsResponse = await firstValueFrom(
        this.http.get<SeerrRequestsResponse>(this.apiUrl, { params }).pipe(takeUntil(this.cancelRead)),
      );
      if (version !== this.readVersion) return;

      this.filteredWindowSizeState.set(response.filteredWindowSize ?? null);
      this.requesterState.set(response.requesters ?? []);
      this.requestsState.set(response.requests ?? []);
      this.totalState.set(response.total ?? 0);
      this.pageableTotalState.set(response.pageableTotal ?? response.total ?? 0);
      this.pageState.set(response.page ?? this.pageState());
      this.limitState.set(response.limit ?? this.limitState());
    } catch (error: unknown) {
      if (version !== this.readVersion) return;
      this.requestsState.set([]);
      this.totalState.set(0);
      this.pageableTotalState.set(0);

      if (this.isNotConfiguredError(error)) {
        this.notConfiguredState.set(true);
      } else {
        this.loadErrorState.set(this.readErrorMessage(error, 'requests.loadError'));
      }
    } finally {
      if (version === this.readVersion) this.loadingState.set(false);
    }
  }

  async setFiltersAsync(change: Partial<RequestFilters>): Promise<void> {
    this.filterState.update((current) => ({ ...current, ...change }));
    this.pageState.set(DEFAULT_PAGE);
    await this.loadAsync();
  }

  async setSortAsync(field: RequestSortField, direction: LibrarySortDirection = LibrarySortDirection.ASCENDING): Promise<void> {
    if (this.sortField() === field && this.sortDirection() === direction) return;

    this.sortFieldState.set(field);
    this.sortDirectionState.set(direction);
    this.pageState.set(DEFAULT_PAGE);
    await this.loadAsync();
  }

  async setPageAsync(page: number): Promise<void> {
    if (page < DEFAULT_PAGE) {
      return;
    }

    this.pageState.set(page);
    await this.loadAsync();
  }

  async loadEditOptionsAsync(requestId: number): Promise<SeerrRequestEditOptions> {
    return await firstValueFrom(this.http.get<SeerrRequestEditOptions>(`${this.apiUrl}${requestId}/edit-options`));
  }

  async approveAsync(requestId: number): Promise<void> {
    await firstValueFrom(this.http.post<void>(`${this.apiUrl}${requestId}/approve`, null));
  }

  async declineAsync(requestId: number, reason: string | null): Promise<void> {
    // Send JSON even when the optional reason is blank so the API matches the decline endpoint.
    await firstValueFrom(this.http.post<void>(`${this.apiUrl}${requestId}/decline`, { reason: reason?.trim() || null }));
  }

  async deleteAsync(requestId: number): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`${this.apiUrl}${requestId}`));
  }

  async updateAsync(requestId: number, update: SeerrRequestUpdate): Promise<void> {
    await firstValueFrom(this.http.put<void>(`${this.apiUrl}${requestId}`, update));
  }

  describeActionError(error: unknown): string {
    return this.readErrorMessage(error, 'requests.actionError');
  }

  private isNotConfiguredError(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse)) {
      return false;
    }

    const code: unknown = (error.error as { code?: unknown } | null)?.['code'];

    return code === NOT_CONFIGURED_PROBLEM_CODE || error.status === 503;
  }

  private readErrorMessage(error: unknown, fallbackKey: TranslationKey): string {
    const fallbackMessage: string = this.i18n.t(fallbackKey);

    if (error instanceof HttpErrorResponse) {
      const body: { detail?: unknown; title?: unknown } | null =
        error.error && typeof error.error === 'object' ? (error.error as { detail?: unknown; title?: unknown }) : null;
      const detail: string | null = typeof body?.detail === 'string' ? body.detail.trim() : null;
      if (detail !== null && detail.length > 0) {
        return detail;
      }

      const title: string | null = typeof body?.title === 'string' ? body.title.trim() : null;
      if (title !== null && title.length > 0) {
        return title;
      }
    }

    return fallbackMessage;
  }
}
