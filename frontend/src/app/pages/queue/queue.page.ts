import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { MatTableModule } from '@angular/material/table';
import { ArrApplicationKind } from '../../interfaces/general/arr-application-kind';
import { QueueEntry, QueueInstanceStatus, QueueState } from '../../interfaces/queue/queue-entry';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { FileSizeService } from '../../services/file-size.service';
import { QueueApiService } from '../../services/queue-api.service';
import { InfoIconWidget } from '../../widgets/info-icon/info-icon.widget';
import { LoadingErrorSectionWidget } from '../../widgets/sections/loading-error-section/loading-error-section.widget';
import { LoadingSectionWidget } from '../../widgets/sections/loading-section/loading-section.widget';
import { NoArrInstancesConfiguredSectionWidget } from '../../widgets/sections/no-arr-instances-configured-section/no-arr-instances-configured-section.widget';
import {
  episodeCode,
  isDelayed,
  QUEUE_COLUMN_LABEL_KEYS,
  QUEUE_MOVIE_COLUMNS,
  QUEUE_SERIES_COLUMNS,
  QUEUE_STATE_LABEL_KEYS,
  QUEUE_STATE_TONES,
  QueueStateTone,
  queueReasons,
  queueTitle,
} from './queue.utils';

// The backend publishes a new state every 30 seconds; reading more often would only repeat the same answer.
const POLL_INTERVAL_MS: number = 30_000;

interface QueueRow {
  readonly key: string;
  readonly title: string;
  readonly instanceName: string | null;
  readonly year: string;
  readonly episode: string;
  readonly languages: string;
  readonly quality: string;
  readonly score: string;
  readonly formatNames: readonly string[];
  readonly size: string;
  readonly state: QueueState;
  readonly tone: QueueStateTone;
  readonly stateLabel: string;
  readonly statusHint: string | null;
}

interface QueueTable {
  readonly application: ArrApplicationKind;
  readonly heading: string;
  readonly columns: readonly string[];
  readonly notConfigured: boolean;
  readonly loading: boolean;
  readonly errorText: string | null;
  readonly staleTexts: readonly string[];
  readonly rows: readonly QueueRow[];
}

@Component({
  selector: 'app-queue-page',
  imports: [
    NgTemplateOutlet,
    MatTableModule,
    InfoIconWidget,
    LoadingErrorSectionWidget,
    LoadingSectionWidget,
    NoArrInstancesConfiguredSectionWidget,
  ],
  templateUrl: './queue.page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './queue.page.scss',
})
export class QueuePage implements OnInit, OnDestroy {
  private readonly queueApi: QueueApiService = inject(QueueApiService);
  private readonly appSettingsService: AppSettingsService = inject(AppSettingsService);
  private readonly fileSize: FileSizeService = inject(FileSizeService);
  private readonly i18n: AppI18nService = inject(AppI18nService);
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private documentVisible: boolean = true;
  private requestInFlight: boolean = false;

  protected readonly instances: WritableSignal<readonly QueueInstanceStatus[]> = signal<readonly QueueInstanceStatus[]>([]);
  protected readonly received: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly loadError: WritableSignal<string | null> = signal<string | null>(null);

  protected readonly title = computed((): string => this.i18n.t('queue.title'));
  protected readonly description = computed((): string => this.i18n.t('queue.description'));
  protected readonly emptyText = computed((): string => this.i18n.t('queue.empty'));
  protected readonly scoreDetailsLabel = computed((): string => this.i18n.t('queue.score.details'));
  protected readonly statusDetailsLabel = computed((): string => this.i18n.t('queue.status.details'));

  protected readonly tables = computed((): readonly QueueTable[] => [
    this.buildTable('Radarr', this.i18n.t('queue.movies'), QUEUE_MOVIE_COLUMNS),
    this.buildTable('Sonarr', this.i18n.t('queue.series'), QUEUE_SERIES_COLUMNS),
  ]);

  // Radarr above, Sonarr below: the same order the two tables were asked for.
  protected readonly movieTable = computed((): QueueTable => this.tables()[0]);
  protected readonly seriesTable = computed((): QueueTable => this.tables()[1]);

  ngOnInit(): void {
    this.load();
    this.pollTimer = setInterval((): void => {
      if (this.documentVisible) {
        this.load();
      }
    }, POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  ngOnDestroy(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
    }

    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  protected columnLabel(column: string): string {
    return this.i18n.t(QUEUE_COLUMN_LABEL_KEYS[column]);
  }

  private buildTable(application: ArrApplicationKind, heading: string, columns: readonly string[]): QueueTable {
    const configured: readonly QueueInstanceStatus[] = this.instances().filter(
      (instance: QueueInstanceStatus): boolean => instance.application === application,
    );
    const showInstanceName: boolean = configured.length > 1;
    const failed: readonly QueueInstanceStatus[] = configured.filter(
      (instance: QueueInstanceStatus): boolean => !instance.loaded && instance.error !== null,
    );
    // Nothing has landed yet, so the tables may not claim that no instance is configured.
    const pageLoading: boolean = !this.received() && this.loadError() === null;
    const pending: boolean =
      pageLoading ||
      (configured.length > 0 && configured.every((instance: QueueInstanceStatus): boolean => !instance.loaded && instance.error === null));

    return {
      application,
      heading,
      columns,
      notConfigured: !pageLoading && configured.length === 0,
      loading: pending,
      errorText:
        failed.length === 0
          ? null
          : this.i18n.t('queue.instanceError', {
              names: failed.map((instance: QueueInstanceStatus): string => instance.name).join(', '),
            }),
      staleTexts: configured
        .filter((instance: QueueInstanceStatus): boolean => instance.stale && instance.fetchedAt !== null)
        .map((instance: QueueInstanceStatus): string => {
          const time: string = this.appSettingsService.formatDate(new Date(instance.fetchedAt!), 'medium');
          const note: string = this.i18n.t('queue.stale', { time });
          return showInstanceName ? `${instance.name}: ${note}` : note;
        }),
      rows: configured.flatMap((instance: QueueInstanceStatus): QueueRow[] =>
        instance.entries.map((entry: QueueEntry): QueueRow => this.row(entry, instance, showInstanceName)),
      ),
    };
  }

  private row(entry: QueueEntry, instance: QueueInstanceStatus, showInstanceName: boolean): QueueRow {
    const na: string = this.i18n.t('common.na');
    return {
      key: `${instance.application}:${instance.instanceId}:${entry.queueId}`,
      title: queueTitle(entry) ?? na,
      instanceName: showInstanceName ? instance.name : null,
      year: entry.year === null ? na : String(entry.year),
      episode: episodeCode(entry) ?? na,
      languages: entry.languages.length === 0 ? na : entry.languages.join(', '),
      quality: entry.quality ?? na,
      // A scored zero stays a zero on its own; only an unreported score reads as not available.
      score: entry.customFormatScore === null ? na : String(entry.customFormatScore),
      formatNames: entry.customFormatNames,
      size: entry.size === null ? na : this.fileSize.format(entry.size),
      state: entry.state,
      tone: QUEUE_STATE_TONES[entry.state],
      stateLabel: this.i18n.t(QUEUE_STATE_LABEL_KEYS[entry.state]),
      statusHint: this.statusHint(entry),
    };
  }

  // Reasons, the known end of a delay and the raw value of an unknown status, deduplicated per row.
  private statusHint(entry: QueueEntry): string | null {
    const lines: string[] = [];
    if (isDelayed(entry)) {
      const until: Date | null = entry.details.delayedUntil ? new Date(entry.details.delayedUntil) : null;
      lines.push(
        until !== null && Number.isFinite(until.getTime())
          ? this.i18n.t('downloadStatus.delayedUntil', { time: this.appSettingsService.formatDate(until, 'medium') })
          : this.i18n.t('downloadStatus.delayEndUnknown'),
      );
    }

    const reasons: readonly string[] = queueReasons(entry);
    if (reasons.length > 0) {
      lines.push(this.i18n.t('downloadStatus.reason', { reason: reasons.join('\n') }));
    }

    if (entry.state === 'unknown' && entry.details.status !== null && entry.details.status !== undefined) {
      lines.push(this.i18n.t('queue.status.raw', { status: entry.details.status }));
    }

    return lines.length === 0 ? null : lines.join('\n');
  }

  private load(): void {
    if (this.requestInFlight) {
      return;
    }

    this.requestInFlight = true;
    this.queueApi.fetchQueue().subscribe({
      next: (response) => {
        this.requestInFlight = false;
        this.instances.set(response.instances);
        this.loadError.set(null);
        this.received.set(true);
      },
      error: () => {
        this.requestInFlight = false;
        this.loadError.set(this.i18n.t('common.error.loadData'));
      },
    });
  }

  private readonly onVisibilityChange = (): void => {
    const wasHidden: boolean = !this.documentVisible;
    this.documentVisible = document.visibilityState === 'visible';
    if (this.documentVisible && wasHidden) {
      this.load();
    }
  };
}
