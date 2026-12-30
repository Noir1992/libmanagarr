import { ChangeDetectionStrategy, ChangeDetectorRef, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { ImportOptions, ImportSuggestion, QueueOption } from '../../../interfaces/queue/queue-action';
import { AppI18nService } from '../../../services/app-i18n.service';
import { AppSettingsService } from '../../../services/app-settings.service';
import { FileSizeService } from '../../../services/file-size.service';
import { TranslationKey } from '../../../services/i18n/_i18n-key';
import { InfoIconWidget } from '../../../widgets/info-icon/info-icon.widget';
import { QueueImportPickerComponent, QueuePickerData } from '../queue-import-picker/queue-import-picker.component';

export interface FileChoice extends ImportSuggestion {
  selected: boolean;
  episodes: QueueOption[];
  loadingEpisodes?: boolean;
}

type Field = 'mediaId' | 'episodeIds' | 'qualityId' | 'languageIds' | 'releaseGroup';
type Metadata = 'size' | 'customFormatScore';

@Component({
  selector: 'app-queue-import-table',
  imports: [InfoIconWidget, MatCheckbox, MatSortModule, MatTableModule],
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
  readonly editableColumns = computed<Field[]>(() =>
    this.series()
      ? ['mediaId', 'episodeIds', 'qualityId', 'languageIds', 'releaseGroup']
      : ['mediaId', 'qualityId', 'languageIds', 'releaseGroup'],
  );
  private readonly mediaNames = computed(() => new Map(this.options().media.map((o) => [o.id, o.name])));

  protected readonly fileSize = inject(FileSizeService);
  private readonly settings = inject(AppSettingsService);
  private readonly collator = computed(() => new Intl.Collator(this.settings.localeId(), { numeric: true, sensitivity: 'base' }));
  protected readonly sort = signal<Sort>({ active: 'name', direction: 'asc' });
  protected readonly metadata: readonly { id: Metadata; label: TranslationKey }[] = [
    { id: 'size', label: 'queue.column.size' },
    { id: 'customFormatScore', label: 'queue.column.customFormatScore' },
  ];
  protected readonly displayedColumns = computed(() => [
    ...(this.files().length > 1 ? ['select'] : []),
    'name',
    ...this.editableColumns(),
    ...this.metadata.map((column) => column.id),
    'warnings',
  ]);
  private readonly edits = signal(0);

  protected readonly sortedFiles = computed(() => {
    this.edits();
    const { active, direction } = this.sort();
    const collator = this.collator();
    const field = this.editableColumns().find((column) => column === active);
    const metadata = this.metadata.find((column) => column.id === active)?.id;
    const order = direction === 'desc' ? -1 : 1;

    return [...this.files()].sort((a, b) => {
      const byName = collator.compare(a.name, b.name);
      if (field) return order * collator.compare(this.value(a, field), this.value(b, field)) || byName;
      if (metadata) {
        const left = a[metadata];
        const right = b[metadata];
        if (left == null) return right == null ? byName : 1;
        if (right == null) return -1;
        return order * (left - right) || byName;
      }
      return order * byName;
    });
  });
  protected readonly trackFile = (_: number, file: FileChoice): string => file.edit.fileId;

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
      case 'releaseGroup':
        return this.i18n.t('queue.column.releaseGroup');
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
      case 'releaseGroup':
        return [];
    }
  }

  protected value(file: FileChoice, field: Field): string {
    if (field === 'mediaId') return this.mediaNames().get(file.edit.mediaId) ?? '';
    return this.names(file, field).join(', ');
  }

  protected names(file: FileChoice, field: Field): string[] {
    if (field === 'mediaId') return [this.mediaNames().get(file.edit.mediaId) ?? ''].filter(Boolean);
    if (field === 'releaseGroup') return [file.edit.releaseGroup].filter(Boolean);
    const ids = file.edit[field];
    return this.choices(file, field)
      .filter((o) => (Array.isArray(ids) ? ids.includes(o.id) : ids === o.id))
      .map((o) => o.name);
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
    const field = this.editableColumns().find((column) => column === value);
    if (field && this.canEditSelected(field))
      this.edit(
        this.sortedFiles().filter((file) => file.selected),
        field,
        'bulk',
      );
  }

  protected edit(files: FileChoice[], field: Field, source: 'cell' | 'bulk'): void {
    if (!files.length || this.disabled()) return;
    if (field === 'releaseGroup') {
      this.editText(files);
      return;
    }
    const current = files[0].edit[field];
    const distribute = field === 'episodeIds' && source === 'bulk';
    const initial = Array.isArray(current) ? current : [current];
    const selected = !distribute && files.every((file) => this.matches(file, field, initial)) ? initial : [];
    const picker = this.dialog.open<QueueImportPickerComponent, QueuePickerData, number[]>(QueueImportPickerComponent, {
      autoFocus: 'input:enabled, button.choice:enabled',
      width: '31rem',
      maxWidth: '94vw',
      maxHeight: '90dvh',
      data: {
        label: field === 'episodeIds' ? this.i18n.t('queue.episodes') : this.label(field),
        options: this.choices(files[0], field),
        selected,
        episodeSelection: field === 'episodeIds',
        multiple: field === 'languageIds' || distribute || (field === 'episodeIds' && this.files().length === 1),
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
      this.edits.update((version) => version + 1);
      this.changes.markForCheck();
    });
  }

  private editText(files: FileChoice[]): void {
    const first = files[0].edit.releaseGroup;
    const picker = this.dialog.open<QueueImportPickerComponent, QueuePickerData, string>(QueueImportPickerComponent, {
      autoFocus: 'input:enabled, button.choice:enabled',
      width: '31rem',
      maxWidth: '94vw',
      maxHeight: '90dvh',
      data: {
        label: this.label('releaseGroup'),
        options: [],
        selected: [],
        multiple: false,
        text: files.every((file) => file.edit.releaseGroup === first) ? first : '',
      },
    });
    picker.beforeClosed().subscribe((value) => {
      if (value === undefined || this.disabled()) return;
      for (const file of files) {
        if (file.edit.releaseGroup === value) continue;
        file.edit.releaseGroup = value;
        this.changed.emit();
      }
      this.edits.update((version) => version + 1);
      this.changes.markForCheck();
    });
  }

  private matches(file: FileChoice, field: Exclude<Field, 'releaseGroup'>, ids: number[]): boolean {
    const current = file.edit[field];
    return Array.isArray(current) ? current.length === ids.length && current.every((id) => ids.includes(id)) : current === ids[0];
  }
}
