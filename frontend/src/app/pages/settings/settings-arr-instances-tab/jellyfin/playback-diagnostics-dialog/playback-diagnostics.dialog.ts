import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { AppI18nService } from '../../../../../services/app-i18n.service';

type Issue = {
  source: string;
  title: string;
  reference: string;
  reason:
    'missingTmdb' | 'missingTvdb' | 'missingSeries' | 'missingNumber' | 'invalidRange' | 'notFound' | 'seriesNotFound' | 'episodeNotFound';
};

@Component({
  selector: 'app-playback-diagnostics-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatInputModule],
  templateUrl: './playback-diagnostics.dialog.html',
  styleUrl: './playback-diagnostics.dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlaybackDiagnosticsDialog {
  protected readonly i18n = inject(AppI18nService);
  protected readonly server = inject<{ id: string; name: string }>(MAT_DIALOG_DATA);
  protected readonly report = httpResource<Issue[]>(() => `/api/playback/servers/${encodeURIComponent(this.server.id)}/diagnostics`);
  protected readonly query = signal('');
  protected readonly limit = signal(50);
  protected readonly filtered = computed(() => {
    const term = this.query().trim().toLowerCase();
    const items = this.report.value() ?? [];
    if (!term) return items;
    return items.filter(({ source, title, reference, reason }) =>
      [source, title, reference, this.reasonLabel(reason)].some((value) => value.toLowerCase().includes(term)),
    );
  });

  protected reasonLabel(reason: Issue['reason']) {
    return this.i18n.t(`watch.${reason}`);
  }

  protected search(term: string) {
    this.query.set(term);
    this.limit.set(50);
  }
}
