import { DialogHeaderWidget } from '../../../widgets/dialog-header.widget';
import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatInput } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { QueueOption } from '../../../interfaces/queue/queue-action';
import { AppI18nService } from '../../../services/app-i18n.service';
import { SearchClearWidget } from '../../../widgets/search-clear/search-clear.widget';

export interface QueuePickerData {
  label: string;
  options: QueueOption[];
  selected: number[];
  multiple: boolean;
  episodeSelection?: boolean;
  episodeFiles?: string[];
  // Free text instead of a list of options; the dialog then closes with the entered string.
  text?: string;
}

@Component({
  selector: 'app-queue-import-picker',
  imports: [DialogHeaderWidget, FormsModule, MatButtonModule, MatCheckbox, MatDialogModule, MatInput, MatSelectModule, SearchClearWidget],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './queue-import-picker.component.html',
  styleUrl: './queue-import-picker.component.scss',
})
export class QueueImportPickerComponent {
  protected readonly data = inject<QueuePickerData>(MAT_DIALOG_DATA);
  protected readonly i18n = inject(AppI18nService);
  // Compare with the full response, never the current search, season or visible page.
  protected readonly missingEpisodes =
    this.data.episodeSelection && this.data.multiple
      ? this.data.selected.filter((id) => !this.data.options.some((option) => option.id === id))
      : [];
  protected readonly selected = signal(new Set(this.data.selected));
  protected readonly selection = computed(() => {
    const ids = this.selected();
    // Keep ARR's season/episode order regardless of the order in which the user clicked.
    return this.data.options.filter((option) => ids.has(option.id));
  });
  protected readonly result = computed(() => this.selection().map((option) => option.id));
  protected readonly perFile = computed(() => {
    const count = this.selection().length / (this.data.episodeFiles?.length ?? 1);
    return Number.isInteger(count) ? count : 0;
  });
  protected readonly assignments = computed(() => {
    const count = this.perFile();
    if (!count) return [];
    return (
      this.data.episodeFiles?.map((name, index) => ({
        name,
        episodes: this.selection()
          .slice(index * count, (index + 1) * count)
          .map((option) => option.name)
          .join(', '),
      })) ?? []
    );
  });
  protected readonly seasons = [...new Set(this.data.options.flatMap((o) => (o.season == null ? [] : [o.season])))].sort((a, b) => a - b);
  protected season = signal<number | null>(null);
  protected query = signal('');
  protected readonly textValue = signal(this.data.text ?? '');
  protected readonly filtered = computed(() => {
    const term = this.query().trim().toLowerCase();
    const season = this.season();
    return this.data.options.filter((o) => (season === null || o.season === season) && o.name.toLowerCase().includes(term));
  });

  // Keep the initial DOM small even for large libraries. Search always covers every option.
  protected readonly limit = linkedSignal({ source: this.filtered, computation: () => 100 });

  protected toggle(id: number): void {
    const next = new Set(this.selected());
    if (!next.delete(id)) next.add(id);
    this.selected.set(next);
  }
}
