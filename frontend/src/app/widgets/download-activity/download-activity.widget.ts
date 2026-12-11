import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DownloadActivity } from '../../interfaces/library/download-activity';
import { AppI18nService } from '../../services/app-i18n.service';

@Component({
  imports: [],
  selector: 'app-download-activity',
  styleUrl: './download-activity.widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    class="download-activity"
    [class.icon-only]="iconOnly()"
    [attr.data-state]="activity()?.state"
    [title]="hint()"
    [attr.role]="iconOnly() ? 'img' : null"
    [attr.aria-label]="iconOnly() ? label() : null"
  >
    @if (iconOnly()) {
      <span class="material-symbols-outlined" [class.spinning]="activity()?.state === 'loading'" aria-hidden="true">{{ icon() }}</span>
    } @else {
      {{ label() }}
    }
  </span>`,
})
export class DownloadActivityWidget {
  readonly activity = input<DownloadActivity | null | undefined>(null);
  readonly iconOnly = input(false);
  private readonly i18n = inject(AppI18nService);
  protected readonly icon = computed(() => {
    switch (this.activity()?.state) {
      case 'loading':
        return 'progress_activity';
      case 'completed':
        return 'download_done';
      case 'upgraded':
        return 'upgrade';
      case 'manualIntervention':
        return 'warning';
      default:
        return 'help';
    }
  });
  protected readonly label = computed(() => {
    const state = this.activity()?.state;
    return state ? this.i18n.t(`downloadStatus.${state}`) : this.i18n.t('common.na');
  });
  protected readonly hint = computed(() => {
    const activity = this.activity();
    if (!activity) return '';
    const message = this.i18n.t(activity.state === 'stale' ? 'downloadStatus.staleHint' : 'downloadStatus.hint');
    return `${this.label()}: ${message} (${new Date(activity.observedAt).toLocaleString()})`;
  });
}
