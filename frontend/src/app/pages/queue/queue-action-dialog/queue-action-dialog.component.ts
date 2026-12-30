import { DialogHeaderWidget } from '../../../widgets/dialog-header.widget';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, inject, OnInit, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import {
  ImportOptions,
  QueueAction,
  QueueIssue,
  QueueOption,
  QueueOutcome,
  QueuePreview,
  QueueSelection,
} from '../../../interfaces/queue/queue-action';
import { AppI18nService } from '../../../services/app-i18n.service';
import { QueueActionMonitor } from '../../../services/queue-action-monitor';
import { QueueApiService } from '../../../services/queue-api.service';
import { FeedbackIconWidget } from '../../../widgets/feedback-icon/feedback-icon.widget';
import { InfoIconWidget } from '../../../widgets/info-icon/info-icon.widget';
import { FileChoice, QueueImportTableComponent } from '../queue-import-table/queue-import-table.component';
import { episodeCode } from '../queue.utils';

export interface QueueDialogData {
  action: QueueAction;
  selections: QueueSelection[];
  lifetime: DestroyRef;
  monitor: QueueActionMonitor;
}

interface Group extends QueuePreview {
  files: FileChoice[];
  checking: boolean;
  items: string[];
  outcome?: QueueOutcome;
}
interface Section extends QueueSelection {
  groups: Group[];
  options: ImportOptions | null;
}

function issue(error: unknown): QueueIssue {
  return error instanceof HttpErrorResponse && error.status === 409 ? error.error.code : 'unavailable';
}

@Component({
  selector: 'app-queue-action-dialog',
  host: { '(keydown.escape)': '!sending && !$event.defaultPrevented && dialog.close()' },
  imports: [
    DialogHeaderWidget,
    MatDialogModule,
    MatButtonModule,
    MatSelectModule,
    MatSlideToggleModule,
    InfoIconWidget,
    FeedbackIconWidget,
    QueueImportTableComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './queue-action-dialog.component.html',
  styleUrl: './queue-action-dialog.component.scss',
})
export class QueueActionDialogComponent implements OnInit {
  protected readonly data = inject<QueueDialogData>(MAT_DIALOG_DATA);
  protected readonly i18n = inject(AppI18nService);
  protected readonly importing = this.data.action === 'import';
  protected readonly episode = episodeCode;
  private readonly api = inject(QueueApiService);
  protected readonly dialog = inject(MatDialogRef<QueueActionDialogComponent>);
  private readonly changes = inject(ChangeDetectorRef);
  protected sending = false;
  protected removeFromClient = true;
  protected blocklist = false;
  protected search = false;

  protected get instanceNames(): string {
    const selections = this.sections.length ? this.sections : this.data.selections;
    return selections.map((selection) => selection.instance.name).join(', ');
  }

  protected get hasDownloads(): boolean {
    return this.sections.some((section) => section.groups.some((group) => group.token && !group.pending));
  }

  private readonly episodeLists = new Map<string, Promise<QueueOption[]>>();
  protected sections: Section[] = [];
  protected readonly importTable = viewChild(QueueImportTableComponent);
  protected loading = true;
  protected submitted = false;
  protected running = false;

  async ngOnInit(): Promise<void> {
    this.sections = await Promise.all(this.data.selections.map((selection) => this.load(selection)));
    this.loading = false;
    this.changes.markForCheck();
  }

  protected get expired(): boolean {
    return this.sections.some((section) => section.groups.some((group) => group.error === 'changed'));
  }

  protected async refresh(keepSucceeded = false): Promise<void> {
    if (this.running || this.loading) return;
    this.loading = true;
    const pending = this.sections
      .map((section) => ({
        instance: section.instance,
        queueIds: section.groups.flatMap((group) => group.selected.filter((id) => keepSucceeded || !group.outcome?.succeeded.includes(id))),
      }))
      .filter((selection) => selection.queueIds.length);
    this.sections = [];
    this.episodeLists.clear();
    this.sections = await Promise.all(pending.map((selection) => this.load(selection)));
    this.loading = this.submitted = false;
    this.changes.markForCheck();
  }

  private async load(selection: QueueSelection): Promise<Section> {
    try {
      const preview = await firstValueFrom(this.api.preview(this.data.action, selection));
      const groups = preview.groups.map((group) => this.group(group));
      if (selection.instance.application === 'Sonarr') {
        await Promise.all(groups.flatMap((g) => g.files.map((f) => this.loadEpisodes(g, f))));
      }
      return { ...selection, groups, options: preview.options };
    } catch (error) {
      return {
        ...selection,
        groups: [
          this.group({
            error: issue(error),
            token: null,
            selected: selection.queueIds,
            pending: false,
            files: [],
            fileNames: null,
            rows: selection.instance.entries.filter((row) => selection.queueIds.includes(row.queueId)),
          }),
        ],
        options: null,
      };
    }
  }

  private group(preview: QueuePreview): Group {
    return {
      ...preview,
      checking: false,
      items: preview.fileNames?.length
        ? preview.fileNames
        : [...new Set(preview.rows.map((row) => row.releaseTitle || row.mediaTitle || '#' + row.queueId))],
      files: preview.files.map((file) => ({ ...file, selected: preview.files.length === 1, episodes: [] })),
    };
  }

  protected async loadEpisodes(group: Group, file: FileChoice, reset = false): Promise<void> {
    const id = file.edit.mediaId;
    if (reset) {
      this.changed(group);
      file.edit.episodeIds = [];
      file.episodes = [];
    }
    if (!id || !group.token) return;
    file.loadingEpisodes = true;
    const key = group.token + ':' + id;
    try {
      if (!this.episodeLists.has(key)) this.episodeLists.set(key, firstValueFrom(this.api.episodes(group.token, id)));
      const episodes = await this.episodeLists.get(key)!;
      if (id === file.edit.mediaId) file.episodes = episodes;
    } catch (error) {
      this.episodeLists.delete(key);
      if (id === file.edit.mediaId) group.error = issue(error);
    } finally {
      if (id === file.edit.mediaId) {
        file.loadingEpisodes = false;
        if (reset) group.files = [...group.files];
        this.changes.markForCheck();
      }
    }
  }

  protected changed(group: Group): void {
    if (group.token) group.error = null;
  }

  private chosen(group: Group): FileChoice[] {
    return group.files.filter((f) => f.selected);
  }

  private valid(group: Group, series: boolean): boolean {
    const files = this.chosen(group);
    return (
      files.length > 0 &&
      files.every(
        ({ edit, loadingEpisodes }) =>
          !loadingEpisodes && edit.mediaId > 0 && edit.qualityId > 0 && edit.languageIds.length && (!series || edit.episodeIds.length),
      )
    );
  }

  protected get importGroup(): Group | undefined {
    return this.sections[0]?.groups[0];
  }

  private async check(group: Group): Promise<boolean> {
    if (!group.token || group.checking || this.submitted) return false;
    group.checking = true;
    group.error = null;
    try {
      const files = this.chosen(group);
      const response = await firstValueFrom(
        this.api.check(
          group.token,
          files.map((file) => file.edit),
        ),
      );
      group.token = response.token;
      if (!group.token || response.error) {
        group.error = response.error ?? 'changed';
        return false;
      }
      const series = this.sections[0].instance.application === 'Sonarr';
      const reload: Promise<void>[] = [];
      let reassigned = false;
      for (const file of files) {
        const updated = response.files.find((f) => f.edit.fileId === file.edit.fileId)!;
        const mediaChanged = file.edit.mediaId !== updated.edit.mediaId;
        const episodes = updated.edit.episodeIds;
        reassigned ||=
          mediaChanged ||
          (series && (file.edit.episodeIds.length !== episodes.length || file.edit.episodeIds.some((id) => !episodes.includes(id))));
        file.edit = updated.edit;
        file.reasons = updated.reasons;
        file.size = updated.size;
        file.customFormatScore = updated.customFormatScore;
        if (mediaChanged && series) {
          file.episodes = [];
          reload.push(this.loadEpisodes(group, file));
        }
      }
      await Promise.all(reload);
      group.files = [...group.files];
      if (reassigned || !this.valid(group, series)) group.error ??= 'invalid';
      return !group.error;
    } catch (error) {
      group.error = issue(error);
      if (group.error === 'changed') group.token = null;
      return false;
    } finally {
      group.checking = false;
      this.changes.markForCheck();
    }
  }

  protected canConfirm(): boolean {
    if (this.loading || this.submitted) return false;
    if (this.importing) {
      const group = this.importGroup;
      return !!group?.token && !group.checking && this.valid(group, this.sections[0].instance.application === 'Sonarr');
    }
    return this.sections.some((section) => section.groups.some((group) => group.token && !group.error));
  }

  protected async confirm(): Promise<void> {
    if (!this.canConfirm()) return;
    if (this.importing) {
      const group = this.importGroup;
      if (!group || !(await this.check(group))) return;
      // The user can close the preview while ARR is checking the selected files.
      if (this.data.lifetime.destroyed || this.dialog.getState() !== MatDialogState.OPEN) return;
    }
    const chosenCount = this.importing && this.importGroup ? this.importGroup.files.length : 0;
    this.submitted = this.running = this.sending = true;
    const monitors: Promise<boolean>[] = [];
    await Promise.all(
      this.sections.map(async (section) => {
        for (const group of section.groups) {
          if (this.data.lifetime.destroyed) return;
          if (group.token && !group.error && (!this.importing || group === this.importGroup)) {
            this.data.monitor.report({ instance: section.instance, queueIds: group.selected, issue: 'running' });
            await this.execute(group);
          }
          monitors.push(this.finish(section, group));
        }
      }),
    );
    // The session monitor continues polling after the dialog or the page closes.
    this.sending = false;
    this.changes.markForCheck();
    const results = await Promise.all(monitors);
    if (this.data.lifetime.destroyed || this.dialog.getState() !== MatDialogState.OPEN) return;
    const importedCount = this.importGroup?.outcome?.imported?.length ?? 0;
    if (this.importing && importedCount > 0 && importedCount < chosenCount) {
      // Partial import: keep the dialog open and reload so only the remaining files are listed.
      this.running = false;
      this.submitted = false;
      // The queue item stays until its last file is imported, so it must be reloaded although it "succeeded".
      await this.refresh(true);
      return;
    }
    if (results.length && results.every(Boolean)) {
      this.dialog.close();
      return;
    }
    this.running = false;
    this.changes.markForCheck();
  }

  private async finish(section: Section, group: Group): Promise<boolean> {
    if (group.outcome?.state === 'running') {
      this.changes.markForCheck();
      try {
        group.outcome = await this.data.monitor.waitForResult(group.token!);
        if (!group.outcome) return false;
      } catch (error) {
        group.error = issue(error);
        group.outcome = undefined;
      }
    }
    const state = group.outcome?.state;
    if (state === 'failed' || state === 'unconfirmed') group.error = state;
    const succeeded = group.outcome?.succeeded ?? [];
    const failed = group.selected.filter((id) => !succeeded.includes(id));
    if (succeeded.length) this.data.monitor.report({ instance: section.instance, queueIds: succeeded, issue: null });
    if (failed.length && (group.outcome || group.error)) {
      this.data.monitor.report({ instance: section.instance, queueIds: failed, issue: group.error ?? 'unconfirmed' });
    }
    this.changes.markForCheck();
    return state === 'success' && failed.length === 0;
  }

  private async execute(group: Group): Promise<void> {
    const token = group.token!;
    group.outcome = { state: 'running', succeeded: [], commandId: null, imported: null };
    this.changes.markForCheck();
    try {
      group.outcome = await firstValueFrom(
        this.api.confirm(token, {
          removeFromClient: !this.importing && !group.pending && this.removeFromClient,
          blocklist: this.blocklist,
          search: !group.pending && this.blocklist && this.search,
          importMode: this.importing ? 'auto' : null,
        }),
      );
    } catch (error) {
      // A lost response only triggers status reads. Never repeat the confirmation.
      if (error instanceof HttpErrorResponse && (error.status === 0 || error.status === 504)) return;
      group.error = issue(error);
      group.outcome = undefined;
    }
  }
}
