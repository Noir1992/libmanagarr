import { DialogHeaderWidget } from '../../widgets/dialog-header.widget';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { expandTimeline, WatchTimeline } from './watch-timeline';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal, TemplateRef } from '@angular/core';
import { firstValueFrom, forkJoin } from 'rxjs';
import { FilterOptionType } from '../../enums/filter-option-type';
import { FilterOption } from '../../interfaces/filter-option';
import { AppI18nService } from '../../services/app-i18n.service';
import { SymlinkLiveService } from '../../services/symlink-live.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { buildDefaultHistoryDateRange } from '../../utils/library-trend-date-range-utils';
import { InfoIconWidget } from '../../widgets/info-icon/info-icon.widget';
import { PageFilterWidget } from '../../widgets/page-filter/page-filter.widget';
import { LoadingSectionWidget } from '../../widgets/sections/loading-section/loading-section.widget';
import { NoArrInstancesConfiguredSectionWidget } from '../../widgets/sections/no-arr-instances-configured-section/no-arr-instances-configured-section.widget';
import { NoDataSectionWidget } from '../../widgets/sections/no-data-section/no-data-section.widget';
import { TrendChartWidget } from '../../widgets/trend-chart/trend-chart.widget';
import { buildWatchChart, charts, count, percentage, percentageFormat, WatchPoint } from './watch-trend';

interface PlaybackHistoryStatus {
  connected: boolean;
  hasHistory: boolean;
  lastObserved: string | null;
}

@Component({
  selector: 'app-watch-trend-page',
  imports: [
    DialogHeaderWidget,
    MatButtonModule,
    MatDialogModule,
    NoArrInstancesConfiguredSectionWidget,
    NoDataSectionWidget,
    TrendChartWidget,
    PageFilterWidget,
    LoadingSectionWidget,
    InfoIconWidget,
  ],
  templateUrl: './watch-trend.page.html',
  styleUrl: './watch-trend.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WatchTrendPage implements OnInit {
  private readonly live = inject(SymlinkLiveService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly http = inject(HttpClient);
  private readonly settings = inject(AppSettingsService);
  protected readonly i18n = inject(AppI18nService);
  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  private readonly dialogs = inject(MatDialog);
  protected readonly status = signal<PlaybackHistoryStatus | null>(null);
  protected readonly needsConnection = computed(() => {
    const status = this.status();
    return status !== null && !status.connected && !status.hasHistory;
  });
  protected readonly isFiltered = signal(false);
  protected readonly disconnected = computed(() => {
    const status = this.status();
    return status?.hasHistory && !status.connected && status.lastObserved
      ? this.i18n.t('watch.disconnected', { date: this.settings.formatDate(status.lastObserved, 'short') })
      : null;
  });
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal(false);
  private readonly points = signal<WatchPoint[]>([]);
  protected readonly latest = computed(() => this.points().at(-1));
  private readonly defaults = buildDefaultHistoryDateRange();
  private range: { startDate: Date | null; endDate: Date | null } = {
    startDate: new Date(this.defaults.startDate + 'T00:00:00'),
    endDate: new Date(this.defaults.endDate + 'T23:59:59.999'),
  };
  private sequence = 0;
  protected readonly filters = computed<FilterOption[]>(() => [
    {
      id: 'date-range',
      type: FilterOptionType.DATE_TIME_RANGE,
      label: this.i18n.t('libraryTrend.filter.range'),
      ...this.range,
      persist: false,
      onChanged: (value: { startDate: Date | null; endDate: Date | null }) => {
        this.range = value;
        void this.load();
      },
    },
  ]);
  protected readonly overview = computed(() => {
    const totals = this.latest()?.library;
    if (!totals) return [];
    const all = count(totals, 'total');
    const format = percentageFormat(this.i18n.locale());
    return [
      { title: this.i18n.t('watch.watchedFiles'), value: all },
      { title: this.i18n.t('watch.watchedMovies'), value: totals.movies },
      { title: this.i18n.t('watch.watchedEpisodes'), value: totals.episodes },
    ].map(({ title, value }) => ({
      title,
      ratio: percentage(value, format),
      counts: value.watched + ' / ' + value.total,
      progress: value.total ? (100 * value.watched) / value.total : 0,
    }));
  });
  protected readonly models = computed(() =>
    this.points().length
      ? charts.map(([title, scope, metric], index) => ({
          title: this.i18n.t(title),
          id: `watch-${index}` as const,
          chart: buildWatchChart(this.points(), scope, metric, this.i18n, (value) => this.settings.formatDate(value, 'short')),
        }))
      : [],
  );
  ngOnInit() {
    this.destroyRef.onDestroy(this.live.subscribeArea('watch', () => this.load(true)));
  }
  protected async deleteHistory(template: TemplateRef<unknown>) {
    const dialog = this.dialogs.open(template, { width: '440px', maxWidth: '95vw', panelClass: 'libmanagarr-dialog-panel' });
    if ((await firstValueFrom(dialog.afterClosed())) !== true) return;
    this.deleting.set(true);
    this.deleteError.set(false);
    try {
      await firstValueFrom(this.http.delete('/api/playback/history'));
      await this.load();
    } catch {
      this.deleteError.set(true);
    } finally {
      this.deleting.set(false);
    }
  }

  private async load(background = false) {
    const request = ++this.sequence;
    const params: Record<string, string> = {};
    if (this.range.startDate) params['start'] = this.range.startDate.toISOString();
    if (this.range.endDate) params['end'] = this.range.endDate.toISOString();
    if (!background) this.loading.set(true);
    this.error.set(false);
    try {
      const [timeline, status] = await firstValueFrom(
        forkJoin([
          this.http.get<WatchTimeline>('/api/playback/timeline', { params }),
          this.http.get<PlaybackHistoryStatus>('/api/playback/status'),
        ]),
      );
      if (request === this.sequence) {
        this.points.set(expandTimeline(timeline));
        this.status.set(status);
        if (status.connected || !status.hasHistory) this.deleteError.set(false);
      }
    } catch {
      if (request === this.sequence && (!background || !this.points().length)) this.error.set(true);
    } finally {
      if (request === this.sequence) this.loading.set(false);
    }
  }
}
