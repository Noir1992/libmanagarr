import { ChangeDetectionStrategy, ChangeDetectorRef, Component, computed, inject, input, output } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ImportOptions, ImportSuggestion, QueueOption } from '../../../interfaces/queue/queue-action';
import { AppI18nService } from '../../../services/app-i18n.service';
import { InfoIconWidget } from '../../../widgets/info-icon/info-icon.widget';
import { QueueImportPickerComponent, QueuePickerData } from '../queue-import-picker/queue-import-picker.component';

export interface FileChoice extends ImportSuggestion {
  selected: boolean;
  episodes: QueueOption[];
  loadingEpisodes?: boolean;
}

type Field = 'mediaId' | 'episodeIds' | 'qualityId' | 'languageIds';

@Component({
  selector: 'app-queue-import-table',
  imports: [InfoIconWidget],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './queue-import-table.component.html',
  styleUrl: './queue-import-table.component.scss',
})
export class QueueImportTableComponent {
  readonly files = input.required<FileChoice[]>();
  readonly series = input.required<boolean>();
  readonly options = input.required<ImportOptions>();
  readonly disabled = input.required<boolean>();
  readonly imported = input<string[] | null>();
  readonly changed = output<void>();
  readonly seriesChanged = output<FileChoice>();
  protected readonly i18n = inject(AppI18nService);
  private readonly dialog = inject(MatDialog);
  private readonly changes = inject(ChangeDetectorRef);
  readonly columns = computed<Field[]>(() =>
    this.series() ? ['mediaId', 'episodeIds', 'qualityId', 'languageIds'] : ['mediaId', 'qualityId', 'languageIds'],
  );
  private readonly mediaNames = computed(() => new Map(this.options().media.map((o) => [o.id, o.name])));

  label(field: Field): string {
    switch (field) {
      case 'mediaId':
        return this.i18n.t(this.series() ? 'queue.column.series' : 'queue.column.movie');
      case 'episodeIds':
        return this.i18n.t('queue.column.episode');
      case 'qualityId':
        return this.i18n.t('queue.column.quality');
      case 'languageIds':
        return this.i18n.t('queue.column.languages');
    }
  }

  private choices(file: FileChoice, field: Field): QueueOption[] {
    switch (field) {
      case 'mediaId':
        return this.options().media;
      case 'episodeIds':
        return file.episodes;
      case 'qualityId':
        return this.options().qualities;
      case 'languageIds':
        return this.options().languages;
    }
  }

  protected value(file: FileChoice, field: Field): string {
    if (field === 'mediaId') return this.mediaNames().get(file.edit.mediaId) ?? '';
    const ids = file.edit[field];
    return this.choices(file, field)
      .filter((o) => (Array.isArray(ids) ? ids.includes(o.id) : ids === o.id))
      .map((o) => o.name)
      .join(', ');
  }

  get selectedCount(): number {
    return this.files().filter((f) => f.selected).length;
  }

  protected select(files: FileChoice[], selected: boolean): void {
    for (const file of files) file.selected = selected;
    this.changed.emit();
  }

  canEditSelected(field: Field): boolean {
    if (field !== 'episodeIds') return true;
    const files = this.files().filter((file) => file.selected);
    return files.every((file) => file.edit.mediaId === files[0].edit.mediaId && !file.loadingEpisodes && file.episodes.length > 0);
  }

  editSelected(value: string): void {
    const field = this.columns().find((column) => column === value);
    if (field && this.canEditSelected(field))
      this.edit(
        this.files().filter((file) => file.selected),
        field,
      );
  }

  protected edit(files: FileChoice[], field: Field): void {
    if (!files.length || this.disabled()) return;
    const current = files[0].edit[field];
    const distribute = field === 'episodeIds' && files.length > 1;
    const initial = Array.isArray(current) ? current : [current];
    const selected = !distribute && files.every((file) => this.matches(file, field, initial)) ? initial : [];
    const picker = this.dialog.open<QueueImportPickerComponent, QueuePickerData, number[]>(QueueImportPickerComponent, {
      width: '31rem',
      maxWidth: '94vw',
      maxHeight: '90dvh',
      data: {
        label: field === 'episodeIds' ? this.i18n.t('queue.episodes') : this.label(field),
        options: this.choices(files[0], field),
        selected,
        multiple: Array.isArray(current),
        episodeFiles: distribute ? files.map((file) => file.name) : undefined,
      },
    });
    // Apply the edit before the closing animation exposes the import button.
    picker.beforeClosed().subscribe((ids) => {
      if (!ids?.length || this.disabled()) return;
      const perFile = ids.length / files.length;
      if (distribute && !Number.isInteger(perFile)) return;
      files.forEach((file, index) => {
        const values = distribute ? ids.slice(index * perFile, (index + 1) * perFile) : ids;
        if (this.matches(file, field, values)) return;
        if (field === 'mediaId' || field === 'qualityId') file.edit[field] = values[0];
        else file.edit[field] = [...values];
        if (field === 'mediaId' && this.series()) this.seriesChanged.emit(file);
        else this.changed.emit();
      });
      this.changes.markForCheck();
    });
  }

  private matches(file: FileChoice, field: Field, ids: number[]): boolean {
    const current = file.edit[field];
    return Array.isArray(current) ? current.length === ids.length && current.every((id) => ids.includes(id)) : current === ids[0];
  }
}
