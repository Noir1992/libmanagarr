import { FilterOptionType } from '../../enums/filter-option-type';
import { DEFAULT_FILTER_ALL } from '../../interfaces/filter-option';
import { initialRequestFilters, RequestFilters } from '../../interfaces/requests/request-filters';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { HttpErrorResponse } from '@angular/common/http';
import type { MockInstance } from 'vitest';
import { userEvent } from 'vitest/browser';
import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { LibrarySortDirection } from '../../enums/library-sort-direction';
import { RequestSortField, SeerrRequest } from '../../interfaces/requests/seerr-request';
import { SeerrRequestEditOptions } from '../../interfaces/requests/seerr-request-edit-options';
import { SeerrRequestUpdate } from '../../interfaces/requests/seerr-request-update';
import { RequestsService } from '../../services/requests.service';
import { RequestLiveService } from '../../services/request-live.service';
import { RequestDeclineDialogWidget } from '../../widgets/request-decline-dialog/request-decline-dialog.widget';
import { RequestDeleteDialogWidget } from '../../widgets/request-delete-dialog/request-delete-dialog.widget';
import { RequestEditDialogWidget } from '../../widgets/request-edit-dialog/request-edit-dialog.widget';
import { RequestsPage } from './requests.page';

type RequestsServiceStub = Pick<
  RequestsService,
  | 'requests'
  | 'total'
  | 'filteredWindowSize'
  | 'pageableTotal'
  | 'page'
  | 'limit'
  | 'sortField'
  | 'sortDirection'
  | 'setSortAsync'
  | 'filters'
  | 'requesters'
  | 'loading'
  | 'loadError'
  | 'notConfigured'
  | 'loadAsync'
  | 'setFiltersAsync'
  | 'setPageAsync'
  | 'approveAsync'
  | 'declineAsync'
  | 'deleteAsync'
  | 'updateAsync'
  | 'loadEditOptionsAsync'
  | 'describeActionError'
>;

const movieOptions: SeerrRequestEditOptions = {
  qualityProfiles: [{ id: 15, name: 'Standard' }],
  rootFolders: ['/media/videos/movies'],
  seasons: [],
  profileId: 15,
  rootFolder: '/media/videos/movies',
};

function createRequest(overrides: Partial<SeerrRequest> = {}): SeerrRequest {
  return {
    id: '1',
    status: 'pending',
    is4kRequest: false,
    type: 'movie',
    requestedBy: 'alice',
    requestedAt: '2026-10-01T12:30:00.000Z',
    modifiedAt: null,
    title: 'Sample Movie',
    posterPath: 'https://seerr.example/posters/sample.jpg',
    year: 2011,
    seasons: null,
    ...overrides,
  };
}

describe('RequestsPage', () => {
  let fixture: ComponentFixture<RequestsPage>;
  let stub: RequestsServiceStub & {
    requests: WritableSignal<readonly SeerrRequest[]>;
    total: WritableSignal<number>;
    filteredWindowSize: WritableSignal<number | null>;
    pageableTotal: WritableSignal<number>;
    page: WritableSignal<number>;
    limit: WritableSignal<number>;
    filters: WritableSignal<RequestFilters>;
    loading: WritableSignal<boolean>;
    loadError: WritableSignal<string | null>;
    notConfigured: WritableSignal<boolean>;
    approveAsync: MockInstance<(requestId: number) => Promise<void>>;
    loadEditOptionsAsync: MockInstance<(requestId: number) => Promise<SeerrRequestEditOptions>>;
    describeActionError: MockInstance<(error: unknown) => string>;
  };
  let dialog: Record<'open', MockInstance>;
  let snackBar: Record<'openFromComponent', MockInstance>;

  const toastData = (): { type: string; message: string } => {
    const config: { data: { type: string; message: string } } = snackBar.openFromComponent.mock.lastCall![1] as {
      data: { type: string; message: string };
    };
    return config.data;
  };

  afterEach(() => localStorage.removeItem('filters:requests'));

  beforeEach(async () => {
    stub = {
      requests: signal<readonly SeerrRequest[]>([]),
      total: signal<number>(0),
      filteredWindowSize: signal<number | null>(null),
      pageableTotal: signal<number>(0),
      page: signal<number>(1),
      limit: signal<number>(20),
      sortField: signal<RequestSortField>('createdAt'),
      sortDirection: signal(LibrarySortDirection.DESCENDING),
      setSortAsync: vi.fn().mockResolvedValue(undefined),
      filters: signal(initialRequestFilters([])),
      requesters: signal(['Alice']),
      loading: signal<boolean>(false),
      loadError: signal<string | null>(null),
      notConfigured: signal<boolean>(false),
      loadAsync: vi.fn().mockResolvedValue(undefined),
      setFiltersAsync: vi.fn().mockResolvedValue(undefined),
      setPageAsync: vi.fn().mockResolvedValue(undefined),
      approveAsync: vi.fn().mockResolvedValue(undefined),
      declineAsync: vi.fn().mockResolvedValue(undefined),
      deleteAsync: vi.fn().mockResolvedValue(undefined),
      updateAsync: vi.fn().mockResolvedValue(undefined),
      loadEditOptionsAsync: vi.fn().mockResolvedValue({
        qualityProfiles: [],
        rootFolders: [],
        seasons: [],
        profileId: null,
        rootFolder: null,
      } satisfies SeerrRequestEditOptions),
      describeActionError: vi.fn().mockReturnValue('The request could not be updated.'),
    };

    dialog = {
      open: vi.fn<MatDialog['open']>(),
    };
    dialog.open.mockReturnValue({ afterClosed: () => of(undefined) } as never);
    snackBar = {
      openFromComponent: vi.fn<MatSnackBar['openFromComponent']>(),
    };

    await TestBed.configureTestingModule({
      imports: [RequestsPage],
      providers: [
        provideRouter([]),
        { provide: RequestLiveService, useValue: { subscribe: () => () => undefined, reconcile: async () => undefined } },
        { provide: RequestsService, useValue: stub },
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RequestsPage);
  });

  it('loads the first page on init', () => {
    fixture.detectChanges();

    expect(stub.loadAsync).toHaveBeenCalled();
  });

  it('moves between requests without activating an action and tabs into the focused request', async () => {
    stub.requests.set([createRequest({ posterPath: null }), createRequest({ id: '2', status: 'approved', posterPath: null })]);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const items = root.querySelectorAll<HTMLElement>('.requests-list-item');
    const firstAction = (item: HTMLElement) => Array.from(item.querySelectorAll('button')).find((button) => button.checkVisibility())!;
    firstAction(items[0]).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);
    expect(getComputedStyle(items[1]).outlineWidth).toBe('2px');
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(firstAction(items[1]));
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(items[0]);
    expect(stub.approveAsync).not.toHaveBeenCalled();
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('renders request rows with title, type, status, requester and absolute poster urls', () => {
    stub.requests.set([
      createRequest(),
      createRequest({
        id: '2',
        status: 'approved',
        is4kRequest: true,
        type: 'tv',
        title: 'Sample Series',
        posterPath: '/covers/relative.jpg',
        year: null,
      }),
    ]);
    fixture.detectChanges();

    const rows: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll('.requests-list-item');
    expect(rows).toHaveLength(2);

    const firstRow: Element = rows[0];
    expect(firstRow.querySelector('.requests-item-title')?.textContent?.trim()).toBe('Sample Movie');
    expect(firstRow.querySelector('.requests-item-year')?.textContent?.trim()).toBe('(2011)');
    expect(firstRow.querySelector('.requests-item-title-row .requests-item-type')?.textContent?.trim()).toBe('Movie');
    expect(firstRow.querySelector('.requests-item-title-row .requests-item-type')?.getAttribute('data-type')).toBe('movie');
    expect(firstRow.querySelector('.requests-status-badge')?.textContent?.trim()).toBe('Pending');
    expect(firstRow.querySelector('.requests-item-requester')?.textContent).toContain('alice');
    expect(firstRow.querySelector('.requests-item-date')?.textContent?.trim()).toContain('Requested:');
    expect(firstRow.querySelector('img.requests-poster-image')?.getAttribute('src')).toBe('https://seerr.example/posters/sample.jpg');

    const secondRow: Element = rows[1];
    expect(secondRow.querySelector('.requests-item-title')?.textContent?.trim()).toBe('Sample Series');
    expect(secondRow.querySelector('.requests-item-title-row .requests-item-type')?.textContent?.trim()).toBe('Series');
    expect(secondRow.querySelector('.requests-item-title-row .requests-item-type')?.getAttribute('data-type')).toBe('tv');
    expect(secondRow.querySelector('.requests-status-badge')?.getAttribute('data-status')).toBe('approved');
    expect(secondRow.querySelector('.requests-item-4k-badge')).not.toBeNull();
    // Seerr-relative poster paths cannot be rendered and fall back to the type icon.
    expect(secondRow.querySelector('img.requests-poster-image')).toBeNull();
    expect(secondRow.querySelector('.requests-poster mat-icon')).not.toBeNull();
  });

  it('renders a bubble per requested season and labels season 0 as specials', () => {
    stub.requests.set([
      createRequest({ id: '2', type: 'tv', title: 'Sample Series', seasons: [0, 1, 2] }),
      createRequest({ id: '3', type: 'tv', title: 'Other Series', seasons: [3] }),
      createRequest(),
    ]);
    fixture.detectChanges();

    const rows: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll('.requests-list-item');

    expect(rows[0].querySelector('.requests-item-seasons-label')?.textContent?.trim()).toBe('Seasons:');
    const seasons: NodeListOf<Element> = rows[0].querySelectorAll('.requests-item-season');
    expect(Array.from(seasons).map((season: Element): string => season.textContent?.trim() ?? '')).toEqual(['Specials', '1', '2']);
    expect(rows[1].querySelector('.requests-item-season')?.textContent?.trim()).toBe('3');
    // Movie requests carry no seasons and must not render the row at all.
    expect(rows[2].querySelector('.requests-item-seasons')).toBeNull();
  });

  it('renders the status between the seasons and the requester with its own label', () => {
    stub.requests.set([createRequest({ type: 'tv', seasons: [1, 2] })]);
    fixture.detectChanges();

    const summary: Element | null = (fixture.nativeElement as HTMLElement).querySelector('.requests-item-summary');
    const children: string[] = Array.from(summary?.children ?? []).map((child: Element): string => child.className);
    expect(children).toEqual(['requests-item-seasons', 'requests-item-status', 'requests-item-meta', 'requests-item-date']);
    expect(summary?.querySelector('.requests-item-status-label')?.textContent?.trim()).toBe('Status:');
    expect(summary?.querySelector('.requests-item-status .requests-status-badge')).not.toBeNull();
  });

  it('renders the poster from this app cache endpoint paths', () => {
    stub.requests.set([createRequest({ posterPath: '/api/requests/movie/poster/383498' })]);
    fixture.detectChanges();

    const img: Element | null = (fixture.nativeElement as HTMLElement).querySelector('img.requests-poster-image');
    expect(img?.getAttribute('src')).toBe('/api/requests/movie/poster/383498');
  });

  it('shows the loading section while requests are loading', () => {
    stub.loading.set(true);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('app-loading-section')).not.toBeNull();
    expect((fixture.nativeElement as HTMLElement).querySelector('.requests-list')).toBeNull();
  });

  it('shows the load error section with the service error message', () => {
    stub.loadError.set('Seerr is not reachable.');
    fixture.detectChanges();

    const errorSection: Element | null = (fixture.nativeElement as HTMLElement).querySelector('app-loading-error-section');
    expect(errorSection).not.toBeNull();
    expect(fixture.componentInstance['requestsService'].loadError()).toBe('Seerr is not reachable.');
  });

  it('shows the not-configured hint instead of the list', () => {
    stub.notConfigured.set(true);
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.requests-not-configured-state')).not.toBeNull();
    expect(element.querySelector('app-page-filter')).toBeNull();
    expect(element.querySelector('.requests-list')).toBeNull();
  });

  it('shows the empty state filtered when a status filter is active', () => {
    stub.filters.set(initialRequestFilters(['pending']));
    fixture.detectChanges();

    const noDataSection: Element | null = (fixture.nativeElement as HTMLElement).querySelector('app-no-data-section');
    expect(noDataSection).not.toBeNull();
    expect(fixture.componentInstance['isFiltered']()).toBe(true);
  });

  it('can clear the pending filter and warns about limited results even for an empty page', () => {
    stub.filteredWindowSize.set(1000);
    stub.filters.set(initialRequestFilters(['pending']));
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.requests-pagination-limit')?.textContent).toContain('1000');
    element.querySelector<HTMLButtonElement>('button[aria-label="Remove filter “Request Status”"]')!.click();
    expect(stub.setFiltersAsync).toHaveBeenCalledWith({ statuses: [] });
    expect(JSON.parse(localStorage.getItem('filters:requests')!)).toMatchObject({
      statuses: [],
      requesters: [],
      requested: { startDate: null, endDate: null },
      modified: { startDate: null, endDate: null },
      mediaType: null,
    });
    element.querySelector<HTMLButtonElement>('.filter-toggle-button')!.click();
    fixture.detectChanges();
    expect(element.querySelectorAll('.filter-editor app-multiselect')).toHaveLength(2);
  });

  it('applies each filter and treats the select-all option as unrestricted', () => {
    const range = { startDate: new Date(0), endDate: null };
    const filters = fixture.componentInstance['filters']();
    const [statuses, requesters] = filters.filter((filter) => filter.type === FilterOptionType.MULTISELECT);
    const [requested, modified] = filters.filter((filter) => filter.type === FilterOptionType.DATE_TIME_RANGE);
    const mediaType = filters.find((filter) => filter.type === FilterOptionType.SELECT)!;
    statuses.onChanged(['approved', 'declined']);
    expect(stub.setFiltersAsync).toHaveBeenLastCalledWith({ statuses: ['approved', 'declined'] });
    statuses.onChanged([DEFAULT_FILTER_ALL]);
    expect(stub.setFiltersAsync).toHaveBeenLastCalledWith({ statuses: [] });
    requesters.onChanged(['Alice']);
    expect(stub.setFiltersAsync).toHaveBeenLastCalledWith({ requesters: ['Alice'] });
    requesters.onChanged([DEFAULT_FILTER_ALL]);
    expect(stub.setFiltersAsync).toHaveBeenLastCalledWith({ requesters: [] });
    requested.onChanged(range);
    expect(stub.setFiltersAsync).toHaveBeenLastCalledWith({ requested: range });
    modified.onChanged(range);
    expect(stub.setFiltersAsync).toHaveBeenLastCalledWith({ modified: range });
    mediaType.onChanged('tv');
    expect(stub.setFiltersAsync).toHaveBeenLastCalledWith({ mediaType: 'tv' });
  });

  it('exposes all five filters and searches after typing', async () => {
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('app-page-filter')).not.toBeNull();
    const filters = fixture.componentInstance['filters']();
    expect(filters.map((f) => f.id)).toEqual(['statuses', 'requesters', 'requested', 'modified', 'mediaType']);
    const input = element.querySelector<HTMLInputElement>('input[type=search]')!;
    input.value = 'Dune';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(stub.setFiltersAsync).toHaveBeenCalledWith({ search: 'Dune' }));
  });

  it('replaces a broken poster with its media icon', () => {
    stub.requests.set([createRequest({ posterPath: '/api/requests/movie/poster/1559487' })]);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(element.querySelector('.requests-poster img')).toBeNull();
    expect(element.querySelector('.requests-poster mat-icon')).not.toBeNull();
  });

  it('pages forward and backward through the results', () => {
    stub.requests.set([createRequest()]);
    stub.total.set(60);
    stub.pageableTotal.set(60);
    stub.page.set(2);
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement as HTMLElement;
    const previousButton: HTMLButtonElement = element.querySelector('.requests-pagination-button:not(:last-child)')!;
    const nextButton: HTMLButtonElement = element.querySelectorAll('.requests-pagination-button')[1] as HTMLButtonElement;

    expect(previousButton.getAttribute('aria-label')).toBe('Previous');
    expect(nextButton.getAttribute('aria-label')).toBe('Next');
    expect(previousButton.textContent?.trim()).toBe('chevron_left');
    expect(nextButton.textContent?.trim()).toBe('chevron_right');
    expect(previousButton.disabled).toBe(false);
    expect(nextButton.disabled).toBe(false);
    expect(element.querySelector('.requests-pagination-info')?.textContent?.trim()).toBe('Page 2 of 3');

    expect(element.querySelector('.requests-pagination-limit')).toBeNull();
    nextButton.click();
    expect(stub.setPageAsync).toHaveBeenCalledWith(3);

    previousButton.click();
    expect(stub.setPageAsync).toHaveBeenCalledWith(1);
  });

  it('shows the match count and stops at the last reachable page when results are capped', () => {
    stub.requests.set([createRequest()]);
    stub.total.set(1200);
    stub.pageableTotal.set(1000);
    stub.page.set(50);
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const buttons = element.querySelectorAll<HTMLButtonElement>('.requests-pagination-button');
    expect(buttons[1].disabled).toBe(true);
    expect(element.querySelector('.requests-pagination-info')?.textContent?.trim()).toBe('Page 50 of 50');
    expect(element.querySelector('.requests-pagination-limit')?.textContent?.trim()).toBe('Only 1000 of 1200 requests can be displayed.');
  });

  it('disables pagination buttons at the first and last page', () => {
    stub.requests.set([createRequest()]);
    stub.total.set(20);
    stub.pageableTotal.set(20);
    stub.page.set(1);
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement as HTMLElement;
    const buttons: NodeListOf<HTMLButtonElement> = element.querySelectorAll('.requests-pagination-button');
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(true);
    expect(element.querySelector('.requests-pagination-info')?.textContent?.trim()).toBe('Page 1 of 1');
  });

  it('only allows deleting non-pending requests', () => {
    stub.requests.set([
      createRequest(),
      createRequest({ id: '2', status: 'approved', type: 'tv' }),
      createRequest({ id: '3', status: 'declined' }),
      createRequest({ id: '4', status: 'unknown', type: null }),
    ]);
    fixture.detectChanges();

    const rows: NodeListOf<Element> = (fixture.nativeElement as HTMLElement).querySelectorAll('.requests-list-item');

    expect(rows[0].querySelector('.requests-action-approve')).not.toBeNull();
    expect(rows[0].querySelector('.requests-action-decline')).not.toBeNull();
    expect(rows[0].querySelector('.requests-action-edit')).not.toBeNull();
    expect(rows[0].querySelector('.requests-action-delete')).toBeNull();

    expect(rows[1].querySelector('.requests-action-approve')).toBeNull();
    expect(rows[1].querySelector('.requests-action-decline')).toBeNull();
    // Approved rows are configured already, so editing is pending-only.
    expect(rows[1].querySelector('.requests-action-edit')).toBeNull();
    expect(rows[1].querySelector('.requests-action-delete')).not.toBeNull();

    expect(rows[2].querySelector('.requests-action-approve')).toBeNull();
    expect(rows[2].querySelector('.requests-action-edit')).toBeNull();
    expect(rows[2].querySelector('.requests-action-delete')).not.toBeNull();

    expect(rows[3].querySelectorAll('.requests-action-button')).toHaveLength(1);
  });

  it('shows the modification date below the request date only when present', () => {
    stub.requests.set([createRequest(), createRequest({ id: '2', modifiedAt: '2026-10-03T10:30:00Z' })]);
    fixture.detectChanges();
    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll('.requests-list-item');
    expect(rows[0].querySelectorAll('.requests-item-date')).toHaveLength(1);
    const dates = rows[1].querySelectorAll('.requests-item-date');
    expect(dates[0].textContent).toContain('Requested:');
    expect(dates[1].textContent).toContain('Modified:');
  });

  it('offers the request sort fields in the library menu and switches to title', async () => {
    fixture.detectChanges();
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await menu.open();
    const items = await menu.getItems();
    expect(await Promise.all(items.map((item) => item.getText()))).toEqual([
      'Requestedarrow_downward',
      'Requested by',
      'Title',
      'Last modified',
    ]);
    await items[2].click();
    expect(stub.setSortAsync).toHaveBeenCalledWith('title');
  });

  it('approves the request, reloads and shows a success toast', async () => {
    const request: SeerrRequest = createRequest();
    stub.requests.set([request]);
    fixture.detectChanges();

    await fixture.componentInstance['approveAsync'](request);

    expect(stub.approveAsync).toHaveBeenCalledExactlyOnceWith(1);
    expect(stub.loadAsync).toHaveBeenCalledTimes(2);
    expect(toastData()).toEqual({ type: 'success', message: 'Request approved.' });
  });

  it('reports the described problem and skips the reload when the approval fails', async () => {
    const request: SeerrRequest = createRequest();
    stub.approveAsync.mockRejectedValue(new HttpErrorResponse({ status: 404, error: { detail: 'Request not found.' } }));
    stub.describeActionError.mockReturnValue('Request not found.');
    stub.requests.set([request]);
    fixture.detectChanges();

    await fixture.componentInstance['approveAsync'](request);

    expect(stub.loadAsync).toHaveBeenCalledTimes(1);
    expect(toastData()).toEqual({ type: 'error', message: 'Request not found.' });
  });

  it('declines with the reason from the dialog', async () => {
    const request: SeerrRequest = createRequest();
    dialog.open.mockReturnValue({ afterClosed: () => of('not now') } as never);

    await fixture.componentInstance['declineWithDialogAsync'](request);

    expect(dialog.open).toHaveBeenCalledWith(RequestDeclineDialogWidget, expect.objectContaining({ data: { title: 'Sample Movie' } }));
    expect(stub.declineAsync).toHaveBeenCalledExactlyOnceWith(1, 'not now');
    expect(toastData()).toEqual({ type: 'success', message: 'Request declined.' });
  });

  it('does nothing when the decline dialog is cancelled', async () => {
    await fixture.componentInstance['declineWithDialogAsync'](createRequest());

    expect(stub.declineAsync).not.toHaveBeenCalled();
    expect(snackBar.openFromComponent).not.toHaveBeenCalled();
  });

  it('deletes after the confirmation dialog resolves with true', async () => {
    const request: SeerrRequest = createRequest({ status: 'declined' });
    dialog.open.mockReturnValue({ afterClosed: () => of(true) } as never);

    await fixture.componentInstance['deleteWithDialogAsync'](request);

    expect(dialog.open).toHaveBeenCalledWith(RequestDeleteDialogWidget, expect.objectContaining({ data: { title: 'Sample Movie' } }));
    expect(stub.deleteAsync).toHaveBeenCalledExactlyOnceWith(1);
    expect(toastData()).toEqual({ type: 'success', message: 'Request deleted.' });
  });

  it('keeps the request when the delete dialog is cancelled', async () => {
    dialog.open.mockReturnValue({ afterClosed: () => of(false) } as never);

    await fixture.componentInstance['deleteWithDialogAsync'](createRequest({ status: 'declined' }));

    expect(stub.deleteAsync).not.toHaveBeenCalled();
  });

  it('saves the freshly loaded edits and approves the request right away', async () => {
    const request: SeerrRequest = createRequest();
    const update: SeerrRequestUpdate = { profileId: 16, rootFolder: '/media/videos/movies' };
    stub.loadEditOptionsAsync.mockResolvedValue(movieOptions);
    dialog.open.mockReturnValue({ afterClosed: () => of(update) } as never);

    await fixture.componentInstance['editWithDialogAsync'](request);

    expect(stub.loadEditOptionsAsync).toHaveBeenCalledExactlyOnceWith(1);
    expect(dialog.open).toHaveBeenCalledWith(
      RequestEditDialogWidget,
      expect.objectContaining({ data: { title: 'Sample Movie', options: movieOptions } }),
    );
    expect(stub.updateAsync).toHaveBeenCalledExactlyOnceWith(1, update);
    expect(stub.approveAsync).toHaveBeenCalledExactlyOnceWith(1);
    expect(toastData()).toEqual({ type: 'success', message: 'Request approved.' });
  });

  it('shows a toast and skips the dialog when the edit options cannot be loaded', async () => {
    stub.loadEditOptionsAsync.mockRejectedValue(new HttpErrorResponse({ status: 502, error: { title: 'Seerr is not reachable.' } }));
    stub.describeActionError.mockReturnValue('Seerr is not reachable.');

    await fixture.componentInstance['editWithDialogAsync'](createRequest());

    expect(dialog.open).not.toHaveBeenCalled();
    expect(stub.updateAsync).not.toHaveBeenCalled();
    expect(toastData()).toEqual({ type: 'error', message: 'Seerr is not reachable.' });
  });

  it('ignores further actions while one action runs', async () => {
    const request: SeerrRequest = createRequest();
    let release: () => void = (): void => undefined;
    stub.approveAsync.mockImplementation(
      () =>
        new Promise<void>((resolve: () => void): void => {
          release = resolve;
        }),
    );

    const first: Promise<void> = fixture.componentInstance['approveAsync'](request);
    const second: Promise<void> = fixture.componentInstance['approveAsync'](createRequest({ id: '2' }));
    await second;

    expect(stub.approveAsync).toHaveBeenCalledTimes(1);

    release();
    await first;
    expect(stub.approveAsync).toHaveBeenCalledTimes(1);
  });
});
