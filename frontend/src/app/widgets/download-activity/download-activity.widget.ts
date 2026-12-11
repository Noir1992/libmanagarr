import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DownloadActivity } from '../../interfaces/library/download-activity';
import { AppI18nService } from '../../services/app-i18n.service';

@Component({
  imports: [],
  selector: 'app-download-activity',
  styleUrl: './download-activity.widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="download-activity" [attr.data-state]="activity()?.state" [title]="hint()">{{ label() }}</span>`,
})
export class DownloadActivityWidget {
  readonly activity = input<DownloadActivity | null | undefined>(null);
  private readonly i18n = inject(AppI18nService);
  protected readonly label = computed(() => {
    const state = this.activity()?.state;
    return state ? this.i18n.t(`downloadStatus.${state}`) : this.i18n.t('common.na');
  });
  protected readonly hint = computed(() => {
    const activity = this.activity();
    if (!activity) return '';
    const message = this.i18n.t(activity.state === 'stale' ? 'downloadStatus.staleHint' : 'downloadStatus.hint');
    return `${message} (${new Date(activity.observedAt).toLocaleString()})`;
  });
}
