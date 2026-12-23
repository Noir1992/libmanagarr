import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { QueueAction, QueueGrab, QueueIssue, QueueRowResult } from '../../interfaces/queue/queue-action';
import { QueueActionDialogComponent, QueueDialogData } from './queue-action-dialog/queue-action-dialog.component';
import { firstValueFrom, Subscription } from 'rxjs';
import { QueueEntry, QueueInstanceStatus, QueueState } from '../../interfaces/queue/queue-entry';
import { AppI18nService } from '../../services/app-i18n.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { FileSizeService } from '../../services/file-size.service';
import { QueueApiService } from '../../services/queue-api.service';
import { QueueRefreshService } from '../../services/queue-refresh.service';
import { persistMatSort, restoreMatSort } from '../../utils/table-sort-utils';
import { InfoIconWidget } from '../../widgets/info-icon/info-icon.widget';
import { LoadingErrorSectionWidget } from '../../widgets/sections/loading-error-section/loading-error-section.widget';
import { LoadingSectionWidget } from '../../widgets/sections/loading-section/loading-section.widget';
import { NoArrInstancesConfiguredSectionWidget } from '../../widgets/sections/no-arr-instances-configured-section/no-arr-instances-configured-section.widget';
import { queueComparator } from './queue-sort';
import {
  episodeCode,
  isDelayed,
  QUEUE_COLUMN_LABEL_KEYS,
  QUEUE_MOVIE_COLUMNS,
  QUEUE_SERIES_COLUMNS,
  QUEUE_STATE_LABEL_KEYS,
  QUEUE_STATE_TONES,
  QueueStateTone,
  queueProgress,
  queueReasons,
  queueTitle,
} from './queue.utils';

function rowKey(instance: QueueInstanceStatus, id: number): string {
  return [instance.application, instance.instanceId, id].join(':');
}

interface QueueRow {
  readonly key: string;
  readonly grab: QueueGrab | null;
  readonly title: string;
  readonly libraryLink: { instance: string; movie?: number; series?: number } | null;
  readonly instanceName: string | null;
  readonly year: string;
  readonly episode: string;
  readonly languages: readonly string[];
  readonly quality: string;
  readonly score: string;
  readonly formatNames: readonly string[];
  readonly progress: number | null;
  readonly progressLabel: string;
  readonly state: QueueState;
  readonly tone: QueueStateTone;
  readonly stateLabel: string;
  readonly statusHint: string | null;
}

type QueueApplication = 'Radarr' | 'Sonarr';
const SORT_KEYS = { Radarr: 'sort:queue:radarr', Sonarr: 'sort:queue:sonarr' };

interface QueueTable {
  readonly application: QueueApplication;
  readonly sort: Sort;
  readonly heading: string;
  readonly selectable: readonly string[];
  readonly selected: readonly string[];
  readonly columns: readonly string[];
  readonly notConfigured: boolean;
  readonly empty: boolean;
  readonly loading: boolean;
  readonly errorText: string | null;
  readonly staleTexts: readonly string[];
  readonly rows: readonly QueueRow[];
}

@Component({
  selector: 'app-queue-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatCheckbox,
    MatIconModule,
    MatSortModule,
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
  protected readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly updates = inject(QueueRefreshService);
  private readonly lifetime = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  protected readonly selection = signal(new Set<string>());
  protected readonly issues = signal(new Map<string, QueueIssue | 'running' | 'grabbing'>());
  private subscription?: Subscription;
  protected readonly trackRow = (_index: number, row: QueueRow): string => row.key;

  protected readonly instances: WritableSignal<readonly QueueInstanceStatus[]> = signal<readonly QueueInstanceStatus[]>([]);
  protected readonly received: WritableSignal<boolean> = signal<boolean>(false);
  protected readonly loadError: WritableSignal<string | null> = signal<string | null>(null);

  protected readonly title = computed((): string => this.i18n.t('queue.title'));
  protected readonly description = computed((): string => this.i18n.t('queue.description'));
  protected readonly emptyText = computed((): string => this.i18n.t('queue.empty'));
  protected readonly unavailable = computed((): string => this.i18n.t('common.na'));
  protected readonly scoreDetailsLabel = computed((): string => this.i18n.t('queue.score.details'));
  protected readonly statusDetailsLabel = computed((): string => this.i18n.t('queue.status.details'));

  private readonly sorts = {
    Radarr: signal(restoreMatSort(SORT_KEYS.Radarr, QUEUE_MOVIE_COLUMNS)),
    Sonarr: signal(restoreMatSort(SORT_KEYS.Sonarr, QUEUE_SERIES_COLUMNS)),
  };
  protected readonly movieTable = computed(() => this.buildTable('Radarr', this.i18n.t('queue.movies'), QUEUE_MOVIE_COLUMNS));
  protected readonly seriesTable = computed(() => this.buildTable('Sonarr', this.i18n.t('queue.series'), QUEUE_SERIES_COLUMNS));

  ngOnInit(): void {
    this.subscription = this.updates.watch(
      () => this.queueApi.fetchQueue(),
      (response) => {
        this.instances.set(response.instances);
        const live = new Set(response.instances.flatMap((instance) => instance.entries.map((row) => rowKey(instance, row.queueId))));
        this.selection.update((keys) => new Set([...keys].filter((key) => live.has(key))));
        this.issues.update((issues) => new Map([...issues].filter(([key]) => live.has(key))));
        this.loadError.set(null);
        this.received.set(true);
      },
      () => this.loadError.set(this.i18n.t('common.error.loadData')),
    );
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }

  protected toggle(keys: readonly string[], checked: boolean): void {
    const next = new Set(this.selection());
    for (const key of keys) {
      if (checked) next.add(key);
      else next.delete(key);
    }
    this.selection.set(next);
  }

  protected toggleTable(table: QueueTable): void {
    this.toggle(table.selectable, table.selected.length !== table.selectable.length);
  }

  protected busy(key: string): boolean {
    const issue = this.issues().get(key);
    return issue === 'running' || issue === 'grabbing';
  }

  protected message(key: string): string {
    const issue = this.issues().get(key);
    return issue && issue !== 'grabbing' ? this.i18n.t(`queue.${issue}`) : '';
  }

  protected async download(row: QueueRow): Promise<void> {
    if (!row.grab || this.busy(row.key)) return;
    this.toggle([row.key], false);
    this.issues.update((issues) => new Map(issues).set(row.key, 'grabbing'));
    try {
      await firstValueFrom(this.queueApi.grab(row.grab));
      this.issues.update((issues) => {
        if (issues.get(row.key) !== 'grabbing') return issues;
        const next = new Map(issues);
        next.delete(row.key);
        return next;
      });
    } catch {
      if (this.issues().get(row.key) === 'grabbing') {
        this.issues.update((issues) => new Map(issues).set(row.key, 'grabFailed'));
      }
    }
  }

  protected open(action: QueueAction, keys: readonly string[]): void {
    const targets = new Set(keys);
    const selections = this.instances()
      .map((instance) => ({
        instance,
        queueIds: instance.entries
          .map((row) => row.queueId)
          .filter((id) => !this.busy(rowKey(instance, id)))
          .filter((id) => targets.has(rowKey(instance, id))),
      }))
      .filter((group) => group.queueIds.length);
    if (!selections.length) return;
    this.dialog.open<QueueActionDialogComponent, QueueDialogData>(QueueActionDialogComponent, {
      width: action === 'cancel' ? '34rem' : '74rem',
      maxWidth: '96vw',
      maxHeight: '96dvh',
      data: { action, selections, lifetime: this.lifetime, report: (result) => this.report(result) },
    });
  }

  private report({ instance, queueIds, issue }: QueueRowResult): void {
    const live = this.instances().find((i) => i.application === instance.application && i.instanceId === instance.instanceId);
    const keys = queueIds.filter((id) => live?.entries.some((row) => row.queueId === id)).map((id) => rowKey(instance, id));
    if (issue !== 'running') this.toggle(keys, !!issue);
    const issues = new Map(this.issues());
    for (const key of keys) {
      if (issue) issues.set(key, issue);
      else issues.delete(key);
    }
    this.issues.set(issues);
  }

  protected columnLabel(column: string): string {
    return this.i18n.t(QUEUE_COLUMN_LABEL_KEYS[column]);
  }

  protected sortChanged(application: QueueApplication, sort: Sort): void {
    this.sorts[application].set(sort);
    persistMatSort(SORT_KEYS[application], sort);
  }

  private buildTable(application: QueueApplication, heading: string, columns: readonly string[]): QueueTable {
    const configured: readonly QueueInstanceStatus[] = this.instances().filter(
      (instance: QueueInstanceStatus): boolean => instance.application === application,
    );
    const showInstanceName: boolean = configured.length > 1;
    const failed: readonly QueueInstanceStatus[] = configured.filter(
      (instance: QueueInstanceStatus): boolean => !instance.loaded && instance.error !== null,
    );
    // Nothing has landed yet, so the tables may not claim that no instance is configured.
    const pageLoading: boolean = !this.received() && this.loadError() === null;
    const pending = configured.some((instance) => !instance.loaded && instance.error === null);
    const sort = this.sorts[application]();
    const compare = queueComparator(sort, this.appSettingsService.localeId());
    const entries = configured.flatMap((instance) => instance.entries.map((entry) => ({ entry, instance })));
    entries.sort((a, b) => compare(a.entry, b.entry));

    const rows = entries.map(({ entry, instance }) => this.row(entry, instance, showInstanceName));
    const selectable = rows.map((row) => row.key).filter((key) => this.issues().get(key) !== 'grabbing');
    return {
      application,
      sort,
      heading,
      columns: [
        'select',
        ...(showInstanceName ? columns.flatMap((column) => (column === 'status' ? [column, 'instance'] : [column])) : columns),
        'actions',
      ],
      selectable,
      selected: selectable.filter((key) => this.selection().has(key)),
      notConfigured: !pageLoading && configured.length === 0,
      loading: pageLoading || pending,
      empty:
        configured.length > 0 &&
        configured.every((instance) => instance.loaded && !instance.stale && !instance.error && !instance.entries.length),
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
      rows,
    };
  }

  private row(entry: QueueEntry, instance: QueueInstanceStatus, showInstanceName: boolean): QueueRow {
    const na = this.unavailable();
    const progress = queueProgress(entry);
    const total = entry.size === null ? na : this.fileSize.format(entry.size);
    return {
      key: rowKey(instance, entry.queueId),
      grab:
        entry.state === 'delayed' && instance.connectionId
          ? {
              application: instance.application,
              instanceId: instance.instanceId,
              connectionId: instance.connectionId,
              queueId: entry.queueId,
              releaseTitle: entry.releaseTitle,
            }
          : null,
      title: queueTitle(entry) ?? na,
      libraryLink:
        entry.mediaId && entry.mediaId > 0
          ? { instance: instance.instanceId, [instance.application === 'Sonarr' ? 'series' : 'movie']: entry.mediaId }
          : null,
      instanceName: showInstanceName ? instance.name : null,
      year: entry.year === null ? na : String(entry.year),
      episode: episodeCode(entry) ?? na,
      languages: entry.languages,
      quality: entry.quality ?? na,
      // A scored zero stays a zero on its own; only an unreported score reads as not available.
      score: entry.customFormatScore === null ? na : String(entry.customFormatScore),
      formatNames: entry.customFormatNames,
      progress: progress?.percent ?? null,
      progressLabel: progress ? `${this.fileSize.format(progress.downloaded)} / ${total}` : total,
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
}
