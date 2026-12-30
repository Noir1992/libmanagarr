import { AppSettingsService } from '../../../services/app-settings.service';
import { Component, computed, inject, OnInit, Signal, signal, ChangeDetectionStrategy, WritableSignal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { firstValueFrom } from 'rxjs';
import { CanDeactivateWithPendingChanges } from '../../../interfaces/general/can-deactivate-with-pending-changes';
import { FeedbackState } from '../../../interfaces/general/feedback-state';
import { ScheduledTaskRow } from '../../../interfaces/settings/scheduled-task-row';
import { ScheduledTaskSettings } from '../../../interfaces/settings/scheduled-task-settings';
import { AppDatePipe } from '../../../pipes/app-date.pipe';
import { AppI18nService } from '../../../services/app-i18n.service';
import { ScheduledTaskService } from '../../../services/scheduled-task.service';
import { persistMatSort, restoreMatSort, sortByColumn, SortValue } from '../../../utils/table-sort-utils';
import { FeedbackIconWidget } from '../../../widgets/feedback-icon/feedback-icon.widget';
import { InfoIconWidget } from '../../../widgets/info-icon/info-icon.widget';
import { TaskEditorDialogComponent } from './task-editor-dialog/task-editor-dialog.component';
import { buildTaskRows, describeTaskRunSchedule } from './settings-tasks-tab.util';

const SORTABLE_TASK_COLUMNS: readonly string[] = ['name', 'lastRunAt', 'nextRunAt', 'enabled'];
const SORT_KEY: string = 'sort:settings:tasks';

// Tasks store their run dates either as ISO text or as parsed dates, and a never-run task has neither.
function taskDateValue(value: string | Date | null): number | null {
  if (!value) {
    return null;
  }

  const time: number = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function taskSortValue(row: ScheduledTaskRow, column: string): SortValue {
  switch (column) {
    case 'name':
      return row.name;
    case 'lastRunAt':
      return taskDateValue(row.lastAttempt?.startedAt ?? row.lastRunAt);
    case 'nextRunAt':
      return taskDateValue(row.nextRunAt);
    case 'enabled':
      return row.enabled ? 1 : 0;
    default:
      return null;
  }
}

@Component({
  selector: 'app-settings-tasks-tab-widget',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatDialogModule,
    MatSlideToggleModule,
    MatSortModule,
    MatTableModule,
    FeedbackIconWidget,
    InfoIconWidget,
    AppDatePipe,
  ],
  templateUrl: './settings-tasks-tab.widget.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './settings-tasks-tab.widget.scss',
})
export class SettingsTasksTabWidget implements OnInit, CanDeactivateWithPendingChanges {
  protected formatDuration(ms: number): string {
    const units = [
      [Math.floor(ms / 3600000), 'h'],
      [Math.floor(ms / 60000) % 60, 'min'],
      [Math.floor(ms / 1000) % 60, 's'],
      [ms % 1000, 'ms'],
    ] as const;
    return (
      units
        .filter(([value]) => value > 0)
        .map(([value, unit]) => value + ' ' + unit)
        .join(' ') || '0 ms'
    );
  }
  private readonly settings = inject(AppSettingsService);
  protected readonly i18n: AppI18nService = inject(AppI18nService);
  protected readonly taskService: ScheduledTaskService = inject(ScheduledTaskService);
  private readonly dialog: MatDialog = inject(MatDialog);

  protected readonly taskNameColumnLabel: Signal<string> = computed((): string => this.i18n.t('settings.tasks.table.name'));
  protected readonly taskLastRunLabel: Signal<string> = computed((): string => this.i18n.t('settings.tasks.lastRun'));
  protected readonly taskNextRunLabel: Signal<string> = computed((): string => this.i18n.t('settings.tasks.nextRun'));
  protected readonly taskEnabledColumnLabel: Signal<string> = computed((): string => this.i18n.t('settings.tasks.enabled'));
  protected readonly taskActionsColumnLabel: Signal<string> = computed((): string => this.i18n.t('settings.tasks.actions'));
  protected readonly taskEditLabel: Signal<string> = computed((): string => this.i18n.t('settings.tasks.edit'));
  protected readonly taskRunNowLabel: Signal<string> = computed((): string => this.i18n.t('settings.tasks.runNow'));
  protected readonly taskNoValueLabel: Signal<string> = computed((): string => this.i18n.t('common.na'));
  protected readonly taskRows: Signal<ScheduledTaskRow[]> = computed(() =>
    buildTaskRows(this.taskService.tasks(), this.i18n.t.bind(this.i18n)),
  );
  protected readonly sort: WritableSignal<Sort> = signal<Sort>(restoreMatSort(SORT_KEY, SORTABLE_TASK_COLUMNS));
  protected readonly taskTableRows: Signal<ScheduledTaskRow[]> = computed((): ScheduledTaskRow[] =>
    sortByColumn(this.taskRows(), this.sort(), this.settings.localeId(), taskSortValue),
  );

  protected onSortChanged(sort: Sort): void {
    this.sort.set(sort);
    persistMatSort(SORT_KEY, sort);
  }

  readonly taskColumns: readonly string[] = ['name', 'lastRunAt', 'nextRunAt', 'enabled', 'actions'];
  readonly tasksDescription: Signal<string> = computed((): string => this.i18n.t('settings.tasksTab.description'));
  readonly readOnlyTaskReason: Signal<string> = computed((): string => this.i18n.t('settings.tasks.readOnly.infoMessage'));

  ngOnInit(): void {
    void this.initializeScheduledTasksAsync();
  }

  canDeactivate(): boolean {
    return true;
  }

  protected isTaskDateValue(value: string | Date | null): value is Date {
    return value instanceof Date;
  }

  protected async openTaskEditorAsync(row: ScheduledTaskSettings): Promise<void> {
    const dialogRef: MatDialogRef<TaskEditorDialogComponent, boolean | undefined> = this.dialog.open<
      TaskEditorDialogComponent,
      ScheduledTaskSettings,
      boolean | undefined
    >(TaskEditorDialogComponent, {
      width: '720px',
      maxWidth: 'calc(100vw - 24px)',
      data: row,
    });

    await firstValueFrom(dialogRef.afterClosed());
  }

  protected async toggleTaskEnabledAsync(row: ScheduledTaskSettings, enabled: boolean): Promise<void> {
    if (row.readOnly || !row.canDisable || this.taskFeedback(row) === 'loading') return;
    try {
      await this.taskService.save({ ...row, enabled });
    } catch {
      /* Per-task error is rendered beside the row. */
    }
  }

  protected async runTaskNowAsync(row: ScheduledTaskSettings): Promise<void> {
    try {
      await this.taskService.run(row.taskKey);
    } catch {
      /* Per-task error is rendered beside the row. */
    }
  }

  protected taskInfoMessage(row: ScheduledTaskRow): string {
    return `${this.readOnlyTaskReason()} ${describeTaskRunSchedule(row, this.i18n.t.bind(this.i18n), (hour, minute) => this.settings.formatDate(new Date(2000, 0, 1, hour, minute), 'shortTime'))}`;
  }

  protected taskFeedback(row: ScheduledTaskSettings): FeedbackState {
    const state = this.taskService.states()[row.taskKey];
    if (state?.saving || state?.running) return 'loading';
    if (state?.error) return 'error';
    return state?.success ? 'success' : null;
  }

  private async initializeScheduledTasksAsync(): Promise<void> {
    try {
      await this.taskService.load();
    } catch {
      /* The load error is rendered above the table. */
    }
  }
}
