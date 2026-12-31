import { MatMenuModule } from '@angular/material/menu';
import { ActivityService } from '../../services/activity.service';
import { WebhookIssuesService } from '../../services/webhook-issues.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { taskName } from '../../utils/task-name';
import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { AppI18nService } from '../../services/app-i18n.service';

@Component({
  selector: 'app-notification-menu',
  imports: [MatMenuModule, MatButtonModule, MatIconModule, RouterLink],
  templateUrl: './notification-menu.widget.html',
  styleUrl: './notification-menu.widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationMenuWidget {
  readonly navigate = output<void>();
  private readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly settings = inject(AppSettingsService);
  private readonly webhookIssues = inject(WebhookIssuesService);
  private readonly activity = inject(ActivityService);
  protected readonly notificationTitle = computed(() => this.i18n.t('notifications.title'));
  protected readonly notificationEmpty = computed(() => this.i18n.t('notifications.empty'));
  protected readonly notifications = computed(() => [
    ...this.webhookIssues.issues().map((issue) => ({
      id: `issue:${issue.kind}:${issue.instanceId}`,
      title: this.i18n.t('webhook.check') + ' · ' + this.instanceLabel(issue.kind, issue.instanceId),
      detail: this.i18n.t(`webhook.${issue.reason}`),
      icon: 'warning',
      tab: 'connections',
      running: false,
    })),
    ...this.activity.activities().map((item) =>
      item.type === 'task'
        ? {
            id: item.taskKey,
            title: taskName(item.taskKey, (key) => this.i18n.t(key)),
            detail: '',
            icon: 'pending_actions',
            tab: 'tasks',
            running: true,
          }
        : {
            id: `sync:${item.kind}:${item.instanceId}`,
            title: this.instanceLabel(item.kind, item.instanceId),
            detail: this.i18n.t(`settings.sync.${item.state}`),
            icon: 'sync',
            tab: 'connections',
            running: item.state === 'running',
          },
    ),
  ]);

  private instanceLabel(kind: string, id: string): string {
    if (kind === 'Seerr') return kind;
    const instances = kind === 'Sonarr' ? this.settings.sonarrInstances() : this.settings.radarrInstances();
    return kind + ' · ' + (instances.find((instance) => instance.id === id)?.name ?? id);
  }
}
