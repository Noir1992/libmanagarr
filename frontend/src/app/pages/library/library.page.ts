import { MatTooltip } from '@angular/material/tooltip';
import { MediaTitlesService } from '../../services/media-titles.service';
import { SymlinkLiveService } from '../../services/symlink-live.service';
import { DownloadActivityWidget } from '../../widgets/download-activity/download-activity.widget';
import { SearchClearWidget } from '../../widgets/search-clear/search-clear.widget';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  OnDestroy,
  OnInit,
  signal,
  untracked,
  Signal,
  WritableSignal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { openErrorToast } from '../../utils/feedback-toast-utils';
import { openMediaDialog } from '../../utils/open-media-dialog';
import { MatIconButton } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { Sort } from '@angular/material/sort';
import {
  catchError,
  defer,
  EMPTY,
  finalize,
  firstValueFrom,
  forkJoin,
  map,
  Observable,
  of,
  retry,
  Subject,
  Subscription,
  switchMap,
  takeUntil,
  timer,
  throwError,
} from 'rxjs';
import { AiredStatus } from '../../enums/aired-status';
import { MonitoredStatus } from '../../enums/monitored-status';
import { LibrarySortDirection } from '../../enums/library-sort-direction';
import { LibrarySortField } from '../../enums/library-sort-field';
import { DEFAULT_FILTER_ALL, FilterMultiSelectOption, FilterOption } from '../../interfaces/filter-option';
import { FilterOptionType } from '../../enums/filter-option-type';
import { MediaGridDetailTone, MediaGridItem } from '../../interfaces/general/media-grid-item';
import { TableColumnTemplateDefinition } from '../../interfaces/general/table-column-template';
import { LibraryFilterCounts, LibraryFilterValues } from '../../interfaces/library/library-filter-values';
import { LibraryRequestFilter } from '../../interfaces/library/library-request-filter';
import { LibraryStatus } from '../../interfaces/library/library-status';
import { RadarrLibraryBatchResponse, RadarrLibraryInstanceResult } from '../../interfaces/library/radarr-library-batch-response';
import { RadarrLibraryEntryResponse } from '../../interfaces/library/radarr-library-entry-response';
import { RadarrLibraryMovieTable } from '../../interfaces/library/radarr-library-movie-table';
import { RadarrLibraryTable } from '../../interfaces/library/radarr-library-table';
import { SonarrLibraryBatchResponse, SonarrLibraryInstanceResult } from '../../interfaces/library/sonarr-library-batch-response';
import { SonarrLibraryEntryResponse } from '../../interfaces/library/sonarr-library-entry-response';
import { SonarrLibraryEpisodeTable } from '../../interfaces/library/sonarr-library-episode-table';
import { SonarrLibrarySeasonTable } from '../../interfaces/library/sonarr-library-season-table';
import { SonarrLibrarySeriesTable } from '../../interfaces/library/sonarr-library-series-table';
import { SonarrLibraryTable } from '../../interfaces/library/sonarr-library-table';
import { ArrInstanceSettings } from '../../interfaces/settings/arr-instance-settings';
import { AppDatePipe } from '../../pipes/app-date.pipe';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { RadarrApiService } from '../../services/radarr-api.service';
import { SonarrApiService } from '../../services/sonarr-api.service';
import { normalizeBaseUrl } from '../../utils/base-utils';
import { airStatusLabel as translateAirStatus } from '../../utils/air-status-label.util';
import { episodeDetailData, movieDetailData } from '../../utils/media-detail-utils';
import { airStatusTone, fileStatusTone, libraryStatusTone, availabilityTone, scoreTone } from '../../utils/media-status-tone.util';
import { normalizeResolutionGroup, RESOLUTION_GROUPS } from '../../utils/resolution-statistics-utils';
import { dateRangeFilter, multiSelectFilterValues, numberRangeFilter, selectFilterValue } from '../../utils/filter-utils';
import { latestAirDate, LibrarySortKey, sortLibraryEntries } from '../../utils/library-sort-utils';
import { persistMatSort, restoreMatSort, sortByColumn, SortValue } from '../../utils/table-sort-utils';
import { buildTitleSortKey } from '../../utils/title-sort-key-utils';
import { MediaGridWidget } from '../../widgets/media-grid/media-grid.widget';
import { PageFilterWidget } from '../../widgets/page-filter/page-filter.widget';
import { RadarrTableWidget } from '../../widgets/radarr-table/radarr-table.widget';
import { SortControlWidget } from '../../widgets/sort-control/sort-control.widget';
import { LoadingErrorSectionWidget } from '../../widgets/sections/loading-error-section/loading-error-section.widget';
import { LoadingSectionWidget } from '../../widgets/sections/loading-section/loading-section.widget';
import { NoArrInstancesConfiguredSectionWidget } from '../../widgets/sections/no-arr-instances-configured-section/no-arr-instances-configured-section.widget';
import { NoDataSectionWidget } from '../../widgets/sections/no-data-section/no-data-section.widget';
import { SonarrTableWidget } from '../../widgets/sonarr-table/sonarr-table.widget';
import { TableColumnTemplateDirective } from '../../widgets/table-column-template.directive';

function columnKeys<T>(columns: readonly TableColumnTemplateDefinition<T>[]): string[] {
  return columns.map((column) => column.key);
}

// Missing dates trail instead of turning the comparison into NaN.
function dateSortValue(date: string | null | undefined): number | null {
  if (!date) {
    return null;
  }

  const time: number = new Date(date).getTime();
  return Number.isNaN(time) ? null : time;
}

@Component({
  selector: 'app-library-page',
  imports: [
    MatTooltip,
    SearchClearWidget,
    DownloadActivityWidget,
    MatIconButton,
    MatIconModule,
    MatInput,
    MediaGridWidget,
    SonarrTableWidget,
    RadarrTableWidget,
    PageFilterWidget,
    SortControlWidget,
    TableColumnTemplateDirective,
    AppDatePipe,
    NoArrInstancesConfiguredSectionWidget,
    LoadingErrorSectionWidget,
    LoadingSectionWidget,
    NoDataSectionWidget,
  ],
  templateUrl: './library.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './library.page.scss',
})
export class LibraryPage implements OnInit, OnDestroy {
  private static readonly VIEW_MODE_KEY: string = 'viewMode:library';
  private static readonly SORT_KEY: string = 'sort:library';
  private static readonly RADARR_TABLE_SORT_KEY: string = 'sort:library:radarr';
  private static readonly SONARR_TABLE_SORT_KEY: string = 'sort:library:sonarr';

  /* Injections */
  private readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly appSettingsService: AppSettingsService = inject(AppSettingsService);
  private readonly sonarrApi: SonarrApiService = inject(SonarrApiService);
  private readonly radarrApi: RadarrApiService = inject(RadarrApiService);
  private readonly live = inject(SymlinkLiveService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private unsubscribeLive: (() => void) | null = null;

  /* I18n signals */
  protected readonly title: Signal<string> = computed((): string => this.i18n.t('library.title'));
  protected readonly description: Signal<string> = computed((): string => this.i18n.t('library.description'));
  protected readonly searchLabel: Signal<string> = computed((): string => this.i18n.t('library.search'));
  protected readonly naLabel: Signal<string> = computed((): string => this.i18n.t('common.na'));
  protected readonly viewToggleLabel: Signal<string> = computed((): string => this.i18n.t('view.toggle'));
  protected readonly viewListLabel: Signal<string> = computed((): string => this.i18n.t('view.list'));
  protected readonly viewGridLabel: Signal<string> = computed((): string => this.i18n.t('view.grid'));
  protected readonly sonarrSeriesColumns: Signal<TableColumnTemplateDefinition<SonarrLibrarySeriesTable>[]> = computed(() => [
    {
      kind: 'series',
      key: 'title',
      header: this.i18n.t('sonarr.column.series'),
      showExpandIcon: true,
      sortValue: (series) => this.titleSortKey(series.title),
    },
    {
      kind: 'series',
      key: 'affectedSeasons',
      header: this.i18n.t('common.column.seasons'),
      showExpandIcon: false,
      sortValue: (series) => this.seriesAvailability(series, 'seasons').available,
    },
    {
      kind: 'series',
      key: 'affectedEpisodes',
      header: this.i18n.t('common.episodeCount'),
      showExpandIcon: false,
      sortValue: (series) => this.seriesAvailability(series, 'episodes').available,
    },
    {
      kind: 'series',
      key: 'status',
      header: this.i18n.t('filter.airStatus'),
      showExpandIcon: false,
      sortValue: (series) => this.airStatusLabel(series.status),
    },
    {
      kind: 'series',
      key: 'qualityProfileName',
      header: this.i18n.t('common.column.profile'),
      showExpandIcon: false,
      sortValue: (series) => series.qualityProfileName,
    },
    {
      kind: 'series',
      key: 'upgradeUntilCustomFormatScore',
      header: this.i18n.t('common.column.targetScore'),
      showExpandIcon: false,
      sortValue: (series) => series.upgradeUntilCustomFormatScore ?? null,
    },
    {
      kind: 'series',
      key: 'libraryStatus',
      header: this.i18n.t('filter.fileStatus'),
      showExpandIcon: false,
      sortValue: (series) => this.seriesFileStatusLabel(series),
    },
  ]);
  protected readonly sonarrSeasonColumns: Signal<TableColumnTemplateDefinition[]> = computed(() => [
    { kind: 'season', key: 'number', header: this.i18n.t('common.column.season'), showExpandIcon: false },
    { kind: 'season', key: 'episodes', header: this.i18n.t('common.episodeCount'), showExpandIcon: false },
  ]);
  protected readonly sonarrEpisodeColumns: Signal<TableColumnTemplateDefinition[]> = computed(() => [
    { kind: 'episode', key: 'number', header: this.i18n.t('common.column.episode'), showExpandIcon: false },
    { kind: 'episode', key: 'title', header: this.i18n.t('common.column.title'), showExpandIcon: false },
    { kind: 'episode', key: 'airDateUtc', header: this.i18n.t('common.column.airDate'), showExpandIcon: false },
    { kind: 'episode', key: 'customFormatScore', header: this.i18n.t('common.column.score'), showExpandIcon: false },
    { kind: 'episode', key: 'hasFile', header: this.i18n.t('filter.fileStatus'), showExpandIcon: false },
    { kind: 'episode', key: 'monitored', header: this.i18n.t('filter.episodeMonitored'), showExpandIcon: false },
  ]);
  protected readonly radarrColumns: Signal<TableColumnTemplateDefinition<RadarrLibraryMovieTable>[]> = computed(() => [
    {
      kind: 'movie',
      key: 'title',
      header: this.i18n.t('common.column.movie'),
      showExpandIcon: false,
      sortValue: (movie) => this.titleSortKey(movie.title),
    },
    {
      kind: 'movie',
      key: 'airDateUtc',
      header: this.i18n.t('common.column.airDate'),
      showExpandIcon: false,
      sortValue: (movie) => dateSortValue(movie.airDateUtc),
    },
    {
      kind: 'movie',
      key: 'status',
      header: this.i18n.t('filter.airStatus'),
      showExpandIcon: false,
      sortValue: (movie) => this.airStatusLabel(movie.status),
    },
    {
      kind: 'movie',
      key: 'qualityProfileName',
      header: this.i18n.t('common.column.profile'),
      showExpandIcon: false,
      sortValue: (movie) => movie.qualityProfileName,
    },
    {
      kind: 'movie',
      key: 'upgradeUntilCustomFormatScore',
      header: this.i18n.t('common.column.targetScore'),
      showExpandIcon: false,
      sortValue: (movie) => movie.upgradeUntilCustomFormatScore ?? null,
    },
    {
      kind: 'movie',
      key: 'customFormatScore',
      header: this.i18n.t('common.column.score'),
      showExpandIcon: false,
      // A missing file shows no score, so it trails instead of ranking its zero.
      sortValue: (movie) => (movie.hasFile === false ? null : movie.customFormatScore),
    },
    {
      kind: 'movie',
      key: 'hasFile',
      header: this.i18n.t('filter.fileStatus'),
      showExpandIcon: false,
      sortValue: (movie) => this.fileStatusLabel(movie.hasFile),
    },
  ]);

  private loadSequence = 0;
  private readonly filteredCounts = signal<LibraryFilterCounts | null>(null);

  /* Signals */
  protected readonly sonarrInstances: Signal<readonly ArrInstanceSettings[]> = computed((): readonly ArrInstanceSettings[] =>
    this.appSettingsService.sonarrInstances(),
  );
  protected readonly radarrInstances: Signal<readonly ArrInstanceSettings[]> = computed((): readonly ArrInstanceSettings[] =>
    this.appSettingsService.radarrInstances(),
  );
  protected readonly loadSettingsError: Signal<string | null> = this.appSettingsService.loadError;
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly initialLoadComplete: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly loadError: WritableSignal<string | null> = signal<string | null>(null);
  protected readonly titleSearch: WritableSignal<string> = signal<string>('');
  private readonly titleSearchQuery: Signal<string> = computed((): string => this.titleSearch().trim().toLocaleLowerCase());
  protected readonly activeFilterCount: WritableSignal<number> = signal<number>(0);
  protected readonly isFiltered: Signal<boolean> = computed(
    (): boolean => this.activeFilterCount() > 0 || this.titleSearchQuery().length > 0,
  );
  protected readonly viewMode: WritableSignal<'table' | 'grid'> = signal<'table' | 'grid'>('grid');
  protected readonly sortField: WritableSignal<LibrarySortField> = signal<LibrarySortField>(LibrarySortField.ALPHABETICAL);
  protected readonly sortDirection: WritableSignal<LibrarySortDirection> = signal<LibrarySortDirection>(LibrarySortDirection.ASCENDING);
  // Every table of one application shares its header sort, so its cards stay comparable.
  protected readonly radarrTableSort: WritableSignal<Sort> = signal<Sort>(
    restoreMatSort(LibraryPage.RADARR_TABLE_SORT_KEY, columnKeys(this.radarrColumns())),
  );
  protected readonly sonarrTableSort: WritableSignal<Sort> = signal<Sort>(
    restoreMatSort(LibraryPage.SONARR_TABLE_SORT_KEY, columnKeys(this.sonarrSeriesColumns())),
  );
  protected readonly sonarrInstanceTables: WritableSignal<SonarrLibraryTable[]> = signal<SonarrLibraryTable[]>([]);
  protected readonly radarrInstanceTables: WritableSignal<RadarrLibraryTable[]> = signal<RadarrLibraryTable[]>([]);
  // Client-side title search runs on the already loaded tables only (no backend reload while typing).
  protected readonly visibleRadarrTables: Signal<RadarrLibraryTable[]> = computed((): RadarrLibraryTable[] => {
    const query: string = this.titleSearchQuery();
    if (query.length === 0) {
      return this.radarrInstanceTables();
    }

    return this.radarrInstanceTables()
      .map((table) => ({
        ...table,
        movies: table.movies.filter((movie) =>
          [movie.title, ...(movie.searchTitles ?? [])].some((title) => title.toLocaleLowerCase().includes(query)),
        ),
      }))
      .filter((table) => table.movies.length > 0);
  });
  protected readonly visibleSonarrTables: Signal<SonarrLibraryTable[]> = computed((): SonarrLibraryTable[] => {
    const query: string = this.titleSearchQuery();
    if (query.length === 0) {
      return this.sonarrInstanceTables();
    }

    return this.sonarrInstanceTables()
      .map((table) => ({
        ...table,
        series: table.series.filter((series) =>
          [series.title, ...(series.searchTitles ?? [])].some((title) => title.toLocaleLowerCase().includes(query)),
        ),
      }))
      .filter((table) => table.series.length > 0);
  });
  // The table view puts the header sort on top of the order the backend sent, per instance card.
  protected readonly sortedRadarrTables: Signal<RadarrLibraryTable[]> = computed((): RadarrLibraryTable[] =>
    this.visibleRadarrTables().map((table) => ({
      ...table,
      movies: sortByColumn(table.movies, this.radarrTableSort(), this.appSettingsService.localeId(), this.movieSortValue),
    })),
  );
  protected readonly sortedSonarrTables: Signal<SonarrLibraryTable[]> = computed((): SonarrLibraryTable[] =>
    this.visibleSonarrTables().map((table) => ({
      ...table,
      series: sortByColumn(table.series, this.sonarrTableSort(), this.appSettingsService.localeId(), this.seriesSortValue),
    })),
  );
  private readonly movieSortValue = (movie: RadarrLibraryMovieTable, column: string): SortValue =>
    this.radarrColumns()
      .find((definition) => definition.key === column)
      ?.sortValue?.(movie) ?? null;
  private readonly seriesSortValue = (series: SonarrLibrarySeriesTable, column: string): SortValue =>
    this.sonarrSeriesColumns()
      .find((definition) => definition.key === column)
      ?.sortValue?.(series) ?? null;
  protected readonly noInstancesConfigured: Signal<boolean> = computed(
    (): boolean => this.sonarrInstances().length === 0 && this.radarrInstances().length === 0,
  );
  protected readonly noDataAvailable: Signal<boolean> = computed((): boolean => {
    return (
      !this.visibleRadarrTables().some((table) => table.movies.length > 0) &&
      !this.visibleSonarrTables().some((table) => table.series.length > 0)
    );
  });
  protected readonly visibleItemCount: Signal<number> = computed((): number => {
    const movieCount: number = this.visibleRadarrTables().reduce((count, table) => count + table.movies.length, 0);
    const seriesCount: number = this.visibleSonarrTables().reduce((count, table) => count + table.series.length, 0);

    return movieCount + seriesCount;
  });
  protected readonly gridItems: Signal<MediaGridItem[]> = computed(() => {
    const items: MediaGridItem[] = [];

    for (const table of this.visibleRadarrTables()) {
      for (const movie of table.movies) items.push(this.movieItem(table, movie));
    }
    for (const table of this.visibleSonarrTables()) {
      for (const series of table.series) items.push(this.seriesItem(table, series));
    }

    return sortLibraryEntries(
      items,
      (item: MediaGridItem): LibrarySortKey => ({
        title: item.title,
        size: item.size,
        airedAt: item.kind === 'movie' ? (item.movieData?.airDateUtc ?? null) : latestSeriesAirDate(item),
        addedAt: item.kind === 'movie' ? (item.movieData?.addedAt ?? null) : (item.seriesData?.addedAt ?? null),
      }),
      this.sortField(),
      this.sortDirection(),
      this.appSettingsService.titleSorting(),
    );
  });
  protected readonly arrInstanceFilters: WritableSignal<LibraryFilterValues> = signal<LibraryFilterValues>({
    genres: [],
    tags: [],
    statuses: [],
    qualityProfiles: [],
    audioLanguages: [],
    subtitleLanguages: [],
    resolutions: [],
    videoCodecs: [],
    audioCodecs: [],
    dynamicRanges: [],
    containerFormats: [],
  });
  private readonly filterDefinitions: Signal<readonly FilterOption[]> = computed((): readonly FilterOption[] => {
    const filters: FilterOption[] = [];

    const allLabel: string = this.i18n.t('filter.all');

    filters.push(
      {
        id: 'aired-filter',
        label: this.i18n.t('filter.aired'),
        type: FilterOptionType.SELECT,
        options: [
          { label: allLabel, value: AiredStatus.ALL },
          { label: this.i18n.t('filter.airedYes'), value: AiredStatus.AIRED },
          { label: this.i18n.t('filter.airedNo'), value: AiredStatus.NOT_AIRED },
        ],
        selectedValue: AiredStatus.ALL,
        onChanged: () => this.loadData(),
      },
      {
        id: 'monitored-filter',
        label: this.i18n.t('filter.seriesMonitored'),
        type: FilterOptionType.SELECT,
        options: [
          { label: allLabel, value: MonitoredStatus.ALL },
          { label: this.i18n.t('filter.monitoredYes'), value: MonitoredStatus.MONITORED },
          { label: this.i18n.t('filter.monitoredNo'), value: MonitoredStatus.NOT_MONITORED },
        ],
        selectedValue: MonitoredStatus.ALL,
        onChanged: () => this.loadData(),
      },
      {
        id: 'upgrade-target-filter',
        label: this.i18n.t('filter.upgradeTarget'),
        type: FilterOptionType.SELECT,
        options: [
          { label: allLabel, value: 'all' },
          { label: this.i18n.t('filter.upgradeTargetOnlyBelow'), value: 'below' },
          { label: this.i18n.t('filter.upgradeTargetOnlyAbove'), value: 'reached' },
        ],
        selectedValue: 'all',
        onChanged: () => this.loadData(),
      },
      {
        id: 'file-status-filter',
        label: this.i18n.t('filter.fileStatus'),
        type: FilterOptionType.SELECT,
        options: [
          { label: allLabel, value: 'all' },
          { label: this.i18n.t('filter.filePresent'), value: 'present' },
          { label: this.i18n.t('filter.filePartial'), value: 'partial' },
          { label: this.i18n.t('filter.fileMissing'), value: 'missing' },
        ],
        selectedValue: 'all',
        onChanged: () => this.loadData(),
      },
      {
        id: 'episode-monitored-filter',
        label: this.i18n.t('filter.episodeMonitored'),
        type: FilterOptionType.SELECT,
        options: [
          { label: allLabel, value: 'all' },
          { label: this.i18n.t('filter.monitoredYes'), value: 'monitored' },
          { label: this.i18n.t('filter.monitoredNo'), value: 'notMonitored' },
        ],
        selectedValue: 'all',
        onChanged: () => this.loadData(),
      },
      {
        id: 'episode-type-filter',
        label: this.i18n.t('filter.episodeType'),
        type: FilterOptionType.MULTISELECT,
        options: [
          { label: this.i18n.t('filter.movie'), value: 'movie' },
          { label: this.i18n.t('filter.episodeRegular'), value: 'regular' },
          { label: this.i18n.t('filter.episodeSpecial'), value: 'special' },
        ],
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'status-filter',
        label: this.i18n.t('filter.airStatus'),
        type: FilterOptionType.MULTISELECT,
        options: this.arrInstanceFilters().statuses.map((s) => ({ value: s, label: this.airStatusLabel(s) })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'genre-filter',
        label: this.i18n.t('filter.genres'),
        type: FilterOptionType.MULTISELECT,
        options: this.arrInstanceFilters().genres.map((g) => ({ value: g, label: g })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'tag-filter',
        label: this.i18n.t('filter.tags'),
        type: FilterOptionType.MULTISELECT,
        options: this.arrInstanceFilters().tags.map((t) => ({ value: t, label: t })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'profile-filter',
        label: this.i18n.t('filter.profile'),
        type: FilterOptionType.MULTISELECT,
        options: this.arrInstanceFilters().qualityProfiles.map((p) => ({ value: p, label: p })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'audio-language-filter',
        label: this.i18n.t('filter.audioLanguages'),
        type: FilterOptionType.MULTISELECT,
        options: this.arrInstanceFilters().audioLanguages.map((l) => ({ value: l, label: l })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'subtitle-language-filter',
        label: this.i18n.t('filter.subtitleLanguages'),
        type: FilterOptionType.MULTISELECT,
        options: this.arrInstanceFilters().subtitleLanguages.map((l) => ({ value: l, label: l })),
        selectedValues: [],
        onChanged: () => {
          void this.loadData();
        },
      },
      {
        id: 'resolution-filter',
        label: this.i18n.t('filter.resolution'),
        type: FilterOptionType.MULTISELECT,
        options: RESOLUTION_GROUPS.filter((group) =>
          (this.arrInstanceFilters().resolutions ?? []).some((value) => normalizeResolutionGroup(value) === group),
        ).map((value) => ({ value, label: value })),
        normalizeValue: (value) => (value === DEFAULT_FILTER_ALL ? value : normalizeResolutionGroup(value)),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'video-codec-filter',
        label: this.i18n.t('filter.videoCodec'),
        type: FilterOptionType.MULTISELECT,
        options: (this.arrInstanceFilters().videoCodecs ?? []).map((value) => ({
          value,
          label: value === 'Unknown' ? this.i18n.t('filter.unknown') : value,
        })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'audio-codec-filter',
        label: this.i18n.t('filter.audioCodec'),
        type: FilterOptionType.MULTISELECT,
        options: (this.arrInstanceFilters().audioCodecs ?? []).map((value) => ({
          value,
          label: value === 'Unknown' ? this.i18n.t('filter.unknown') : value,
        })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'dynamic-range-filter',
        label: this.i18n.t('filter.dynamicRange'),
        type: FilterOptionType.MULTISELECT,
        options: (this.arrInstanceFilters().dynamicRanges ?? []).map((value) => ({
          value,
          label: value === 'Unknown' ? this.i18n.t('filter.unknown') : value,
        })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'container-format-filter',
        label: this.i18n.t('filter.containerFormat'),
        type: FilterOptionType.MULTISELECT,
        options: (this.arrInstanceFilters().containerFormats ?? []).map((value) => ({
          value,
          label: value === 'Unknown' ? this.i18n.t('filter.unknown') : value,
        })),
        selectedValues: [],
        onChanged: () => this.loadData(),
      },
      {
        id: 'video-bitrate-range',
        label: this.i18n.t('filter.videoBitrate'),
        type: FilterOptionType.NUMBER_RANGE,
        minValue: null,
        maxValue: null,
        minimum: 0,
        step: 'any',
        onChanged: () => this.scheduleLoadData(),
      },
      {
        id: 'score-range',
        label: this.i18n.t('filter.score'),
        type: FilterOptionType.NUMBER_RANGE,
        minValue: null,
        maxValue: null,
        onChanged: () => this.scheduleLoadData(),
      },
      {
        id: 'added-range',
        label: this.i18n.t('filter.addedRange'),
        type: FilterOptionType.DATE_RANGE,
        startDate: null,
        endDate: null,
        onChanged: () => this.scheduleLoadData(),
      },
      {
        id: 'aired-range',
        label: this.i18n.t('filter.airedRange'),
        type: FilterOptionType.DATE_RANGE,
        startDate: null,
        endDate: null,
        onChanged: () => this.scheduleLoadData(),
      },
    );

    if (this.radarrInstances().length > 0) {
      const radarrOptions: FilterMultiSelectOption[] = this.radarrInstances().map((instance) => ({
        value: instance.id,
        label: instance.name,
      }));

      filters.push({
        id: 'radarr-instance-filter',
        label: this.i18n.t('filter.radarrInstances'),
        type: FilterOptionType.MULTISELECT,
        options: radarrOptions,
        selectedValues: [],
        excludeAllRestricts: true,
        onChanged: () =>
          this.loadFilterValues().then((updated) => {
            if (updated) void this.loadData();
          }),
      });
    }

    if (this.sonarrInstances().length > 0) {
      const sonarrOptions: FilterMultiSelectOption[] = this.sonarrInstances().map((instance) => ({
        value: instance.id,
        label: instance.name,
      }));

      filters.push({
        id: 'sonarr-instance-filter',
        label: this.i18n.t('filter.sonarrInstances'),
        type: FilterOptionType.MULTISELECT,
        options: sonarrOptions,
        selectedValues: [],
        excludeAllRestricts: true,
        onChanged: () =>
          this.loadFilterValues().then((updated) => {
            if (updated) void this.loadData();
          }),
      });
    }

    const users = this.arrInstanceFilters().playbackUsers ?? [];
    if (users.length) {
      filters.push(
        {
          id: 'watched-filter',
          label: this.i18n.t('watch.watched'),
          type: FilterOptionType.SELECT,
          selectedValue: 'all',
          options: [
            { value: 'all', label: allLabel },
            { value: 'watched', label: this.i18n.t('watch.watched') },
            { value: 'started', label: this.i18n.t('watch.started') },
            { value: 'unwatched', label: this.i18n.t('watch.unwatched') },
          ],
          onChanged: () => this.loadData(),
        },
        {
          id: 'watched-by-filter',
          label: this.i18n.t('watch.by'),
          type: FilterOptionType.MULTISELECT,
          selectedValues: [],
          options: users.map((user) => ({ value: user.id, label: user.name })),
          onChanged: () => this.loadData(),
        },
      );
    }
    return filters
      .filter((filter) => this.sonarrInstances().length > 0 || filter.id !== 'monitored-filter')
      .map((filter) => {
        if (filter.id.startsWith('watched-')) return filter;
        if (filter.type === FilterOptionType.MULTISELECT) {
          return {
            ...filter,
            supportsExclusion: true,
            totalCount: this.filterValueCount(filter.id, DEFAULT_FILTER_ALL),
            options: filter.options.map((option) => ({ ...option, count: this.filterValueCount(filter.id, option.value) })),
          };
        }
        if (filter.type === FilterOptionType.SELECT) {
          return {
            ...filter,
            supportsExclusion: true,
            options: filter.options.map((option) => ({
              ...option,
              count: this.filterValueCount(filter.id, option.value === 'all' ? DEFAULT_FILTER_ALL : option.value),
            })),
          };
        }
        return { ...filter, supportsExclusion: true };
      });
  });

  protected readonly filterOptions: Signal<readonly FilterOption[]> = linkedSignal<readonly FilterOption[], readonly FilterOption[]>({
    source: this.filterDefinitions,
    computation: (filters, previous) =>
      filters.map((filter) => {
        const selected: FilterOption | undefined = previous?.value.find((option) => option.id === filter.id);
        filter = { ...filter, exclude: selected?.exclude ?? false };
        if (filter.type === FilterOptionType.MULTISELECT && selected?.type === FilterOptionType.MULTISELECT) {
          const normalizeValue = filter.normalizeValue;
          return { ...filter, selectedValues: [...new Set(selected.selectedValues.map((value) => normalizeValue?.(value) ?? value))] };
        }
        if (filter.type === FilterOptionType.SELECT && selected?.type === FilterOptionType.SELECT) {
          return { ...filter, selectedValue: selected.selectedValue };
        }
        if (filter.type === FilterOptionType.NUMBER_RANGE && selected?.type === FilterOptionType.NUMBER_RANGE) {
          return { ...filter, minValue: selected.minValue, maxValue: selected.maxValue };
        }
        if (filter.type === FilterOptionType.DATE_RANGE && selected?.type === FilterOptionType.DATE_RANGE) {
          return { ...filter, startDate: selected.startDate, endDate: selected.endDate };
        }
        return filter;
      }),
  });

  /* Lifecycle */
  private activeRequest?: Subscription;
  private debounceTimer?: ReturnType<typeof setTimeout>;
  private userLoadScheduled = false;
  private destroyed = false;
  private filterValuesSequence = 0;
  private readonly cancelFilterValues = new Subject<void>();

  private readonly linkedMediaUpdates = new Subject<void>();
  private linkedMediaRequest?: Subscription;
  private readonly mediaTitles = inject(MediaTitlesService);

  constructor() {
    let previousRules = JSON.stringify([this.appSettingsService.titleSorting(), this.mediaTitles.revision()]);
    effect(() => {
      const rules = JSON.stringify([this.appSettingsService.titleSorting(), this.mediaTitles.revision()]);
      if (rules === previousRules) return;
      previousRules = rules;
      // Reload through the same cancellation/sequence path used by filter and sort changes.
      // Before the first load, initialization will already request the current persisted rules.
      untracked(() => {
        if (!this.destroyed && this.loadSequence > 0) void this.loadData(true);
      });
    });
  }

  ngOnDestroy(): void {
    this.unsubscribeLive?.();
    this.destroyed = true;
    this.linkedMediaRequest?.unsubscribe();
    this.cancelFilterValues.next();
    this.cancelFilterValues.complete();
    this.loadSequence++;
    this.activeRequest?.unsubscribe();
    clearTimeout(this.debounceTimer);
  }

  ngOnInit(): void {
    const library = this.live.subscribeArea('library', () => this.refreshLiveLibrary(true));
    const downloads = this.live.subscribeArea('downloads', () => this.refreshLiveLibrary(false));
    this.unsubscribeLive = () => {
      library();
      downloads();
    };
    this.restoreViewMode();
    this.restoreSort();
    void this.initializeSettingsAsync();
  }

  private async refreshLiveLibrary(refreshFilters: boolean): Promise<void> {
    // A slow or unavailable dialog must not delay other live subscribers or the sidebar count.
    this.linkedMediaUpdates.next();
    if (this.destroyed || !this.initialLoadComplete()) return;
    // The live service retains and retries an invalidation while a user request is running.
    if (this.loading() || this.userLoadScheduled) throw new Error('Library user request in progress');
    if (refreshFilters && !(await this.loadFilterValues(true))) return;
    if (this.destroyed) return;
    if (this.loading() || this.userLoadScheduled) throw new Error('Library user request in progress');
    await this.loadData(true, true);
  }

  private async initializeSettingsAsync(): Promise<void> {
    this.loading.set(true);

    try {
      await this.appSettingsService.loadInstances();
    } catch (error: unknown) {
      this.handelLoadError(error);
      return;
    }

    if (this.destroyed) return;
    this.openLinkedMedia();
    if (this.noInstancesConfigured()) {
      this.loading.set(false);
      return;
    }

    void this.loadFilterValues().then((updated) => {
      if (updated) void this.loadData();
    });
  }

  private async loadFilterValues(background = false): Promise<boolean> {
    if (this.destroyed) return false;
    clearTimeout(this.debounceTimer);
    const sequence = ++this.filterValuesSequence;
    this.cancelFilterValues.next();
    this.loadSequence++;
    this.activeRequest?.unsubscribe();
    if (!background) this.loading.set(true);

    const calls: Observable<LibraryFilterValues>[] = [];

    const radarrIds: string[] = this.effectiveInstanceFilterValues('radarr-instance-filter');
    if (radarrIds.length > 0) {
      calls.push(this.radarrApi.fetchFilterValues(radarrIds));
    }

    const sonarrIds: string[] = this.effectiveInstanceFilterValues('sonarr-instance-filter');
    if (sonarrIds.length > 0) {
      calls.push(this.sonarrApi.fetchFilterValues(sonarrIds));
    }

    try {
      const responses: LibraryFilterValues[] =
        calls.length > 0 ? await firstValueFrom(forkJoin(calls).pipe(takeUntil(this.cancelFilterValues)), { defaultValue: [] }) : [];
      if (this.destroyed || sequence !== this.filterValuesSequence) return false;
      const mergedFilterValues: LibraryFilterValues = responses.reduce(
        (merged: LibraryFilterValues, response: LibraryFilterValues): LibraryFilterValues => ({
          playbackUsers: response.playbackUsers ?? merged.playbackUsers,
          counts: this.mergeFilterCounts(merged.counts, response.counts),
          genres: this.mergeFilterValues(merged.genres, response.genres),
          tags: this.mergeFilterValues(merged.tags, response.tags),
          statuses: this.mergeFilterValues(merged.statuses, response.statuses),
          qualityProfiles: this.mergeFilterValues(merged.qualityProfiles, response.qualityProfiles),
          audioLanguages: this.mergeFilterValues(merged.audioLanguages, response.audioLanguages),
          subtitleLanguages: this.mergeFilterValues(merged.subtitleLanguages, response.subtitleLanguages),
          resolutions: this.mergeFilterValues(merged.resolutions, response.resolutions),
          videoCodecs: this.mergeFilterValues(merged.videoCodecs, response.videoCodecs),
          audioCodecs: this.mergeFilterValues(merged.audioCodecs, response.audioCodecs),
          dynamicRanges: this.mergeFilterValues(merged.dynamicRanges, response.dynamicRanges),
          containerFormats: this.mergeFilterValues(merged.containerFormats, response.containerFormats),
        }),
        {
          genres: [],
          tags: [],
          statuses: [],
          qualityProfiles: [],
          audioLanguages: [],
          subtitleLanguages: [],
          resolutions: [],
          videoCodecs: [],
          audioCodecs: [],
          dynamicRanges: [],
          containerFormats: [],
        },
      );

      // Older Sonarr caches may list only the raw status, even when the counts are already split.
      const seriesStatuses = ['continuing', 'running'];
      const statuses = [...mergedFilterValues.statuses, ...Object.keys(mergedFilterValues.counts?.['status-filter'] ?? {})];
      if (sonarrIds.length > 0 && statuses.some((status) => seriesStatuses.includes(status.toLowerCase()))) {
        mergedFilterValues.statuses = this.mergeFilterValues(seriesStatuses, mergedFilterValues.statuses);
      }

      this.arrInstanceFilters.set(mergedFilterValues);
      return true;
    } catch (error: unknown) {
      if (!this.destroyed && sequence === this.filterValuesSequence) {
        if (background) throw error;
        this.handelLoadError(error);
      }
      return false;
    }
  }

  /* Handlers */
  protected onTitleSearchChanged(event: Event): void {
    this.titleSearch.set((event.target as HTMLInputElement).value);
  }

  protected toggleViewMode(): void {
    const nextMode: 'table' | 'grid' = this.viewMode() === 'table' ? 'grid' : 'table';
    this.viewMode.set(nextMode);
    this.persistViewMode(nextMode);
  }

  protected onSortFieldChanged(field: LibrarySortField): void {
    this.sortField.set(field);
    this.persistSort();
    this.scheduleLoadData();
  }

  protected onSortDirectionChanged(direction: LibrarySortDirection): void {
    this.sortDirection.set(direction);
    this.persistSort();
    this.scheduleLoadData();
  }

  protected onRadarrTableSortChanged(sort: Sort): void {
    this.radarrTableSort.set(sort);
    persistMatSort(LibraryPage.RADARR_TABLE_SORT_KEY, sort);
  }

  protected onSonarrTableSortChanged(sort: Sort): void {
    this.sonarrTableSort.set(sort);
    persistMatSort(LibraryPage.SONARR_TABLE_SORT_KEY, sort);
  }

  /* Helpers */
  // Titles follow the configured ignored leading words, mirroring the order the backend applies.
  private titleSortKey(title: string): string {
    return buildTitleSortKey(title, this.appSettingsService.titleSorting());
  }

  private posterUrl(provider: 'sonarr' | 'radarr', instanceId: string, mediaId: number, connectionId?: string): string {
    const url = `/api/${provider}/instances/${instanceId}/poster/${mediaId}?w=342`;
    return connectionId ? `${url}&connectionId=${encodeURIComponent(connectionId)}` : url;
  }

  private movieItem(
    table: Pick<RadarrLibraryTable, 'instanceId' | 'instanceName'>,
    movie: RadarrLibraryMovieTable,
    connectionId?: string,
  ): MediaGridItem {
    const posterUrl = this.posterUrl('radarr', table.instanceId, movie.id, connectionId);
    return {
      kind: 'movie',
      downloadActivity: movie.downloadActivity,
      id: movie.id,
      title: movie.title,
      size: movie.size,
      url: movie.url,
      posterUrl,
      movieData: { ...movieDetailData(movie, table.instanceName), posterUrl },
      detailRows: [
        { label: this.i18n.t('common.column.instance'), value: table.instanceName },
        { label: this.i18n.t('filter.airStatus'), value: this.airStatusLabel(movie.status), tone: airStatusTone(movie.status) },
        {
          key: 'libraryStatus',
          label: this.i18n.t('filter.fileStatus'),
          value: this.fileStatusLabel(movie.hasFile),
          tone: fileStatusTone(movie.hasFile),
        },
        { label: this.i18n.t('filter.monitored'), value: this.monitoredLabel(movie.monitored) },
      ],
    };
  }

  private seriesItem(
    table: Pick<SonarrLibraryTable, 'instanceId' | 'instanceName'>,
    series: SonarrLibrarySeriesTable,
    connectionId?: string,
  ): MediaGridItem {
    const posterUrl = this.posterUrl('sonarr', table.instanceId, series.id, connectionId);
    return {
      kind: 'series',
      downloadActivity: series.downloadActivity,
      id: series.id,
      title: series.title,
      size: series.totalSize,
      url: series.url,
      posterUrl,
      seriesData: {
        seasons: series.seasons.map((s) => ({
          number: s.number,
          monitored: s.monitored,
          episodes: s.episodes.map((e) => ({
            details: episodeDetailData(e, s.number, series, table.instanceName),
            downloadActivity: e.downloadActivity,
            number: e.number,
            title: e.title,
            customFormatScore: e.customFormatScore,
            hasFile: e.hasFile,
            monitored: e.monitored,
            airDateUtc: e.airDateUtc,
          })),
        })),
        qualityProfileName: series.qualityProfileName,
        upgradeUntilCustomFormatScore: series.upgradeUntilCustomFormatScore,
        instanceName: table.instanceName,
        status: series.status,
        addedAt: series.addedAt,
        libraryStatus: this.seriesLibraryStatus(series),
        monitored: series.monitored,
        genres: series.genres,
        tags: series.tags,
      },
      detailRows: [
        { label: this.i18n.t('common.column.instance'), value: table.instanceName },
        { label: this.i18n.t('filter.airStatus'), value: this.airStatusLabel(series.status), tone: airStatusTone(series.status) },
        {
          key: 'libraryStatus',
          label: this.i18n.t('filter.fileStatus'),
          value: this.seriesFileStatusLabel(series),
          tone: this.seriesFileStatusTone(series),
        },
        { label: this.i18n.t('filter.seriesMonitored'), value: this.monitoredLabel(series.monitored) },
      ],
    };
  }

  private openLinkedMedia(): void {
    const params = this.route?.snapshot.queryParamMap;
    const instanceId = params?.get('instance');
    const series = params?.has('series') ?? false;
    const id = Number(params?.get(series ? 'series' : 'movie'));
    if (!instanceId || !Number.isSafeInteger(id) || id <= 0) return;

    // Consume the link once so closing the dialog and reloading the library does not reopen it.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { instance: null, movie: null, series: null, connectionId: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    const connectionId = params?.get('connectionId');
    if (!connectionId) {
      openErrorToast(this.snackBar, this.i18n.t('library.details.unavailable'));
      return;
    }
    // Read the complete title separately. List filters can hide an instance or just some episodes.
    const current = signal<MediaGridItem | undefined>(undefined);
    let dialog: ReturnType<typeof openMediaDialog>;
    const lookup = defer(() => this.loadLinkedMedia(instanceId, connectionId, id, series)).pipe(
      // A replacement connection invalidates even a previously open dialog.
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && (error.status === 409 || error.status === 404)) {
          return of(error.error?.code === 'librarySyncRequired' ? ('library.details.syncRequired' as const) : undefined);
        }
        return throwError(() => error);
      }),
    );
    this.linkedMediaRequest = this.linkedMediaUpdates
      .pipe(
        // A new event supersedes both the previous lookup and any delayed retry.
        switchMap(() => {
          if (!dialog) return lookup;
          return lookup.pipe(
            retry({ count: 3, delay: (_, attempt) => timer(1000 * 2 ** (attempt - 1)) }),
            // Keep the last snapshot and listen for future updates after retries run out.
            catchError(() => EMPTY),
          );
        }),
      )
      .subscribe({
        next: (item) => {
          if (!item || typeof item === 'string') {
            this.linkedMediaRequest?.unsubscribe();
            dialog?.close();
            openErrorToast(this.snackBar, this.i18n.t(item ?? 'library.details.unavailable'));
            return;
          }
          current.set(item);
          if (!dialog) {
            dialog = openMediaDialog(this.dialog, item, current);
            dialog?.beforeClosed().subscribe(() => this.linkedMediaRequest?.unsubscribe());
          }
        },
        error: () => openErrorToast(this.snackBar, this.i18n.t('common.error.loadData')),
      });
    this.linkedMediaUpdates.next();
  }

  private loadLinkedMedia(instanceId: string, connectionId: string, id: number, series: boolean): Observable<MediaGridItem | undefined> {
    const instances = series ? this.sonarrInstances() : this.radarrInstances();
    const instance = instances.find((candidate) => candidate.id === instanceId);
    if (!instance) return of(undefined);
    const filter: LibraryRequestFilter = {
      connectionId,
      mediaId: id,
      sonarrInstanceFilter: series ? [instanceId] : [],
      radarrInstanceFilter: series ? [] : [instanceId],
      sortField: this.sortField(),
      sortDirection: this.sortDirection(),
    };
    if (series) {
      return this.sonarrApi.fetchLibrary(filter).pipe(
        map((result) => {
          const table = result.instances.find((t) => t.instanceId === instanceId);
          const row = table?.rows.find((s) => s.seriesId === id);
          return table && row ? this.seriesItem(table, this.buildSeriesRows([row], instance)[0], connectionId) : undefined;
        }),
      );
    }
    return this.radarrApi.fetchLibrary(filter).pipe(
      map((result) => {
        const table = result.instances.find((t) => t.instanceId === instanceId);
        const row = table?.rows.find((m) => m.movieId === id);
        return table && row ? this.movieItem(table, this.buildMovieRows([row], instance)[0], connectionId) : undefined;
      }),
    );
  }

  private upsertRadarrInstanceTable(instanceResult: RadarrLibraryInstanceResult): void {
    const instance: ArrInstanceSettings | undefined = this.appSettingsService
      .radarrInstances()
      .find((i) => i.id === instanceResult.instanceId);

    this.radarrInstanceTables.update((tables) => {
      const existingIndex: number = tables.findIndex((table) => table.instanceId === instanceResult.instanceId);
      const updatedTable: RadarrLibraryTable = {
        instanceId: instanceResult.instanceId,
        instanceName: instanceResult.instanceName,
        syncedAt: null,
        movies: this.buildMovieRows(instanceResult.rows, instance),
      };

      if (existingIndex === -1) {
        return [...tables, updatedTable];
      }

      return tables.map((table, index) => (index === existingIndex ? updatedTable : table));
    });
  }

  private buildMovieRows(rows: RadarrLibraryEntryResponse[], instance: ArrInstanceSettings | undefined): RadarrLibraryMovieTable[] {
    return rows.map((row) => ({
      url: instance ? `${normalizeBaseUrl(instance.baseUrl)}/movie/${row.movieTitleSlug}` : '',
      id: row.movieId,
      downloadActivity: row.downloadActivity,
      title: row.movieTitle,
      searchTitles: row.searchTitles,
      titleSlug: row.movieTitleSlug,
      qualityProfileName: row.qualityProfileName,
      upgradeUntilCustomFormatScore: row.upgradeUntilCustomFormatScore ?? null,
      genres: row.genres,
      tags: row.tags,
      status: row.status,
      addedAt: row.addedAt,
      airDateUtc: row.airDateUtc,
      monitored: row.monitored,
      hasFile: row.hasFile,
      customFormatScore: row.customFormatScore,
      hasAired: row.hasAired,
      mediaDetails: row.mediaDetails,
      resolution: row.resolution,
      size: row.size,
    }));
  }

  private upsertSonarrInstanceTable(instanceResult: SonarrLibraryInstanceResult): void {
    const instance: ArrInstanceSettings | undefined = this.appSettingsService
      .sonarrInstances()
      .find((i) => i.id === instanceResult.instanceId);

    this.sonarrInstanceTables.update((tables) => {
      const existingIndex: number = tables.findIndex((table) => table.instanceId === instanceResult.instanceId);
      const updatedTable: SonarrLibraryTable = {
        instanceId: instanceResult.instanceId,
        instanceName: instanceResult.instanceName,
        syncedAt: null,
        series: this.buildSeriesRows(instanceResult.rows, instance),
      };

      if (existingIndex === -1) {
        return [...tables, updatedTable];
      }

      return tables.map((table, index) => (index === existingIndex ? updatedTable : table));
    });
  }

  private buildSeriesRows(rows: SonarrLibraryEntryResponse[], instance: ArrInstanceSettings | undefined): SonarrLibrarySeriesTable[] {
    return rows.map((row) => ({
      url: instance ? `${normalizeBaseUrl(instance.baseUrl)}/series/${row.seriesTitleSlug}` : '',
      id: row.seriesId,
      downloadActivity: row.downloadActivity,
      title: row.seriesTitle,
      searchTitles: row.searchTitles,
      titleSlug: row.seriesTitleSlug,
      qualityProfileName: row.qualityProfileName,
      upgradeUntilCustomFormatScore: row.upgradeUntilCustomFormatScore ?? null,
      genres: row.genres,
      tags: row.tags,
      status: row.status,
      addedAt: row.addedAt,
      totalSize: row.totalSize,
      monitored: row.monitored,
      libraryStatus: row.libraryStatus,
      libraryEpisodeCount: row.libraryEpisodeCount,
      fileCount: row.fileCount,
      seasons: row.seasons.map((s) => ({
        number: s.number,
        monitored: s.monitored,
        episodes: s.episodes.map((e) => ({
          episodeId: e.episodeId,
          downloadActivity: e.downloadActivity,
          hasAired: e.hasAired,
          mediaDetails: e.mediaDetails,
          number: e.number,
          title: e.title,
          customFormatScore: e.customFormatScore,
          hasFile: e.hasFile,
          monitored: e.monitored,
          airDateUtc: e.airDateUtc,
        })),
      })),
      affectedSeasons: row.seasons.length,
      affectedEpisodes: row.totalEpisodes,
    }));
  }

  private scheduleLoadData(): void {
    this.loadSequence++;
    this.activeRequest?.unsubscribe();
    clearTimeout(this.debounceTimer);
    this.userLoadScheduled = true;
    this.debounceTimer = setTimeout(() => {
      this.userLoadScheduled = false;
      void this.loadData();
    }, 200);
  }

  private loadData(preserveRows = false, background = false): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    this.userLoadScheduled = false;
    clearTimeout(this.debounceTimer);
    this.activeRequest?.unsubscribe();
    const sequence = ++this.loadSequence;
    this.prepareLoadState(preserveRows, background);

    const filter: LibraryRequestFilter = this.buildLibraryRequestFilters();
    const calls: { [key: string]: Observable<RadarrLibraryBatchResponse | SonarrLibraryBatchResponse> } = {};

    if (this.effectiveInstanceFilterValues('radarr-instance-filter').length > 0) {
      calls['radarr'] = this.radarrApi.fetchLibrary(filter);
    }

    if (this.effectiveInstanceFilterValues('sonarr-instance-filter').length > 0) {
      calls['sonarr'] = this.sonarrApi.fetchLibrary(filter);
    }

    if (Object.keys(calls).length === 0) {
      this.filteredCounts.set({});
      this.loading.set(false);
      this.initialLoadComplete.set(true);
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      this.activeRequest = forkJoin(calls)
        .pipe(finalize(resolve))
        .subscribe({
          next: (response: { [key: string]: RadarrLibraryBatchResponse | SonarrLibraryBatchResponse }) => {
            if (sequence !== this.loadSequence) return;
            if (response['radarr']) {
              for (const instanceResult of (response['radarr'] as RadarrLibraryBatchResponse).instances) {
                this.upsertRadarrInstanceTable(instanceResult);
              }
            }

            if (response['sonarr']) {
              for (const instanceResult of (response['sonarr'] as SonarrLibraryBatchResponse).instances) {
                this.upsertSonarrInstanceTable(instanceResult);
              }
            }

            if (preserveRows) {
              const radarrIds = new Set(
                (response['radarr'] as RadarrLibraryBatchResponse | undefined)?.instances.map((value) => value.instanceId),
              );
              const sonarrIds = new Set(
                (response['sonarr'] as SonarrLibraryBatchResponse | undefined)?.instances.map((value) => value.instanceId),
              );
              this.radarrInstanceTables.update((tables) => tables.filter((table) => radarrIds.has(table.instanceId)));
              this.sonarrInstanceTables.update((tables) => tables.filter((table) => sonarrIds.has(table.instanceId)));
            }
            this.filteredCounts.set(
              Object.values(response).reduce((counts, result) => this.mergeFilterCounts(counts, result.counts), {} as LibraryFilterCounts),
            );
            this.loading.set(false);
            this.loadError.set(null);
            this.initialLoadComplete.set(true);
          },
          error: (error: HttpErrorResponse) => {
            if (sequence === this.loadSequence) {
              if (background) reject(new Error(error.message, { cause: error }));
              else this.handelLoadError(error);
            }
          },
        });
    });
  }

  private prepareLoadState(preserveRows = false, background = false): void {
    if (!preserveRows || !this.initialLoadComplete()) this.loading.set(true);
    if (!background) this.loadError.set(null);
    if (!preserveRows) {
      this.sonarrInstanceTables.set([]);
      this.radarrInstanceTables.set([]);
    }
  }

  private restoreViewMode(): void {
    const stored: string | null = globalThis.localStorage.getItem(LibraryPage.VIEW_MODE_KEY);
    if (stored === 'grid' || stored === 'table') {
      this.viewMode.set(stored);
    }
  }

  private persistViewMode(mode: 'table' | 'grid'): void {
    globalThis.localStorage.setItem(LibraryPage.VIEW_MODE_KEY, mode);
  }

  private restoreSort(): void {
    const [field, direction]: (string | undefined)[] = (globalThis.localStorage.getItem(LibraryPage.SORT_KEY) ?? '').split(':');

    if (isLibrarySortField(field)) {
      this.sortField.set(field);
    }

    if (isLibrarySortDirection(direction)) {
      this.sortDirection.set(direction);
    }
  }

  private persistSort(): void {
    globalThis.localStorage.setItem(LibraryPage.SORT_KEY, `${this.sortField()}:${this.sortDirection()}`);
  }

  private buildLibraryRequestFilters(): LibraryRequestFilter {
    return {
      excludedFilters: this.filterOptions()
        .filter((filter) => filter.exclude && !this.isEmptyInstanceExclusion(filter))
        .map((filter) => filter.id),
      ...(this.arrInstanceFilters().playbackUsers?.length
        ? {
            watched: selectFilterValue('watched-filter', this.filterOptions()),
            watchedBy: multiSelectFilterValues('watched-by-filter', this.filterOptions()).filter((id) => id !== DEFAULT_FILTER_ALL),
          }
        : {}),
      airedFilter: selectFilterValue('aired-filter', this.filterOptions()),
      monitoredFilter: this.optionalSelectValue('monitored-filter'),
      upgradeTargetFilter: selectFilterValue('upgrade-target-filter', this.filterOptions()),
      fileStatusFilter: selectFilterValue('file-status-filter', this.filterOptions()),
      episodeMonitoredFilter: this.optionalSelectValue('episode-monitored-filter'),
      types: this.libraryMultiSelectFilterValues('episode-type-filter'),
      statuses: this.libraryMultiSelectFilterValues('status-filter'),
      genres: this.libraryMultiSelectFilterValues('genre-filter'),
      tags: this.libraryMultiSelectFilterValues('tag-filter'),
      profiles: this.libraryMultiSelectFilterValues('profile-filter'),
      audioLanguages: this.libraryMultiSelectFilterValues('audio-language-filter'),
      subtitleLanguages: this.libraryMultiSelectFilterValues('subtitle-language-filter'),
      resolutions: this.libraryMultiSelectFilterValues('resolution-filter'),
      videoCodecs: this.libraryMultiSelectFilterValues('video-codec-filter'),
      audioCodecs: this.libraryMultiSelectFilterValues('audio-codec-filter'),
      dynamicRanges: this.libraryMultiSelectFilterValues('dynamic-range-filter'),
      containerFormats: this.libraryMultiSelectFilterValues('container-format-filter'),
      videoBitrateMin: this.videoBitrateBound('minValue'),
      videoBitrateMax: this.videoBitrateBound('maxValue'),
      scoreMin: numberRangeFilter('score-range', this.filterOptions()).minValue,
      scoreMax: numberRangeFilter('score-range', this.filterOptions()).maxValue,
      addedFrom: dateRangeFilter('added-range', this.filterOptions()).startDate,
      addedTo: dateRangeFilter('added-range', this.filterOptions()).endDate,
      airedFrom: dateRangeFilter('aired-range', this.filterOptions()).startDate,
      airedTo: dateRangeFilter('aired-range', this.filterOptions()).endDate,
      radarrInstanceFilter: this.instanceFilterValues('radarr-instance-filter'),
      sonarrInstanceFilter: this.instanceFilterValues('sonarr-instance-filter'),
      sortField: this.sortField(),
      sortDirection: this.sortDirection(),
    };
  }

  protected seriesFileStatusLabel(series: SonarrLibrarySeriesTable): string {
    switch (this.seriesLibraryStatus(series)) {
      case 'present':
        return this.i18n.t('filter.filePresent');
      case 'partial':
        return this.i18n.t('filter.filePartial');
      default:
        return this.i18n.t('filter.fileMissing');
    }
  }

  protected seriesFileStatusTone(series: SonarrLibrarySeriesTable): MediaGridDetailTone | undefined {
    return libraryStatusTone(this.seriesLibraryStatus(series));
  }

  // Mirrors LibraryAvailability.GetStatus on the backend for snapshots delivered without the libraryStatus field.
  private seriesLibraryStatus(series: SonarrLibrarySeriesTable): LibraryStatus {
    if (series.libraryStatus) return series.libraryStatus;
    const episodes = series.seasons.flatMap((season) => season.episodes);
    if ((series.fileCount ?? episodes.filter((episode) => episode.hasFile).length) === 0) return 'missing';

    const status = series.status.toLowerCase();
    const hasGap = (episode: SonarrLibraryEpisodeTable) => episode.hasFile === false && episode.monitored !== false;
    if (status !== 'continuing' && status !== 'running') return episodes.some(hasGap) ? 'partial' : 'present';

    const now = Date.now();
    const hasAired = (episode: SonarrLibraryEpisodeTable) =>
      episode.hasAired ?? (episode.airDateUtc !== null && Date.parse(episode.airDateUtc) <= now);
    const latestAiredSeason = Math.max(
      0,
      ...series.seasons.filter((season) => season.episodes.some(hasAired)).map((season) => season.number),
    );
    const hasAiredSeasonGap = series.seasons.some((season) =>
      season.number > 0
        ? season.number <= latestAiredSeason && season.episodes.some(hasGap)
        : season.episodes.some((episode) => hasAired(episode) && hasGap(episode)),
    );
    return hasAiredSeasonGap ? 'partial' : 'present';
  }

  protected readonly airStatusTone = airStatusTone;
  protected readonly fileStatusTone = fileStatusTone;
  protected readonly scoreTone = scoreTone;

  protected seasonAvailability(season: SonarrLibrarySeasonTable, series: SonarrLibrarySeriesTable) {
    const available = season.episodes.filter((episode) => episode.hasFile).length;
    const total = season.episodes.length;
    const monitored = series.monitored === false ? false : season.monitored;
    return {
      available,
      total,
      tone: availabilityTone(available, total, monitored),
      monitoringLabel: `${this.i18n.t('filter.monitored')}: ${this.monitoredLabel(monitored)}`,
    };
  }

  protected seriesAvailability(series: SonarrLibrarySeriesTable, kind: 'seasons' | 'episodes') {
    const episodes = series.seasons.flatMap((season) => season.episodes);
    const availableEpisodes = episodes.filter((episode) => episode.hasFile).length;
    const monitoredEpisodes = series.monitored
      ? series.seasons.reduce(
          (count, season) => count + (season.monitored ? season.episodes.filter((episode) => episode.monitored !== false).length : 0),
          0,
        )
      : 0;
    const available =
      kind === 'seasons' ? series.seasons.filter((season) => season.episodes.some((episode) => episode.hasFile)).length : availableEpisodes;
    const total = kind === 'seasons' ? series.seasons.length : episodes.length;
    const monitored =
      kind === 'seasons' ? series.seasons.filter((season) => series.monitored && season.monitored).length : monitoredEpisodes;
    return {
      available,
      total,
      tone: availabilityTone(availableEpisodes, episodes.length, series.monitored && monitoredEpisodes > 0),
      monitoringLabel: `${this.i18n.t('filter.monitored')}: ${monitored}/${total}`,
    };
  }

  protected instanceLinkLabel(name: string): string {
    return this.i18n.t('library.details.open', { name });
  }

  protected seasonNumberLabel(seasonNumber: number): string {
    return seasonNumber === 0 ? this.i18n.t('filter.episodeSpecial') : String(seasonNumber);
  }

  protected fileStatusLabel(hasFile: boolean | undefined): string {
    if (hasFile === undefined) return this.naLabel();
    return this.i18n.t(hasFile ? 'filter.filePresent' : 'filter.fileMissing');
  }

  protected airStatusLabel(status: string | undefined): string {
    return translateAirStatus(status, this.i18n);
  }

  protected monitoredLabel(monitored: boolean | undefined): string {
    if (monitored === undefined) return this.naLabel();
    return this.i18n.t(monitored ? 'library.details.yes' : 'library.details.no');
  }

  private optionalSelectValue(id: string): string | undefined {
    const filter = this.filterOptions().find((option) => option.id === id);
    return filter?.type === FilterOptionType.SELECT ? (filter.selectedValue ?? undefined) : undefined;
  }

  private videoBitrateBound(bound: 'minValue' | 'maxValue'): number | null {
    const value = numberRangeFilter('video-bitrate-range', this.filterOptions())[bound];
    return value === null ? null : value * 1_000_000;
  }

  private libraryMultiSelectFilterValues(id: string): string[] {
    const values = multiSelectFilterValues(id, this.filterOptions());
    return values.length === 0 ? [DEFAULT_FILTER_ALL] : values;
  }

  private instanceFilterValues(id: string): string[] {
    const filters: readonly FilterOption[] = this.filterOptions();
    return filters.some((filter) => filter.id === id) ? this.libraryMultiSelectFilterValues(id) : [];
  }

  private effectiveInstanceFilterValues(id: string): string[] {
    const filter = this.filterOptions().find((option) => option.id === id);
    if (filter?.type !== FilterOptionType.MULTISELECT) {
      return [];
    }
    if (filter.selectedValues.length === 0) {
      return [DEFAULT_FILTER_ALL];
    }
    if (filter.selectedValues.includes(DEFAULT_FILTER_ALL)) {
      return filter.exclude ? [] : [DEFAULT_FILTER_ALL];
    }
    if (!filter.exclude) {
      return [...filter.selectedValues];
    }
    return filter.options.filter((option) => !filter.selectedValues.includes(option.value)).map((option) => option.value);
  }

  private isEmptyInstanceExclusion(filter: FilterOption): boolean {
    const isInstanceFilter = filter.id === 'radarr-instance-filter' || filter.id === 'sonarr-instance-filter';
    return isInstanceFilter && filter.type === FilterOptionType.MULTISELECT && filter.selectedValues.length === 0;
  }

  private mergeFilterValues(a: string[] | undefined, b: string[] | undefined): string[] {
    const merged = new Map<string, string>();
    for (const value of [...(a ?? []), ...(b ?? [])]) {
      const key = value.toLowerCase();
      if (!merged.has(key)) merged.set(key, value);
    }
    return [...merged.values()].sort((a, b) => a.localeCompare(b));
  }

  private filterValueCount(filterId: string, value: string | null): number | undefined {
    if (value === null) return undefined;
    const filtered = this.filteredCounts();
    if (filtered !== null) return filtered[filterId]?.[value.toLowerCase()] ?? 0;
    const counts = this.arrInstanceFilters().counts?.[filterId];
    if (!counts) return undefined;
    return counts[value.toLowerCase()] ?? 0;
  }

  private mergeFilterCounts(a: LibraryFilterCounts | undefined, b: LibraryFilterCounts | undefined): LibraryFilterCounts {
    const merged = new Map<string, Map<string, number>>();
    for (const source of [a, b]) {
      for (const [filterId, counts] of Object.entries(source ?? {})) {
        const values = merged.get(filterId) ?? new Map<string, number>();
        for (const [value, count] of Object.entries(counts)) {
          const key = value.toLowerCase();
          values.set(key, (values.get(key) ?? 0) + count);
        }
        merged.set(filterId, values);
      }
    }
    return Object.fromEntries([...merged].map(([filterId, counts]) => [filterId, Object.fromEntries(counts)]));
  }

  private handelLoadError(error: unknown) {
    this.loadError.set(error instanceof Error && error.message ? error.message : this.i18n.t('common.error.loadData'));
    this.loading.set(false);
  }
}

function latestSeriesAirDate(item: MediaGridItem): string | null {
  const episodes = (item.seriesData?.seasons ?? []).flatMap((season) => season.episodes);

  return latestAirDate(episodes.map((episode) => episode.airDateUtc));
}

function isLibrarySortField(value: string | undefined): value is LibrarySortField {
  return value !== undefined && (Object.values(LibrarySortField) as string[]).includes(value);
}

function isLibrarySortDirection(value: string | undefined): value is LibrarySortDirection {
  return value !== undefined && (Object.values(LibrarySortDirection) as string[]).includes(value);
}
