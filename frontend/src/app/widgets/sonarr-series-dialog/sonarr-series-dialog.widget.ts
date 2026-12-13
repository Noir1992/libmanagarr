import { AppDatePipe } from '../../pipes/app-date.pipe';
import { AppSettingsService } from '../../services/app-settings.service';
import { ChangeDetectionStrategy, Component, computed, inject, LOCALE_ID, signal, Signal, WritableSignal } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef, MatDialog } from '@angular/material/dialog';
import { MediaDetailData } from '../../interfaces/general/media-detail-data';
import { MediaDetailsDialogWidget } from '../media-details-dialog/media-details-dialog.widget';
import { MediaGridDetailTone, MediaGridItem } from '../../interfaces/general/media-grid-item';
import { LibraryStatus } from '../../interfaces/library/library-status';
import { FileSizeService } from '../../services/file-size.service';
import { AppI18nService } from '../../services/app-i18n.service';
import { TranslationKey } from '../../services/i18n/_i18n-key';
import { airStatusLabel } from '../../utils/air-status-label.util';
import { airStatusTone, libraryStatusTone } from '../../utils/media-status-tone.util';
import { specialsLast } from '../../utils/media-detail-utils';
import { DownloadActivityWidget } from '../download-activity/download-activity.widget';

@Component({
  selector: 'app-sonarr-series-dialog',
  imports: [AppDatePipe, MatDialogModule, MatIconButton, DownloadActivityWidget],
  templateUrl: './sonarr-series-dialog.widget.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './sonarr-series-dialog.widget.scss',
})
export class SonarrSeriesDialogWidget {
  protected readonly fileSize = inject(FileSizeService);
  protected readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly dialogRef: MatDialogRef<SonarrSeriesDialogWidget> = inject(MatDialogRef<SonarrSeriesDialogWidget>);
  private readonly dialog = inject(MatDialog);
  private readonly locale = inject(LOCALE_ID);
  private readonly settings = inject(AppSettingsService);
  private readonly initialData: MediaGridItem = inject(MAT_DIALOG_DATA);
  get data(): MediaGridItem {
    return this.initialData.liveData?.() ?? this.initialData;
  }

  protected readonly seasons = computed(() =>
    specialsLast(this.data.seriesData?.seasons ?? []).map((season) => {
      const available = season.episodes.filter((episode) => episode.hasFile).length;
      const total = season.episodes.length;
      const monitored = this.data.seriesData?.monitored === false ? false : season.monitored;
      let monitoringLabel = this.i18n.t('common.na');
      if (monitored !== undefined) {
        monitoringLabel = this.i18n.t(monitored ? 'library.details.yes' : 'library.details.no');
      }
      // Match Sonarr's season labels: complete, unmonitored, empty, missing.
      let tone = 'neutral';
      if (available === total && total > 0) {
        tone = 'success';
      } else if (monitored === false) {
        tone = 'warning';
      } else if (total > 0 && monitored === true) {
        tone = 'danger';
      }
      return {
        ...season,
        available,
        total,
        tone,
        monitoringLabel: `${this.i18n.t('filter.monitored')}: ${monitoringLabel}`,
      };
    }),
  );

  protected readonly seriesRows = computed(() => {
    const series = this.data.seriesData;
    const na = this.i18n.t('common.na');
    const row = (key: TranslationKey, value: string | undefined, tone?: MediaGridDetailTone) => ({
      key,
      label: this.i18n.t(key),
      value: value || na,
      tone,
    });
    const flag = (value: boolean | undefined, yes: TranslationKey, no: TranslationKey) =>
      value === undefined ? na : this.i18n.t(value ? yes : no);
    return [
      row('filter.airStatus', airStatusLabel(series?.status, this.i18n), airStatusTone(series?.status)),
      row('filter.fileStatus', this.libraryStatusLabel(series?.libraryStatus), libraryStatusTone(series?.libraryStatus)),
      row('filter.genres', series?.genres?.join(', ')),
      row('common.column.instance', series?.instanceName),
      row('filter.seriesMonitored', flag(series?.monitored, 'library.details.yes', 'library.details.no')),
      row('filter.addedRange', series?.addedAt ? this.settings.formatDate(series.addedAt, 'medium') : na),
      row('library.details.totalSize', this.data.size == null ? na : this.fileSize.format(this.data.size, this.locale)),
      row('common.column.profile', series?.qualityProfileName),
      row('filter.tags', series?.tags?.join(', ')),
    ];
  });
  protected libraryStatusLabel(status: LibraryStatus | undefined): string {
    switch (status) {
      case 'present':
        return this.i18n.t('filter.filePresent');
      case 'partial':
        return this.i18n.t('filter.filePartial');
      case 'missing':
        return this.i18n.t('filter.fileMissing');
      default:
        return this.i18n.t('common.na');
    }
  }

  protected readonly seasonLabel: Signal<string> = computed(() => this.i18n.t('common.column.season'));
  protected readonly episodeLabel: Signal<string> = computed(() => this.i18n.t('common.column.episode'));
  protected readonly titleLabel: Signal<string> = computed(() => this.i18n.t('common.column.title'));
  protected readonly airDateLabel: Signal<string> = computed(() => this.i18n.t('common.column.airDate'));
  protected readonly naLabel: Signal<string> = computed(() => this.i18n.t('common.na'));
  protected readonly closeButtonLabel: Signal<string> = computed(() => this.i18n.t('common.close'));

  protected readonly expandedSeasons: WritableSignal<Set<number>> = signal(new Set<number>());

  protected openEpisode(details: MediaDetailData | undefined): void {
    if (!details) return;
    this.dialog.open(MediaDetailsDialogWidget, {
      data: {
        ...details,
        liveData: () =>
          this.data.seriesData?.seasons
            .find((season) => season.number === details.seasonNumber)
            ?.episodes.find((episode) => episode.number === details.episodeNumber)?.details,
      },
      width: '700px',
      maxWidth: '95vw',
    });
  }

  protected seasonTitle(seasonNumber: number): string {
    return seasonNumber === 0 ? this.i18n.t('filter.episodeSpecial') : `${this.seasonLabel()} ${seasonNumber}`;
  }

  protected instanceLinkLabel(name: string): string {
    return this.i18n.t('library.details.open', { name });
  }

  protected close(): void {
    this.dialogRef.close();
  }

  protected toggleSeason(seasonNumber: number): void {
    this.expandedSeasons.update((set) => {
      const next = new Set(set);
      if (next.has(seasonNumber)) {
        next.delete(seasonNumber);
      } else {
        next.add(seasonNumber);
      }
      return next;
    });
  }

  protected isSeasonExpanded(seasonNumber: number): boolean {
    return this.expandedSeasons().has(seasonNumber);
  }
}
