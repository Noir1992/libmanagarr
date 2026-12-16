import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom, timer } from 'rxjs';
import {
  ImportMode,
  ImportOptions,
  ImportSuggestion,
  QueueAction,
  QueueIssue,
  QueueOption,
  QueueOutcome,
  QueuePreview,
  QueueRowResult,
  QueueSelection,
} from '../../interfaces/queue/queue-action';
import { AppI18nService } from '../../services/app-i18n.service';
import { QueueApiService } from '../../services/queue-api.service';
import { episodeCode } from './queue.utils';

export interface QueueDialogData {
  action: QueueAction;
  selections: QueueSelection[];
  lifetime: DestroyRef;
  report: (result: QueueRowResult) => void;
}

interface FileChoice extends ImportSuggestion {
  selected: boolean;
  episodes: QueueOption[];
}
interface Group extends QueuePreview {
  files: FileChoice[];
  checked: boolean;
  checking: boolean;
  blocklist: boolean;
  search: boolean;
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
  imports: [FormsModule, MatDialogModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './queue-action-dialog.html',
  styleUrl: './queue-action-dialog.scss',
})
export class QueueActionDialog implements OnInit {
  protected readonly data = inject<QueueDialogData>(MAT_DIALOG_DATA);
  protected readonly i18n = inject(AppI18nService);
  protected readonly importing = this.data.action === 'import';
  protected readonly episode = episodeCode;
  private readonly api = inject(QueueApiService);
  private readonly dialog = inject(MatDialogRef<QueueActionDialog>);
  private readonly changes = inject(ChangeDetectorRef);
  protected sending = false;
  private readonly episodeLists = new Map<string, Promise<QueueOption[]>>();
  protected sections: Section[] = [];
  protected mode: ImportMode = 'auto';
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

  protected async refresh(): Promise<void> {
    if (this.running || this.loading) return;
    this.loading = true;
    const pending = this.sections
      .map((section) => ({
        instance: section.instance,
        queueIds: section.groups.flatMap((group) => group.selected.filter((id) => !group.outcome?.succeeded.includes(id))),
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
      checked: false,
      checking: false,
      search: false,
      blocklist: false,
      files: preview.files.map((file) => ({ ...file, selected: false, episodes: [] })),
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
    const key = group.token + ':' + id;
    try {
      if (!this.episodeLists.has(key)) this.episodeLists.set(key, firstValueFrom(this.api.episodes(group.token, id)));
      const episodes = await this.episodeLists.get(key)!;
      if (id === file.edit.mediaId) file.episodes = episodes;
    } catch (error) {
      this.episodeLists.delete(key);
      group.error = issue(error);
    }
    this.changes.markForCheck();
  }

  protected names(options: QueueOption[], ids: number[]): string {
    return options
      .filter((option) => ids.includes(option.id))
      .map((option) => option.name)
      .join(', ');
  }

  protected changed(group: Group): void {
    group.checked = false;
    if (group.token) group.error = null;
  }

  protected chosen(group: Group): FileChoice[] {
    return group.files.filter((f) => f.selected);
  }

  protected valid(group: Group, series: boolean): boolean {
    const files = this.chosen(group);
    return (
      files.length > 0 &&
      files.every(({ edit }) => edit.mediaId > 0 && edit.qualityId > 0 && edit.languageIds.length && (!series || edit.episodeIds.length))
    );
  }

  protected async check(group: Group): Promise<void> {
    if (!group.token || group.checking || this.submitted) return;
    group.checking = true;
    group.checked = false;
    try {
      const files = this.chosen(group);
      const response = await firstValueFrom(
        this.api.check(
          group.token,
          files.map((file) => file.edit),
        ),
      );
      group.token = response.token;
      for (const file of files) {
        const updated = response.files.find((f) => f.edit.fileId === file.edit.fileId)!;
        file.edit = updated.edit;
        file.reasons = updated.reasons;
      }
      group.checked = true;
      group.error = null;
    } catch (error) {
      group.error = issue(error);
      if (group.error === 'changed') group.token = null;
    } finally {
      group.checking = false;
      this.changes.markForCheck();
    }
  }

  protected canConfirm(): boolean {
    if (this.loading || this.submitted) return false;
    let any = false;
    for (const section of this.sections) {
      for (const group of section.groups) {
        if (group.checking) return false;
        if (!group.token || group.error) continue;
        if (this.importing) {
          if (!this.chosen(group).length) continue;
          if (!group.checked || !this.valid(group, section.instance.application === 'Sonarr')) return false;
        }
        any = true;
      }
    }
    return any;
  }

  protected async confirm(): Promise<void> {
    if (!this.canConfirm()) return;
    this.submitted = this.running = this.sending = this.dialog.disableClose = true;
    const monitors: Promise<void>[] = [];
    await Promise.all(
      this.sections.map(async (section) => {
        for (const group of section.groups) {
          if (this.data.lifetime.destroyed) return;
          if (group.token && !group.error && (!this.importing || group.checked)) {
            this.data.report({ instance: section.instance, queueIds: group.selected, issue: 'running' });
            await this.execute(group);
          }
          monitors.push(this.finish(section, group));
        }
      }),
    );
    // Once all confirmations have been sent, closing the dialog leaves monitoring with the page.
    this.sending = this.dialog.disableClose = false;
    this.changes.markForCheck();
    await Promise.all(monitors);
    this.running = false;
    this.changes.markForCheck();
  }

  private async finish(section: Section, group: Group): Promise<void> {
    let retries = 0;
    while (group.outcome?.state === 'running' && !this.data.lifetime.destroyed) {
      this.changes.markForCheck();
      await firstValueFrom(timer(2000));
      if (this.data.lifetime.destroyed) return;
      try {
        group.outcome = await firstValueFrom(this.api.status(group.token!));
        retries = 0;
      } catch (error) {
        if (++retries >= 4) {
          group.error = issue(error);
          group.outcome = undefined;
        }
      }
    }
    const state = group.outcome?.state;
    if (state === 'failed' || state === 'unconfirmed') group.error = state;
    const succeeded = group.outcome?.succeeded ?? [];
    const failed = group.selected.filter((id) => !succeeded.includes(id));
    if (succeeded.length) this.data.report({ instance: section.instance, queueIds: succeeded, issue: null });
    if (failed.length && (group.outcome || group.error)) {
      this.data.report({ instance: section.instance, queueIds: failed, issue: group.error ?? 'unconfirmed' });
    }
    this.changes.markForCheck();
  }

  private async execute(group: Group): Promise<void> {
    const token = group.token!;
    group.outcome = { state: 'running', succeeded: [], commandId: null, imported: null };
    this.changes.markForCheck();
    try {
      group.outcome = await firstValueFrom(
        this.api.confirm(token, {
          blocklist: group.blocklist,
          search: group.blocklist && group.search,
          importMode: this.importing ? this.mode : null,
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
