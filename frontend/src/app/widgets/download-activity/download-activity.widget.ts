import { AppSettingsService } from '../../services/app-settings.service';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DownloadActivity } from '../../interfaces/library/download-activity';
import { AppI18nService } from '../../services/app-i18n.service';
import { InfoIconWidget } from '../info-icon/info-icon.widget';

@Component({
  imports: [InfoIconWidget],
  selector: 'app-download-activity',
  styleUrl: './download-activity.widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="download-activity" [class.icon-only]="iconOnly()" [attr.data-state]="activity()?.state">
      @if (!iconOnly()) {
        <span class="download-activity-label">{{ label() }}</span>
      }
      @if (activity() && (iconOnly() || activity()?.state !== 'loading')) {
        <app-info-icon
          [messageText]="hint()"
          [ariaLabel]="iconOnly() ? statusLabel() : null"
          [iconName]="iconOnly() ? icon() : 'info'"
          [iconColor]="iconOnly() ? 'currentColor' : null"
          [iconSize]="iconOnly() ? '1.1rem' : null"
          [iconTemplate]="iconOnly() && activity()?.state === 'loading' ? loadingIcon : null"
          size="small"
          (click)="$event.stopPropagation()"
          (mousedown)="$event.stopPropagation()"
          (mouseup)="$event.stopPropagation()"
          (keydown)="$event.stopPropagation()"
        />
      }
    </span>
    <ng-template #loadingIcon>
      <svg class="loading-spinner spinning" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="42 15" stroke-linecap="round" />
      </svg>
    </ng-template>`,
})
export class DownloadActivityWidget {
  readonly activity = input<DownloadActivity | null | undefined>(null);
  readonly iconOnly = input(false);
  private readonly settings = inject(AppSettingsService);
  private readonly i18n = inject(AppI18nService);
  protected readonly icon = computed(() => {
    switch (this.activity()?.state) {
      case 'queued':
        return 'schedule';
      case 'importPending':
        return 'hourglass_top';
      case 'importing':
        return 'drive_file_move';
      case 'importBlocked':
      case 'manualIntervention':
        return 'warning';
      default:
        return 'help';
    }
  });
  protected readonly label = computed(() => {
    const state = this.activity()?.state;
    if (state === 'importBlocked' || state === 'manualIntervention') return this.i18n.t('downloadStatus.importProblem');
    return state ? this.i18n.t(`downloadStatus.${state}`) : this.i18n.t('common.na');
  });
  protected readonly statusLabel = computed(() => {
    const activity = this.activity();
    if (activity?.state === 'queued') {
      if (activity.queue?.status === 'paused') return this.i18n.t('downloadStatus.paused');
      if (activity.queue?.status === 'delay') return this.i18n.t('downloadStatus.delayed');
    }
    return activity ? this.i18n.t(`downloadStatus.${activity.state}`) : this.i18n.t('common.na');
  });
  protected readonly hint = computed(() => {
    const activity = this.activity();
    if (!activity) return '';
    const lines = [this.statusLabel()];
    const queue = activity.state === 'stale' ? null : activity.queue;
    if (queue?.status === 'delay') {
      const until = queue.delayedUntil ? new Date(queue.delayedUntil) : null;
      if (until && Number.isFinite(until.getTime())) {
        const delay = this.i18n.t('downloadStatus.delayedUntil', { time: this.settings.formatDate(until, 'medium') });
        if (activity.state === 'queued') lines[0] = delay;
        else lines.push(delay);
      } else {
        lines.push(this.i18n.t('downloadStatus.delayEndUnknown'));
      }
    }
    const reasons = [...new Set(queue?.messages?.map((message) => message.trim()).filter(Boolean) ?? [])];
    if (reasons.length) lines.push(this.i18n.t('downloadStatus.reason', { reason: reasons.join('\n') }));
    if (activity.state === 'stale') lines.push(this.i18n.t('downloadStatus.staleHint'));
    return lines.join('\n');
  });
}
