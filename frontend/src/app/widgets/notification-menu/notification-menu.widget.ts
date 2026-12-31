import { QueueLiveService } from '../../services/queue-live.service';
import { RequestLiveService } from '../../services/request-live.service';
import { ReleasesService } from '../../services/releases.service';
import { MatTooltip } from '@angular/material/tooltip';
import { MatMenuModule } from '@angular/material/menu';
import { ActivityService } from '../../services/activity.service';
import { WebhookIssuesService } from '../../services/webhook-issues.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { taskName } from '../../utils/task-name';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { AppI18nService } from '../../services/app-i18n.service';

@Component({
  selector: 'app-notification-menu',
  imports: [MatTooltip, MatMenuModule, MatButtonModule, MatIconModule, RouterLink],
  templateUrl: './notification-menu.widget.html',
  styleUrl: './notification-menu.widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationMenuWidget {
  private readonly releases = inject(ReleasesService);
  protected readonly updateAvailable = this.releases.updateAvailable;
  protected readonly updateTitle = computed(() => this.i18n.t('releases.updateAvailable'));
  protected readonly updateVersion = computed(
    () => this.releases.versions().find((release) => !release.isPrerelease && release.isNewerThanCurrent)?.version,
  );

  readonly actions = input<readonly { path: string; icon: string; countLabel?: string }[]>([]);
  readonly navigationBadgeStale = input(false);
  readonly navigationTooltip = input<string | null>(null);
  readonly navigate = output<void>();
  protected readonly i18n: AppI18nService = inject(AppI18nService);
  private readonly settings = inject(AppSettingsService);
  private readonly webhookIssues = inject(WebhookIssuesService);
  private readonly activity = inject(ActivityService);
  protected readonly notificationTitle = computed(() => this.i18n.t('notifications.title'));
  protected readonly notificationEmpty = computed(() => this.i18n.t('notifications.empty'));
  private readonly queue = inject(QueueLiveService);
  private readonly requests = inject(RequestLiveService);
  protected readonly open = signal(false);
  private readonly now = signal(Date.now());
  private readonly clock = effect((cleanup) => {
    if (!this.open() || !this.activity.activities().length) return;
    this.now.set(Date.now());
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    cleanup(() => clearInterval(timer));
  });

  protected readonly problems = computed(() => {
    const entries: { id: string; path: string; tab?: string; title: string; detail: string; lastSync?: string }[] = [];
    for (const issue of this.webhookIssues.issues()) {
      entries.push({
        id: 'issue:' + issue.kind + ':' + issue.instanceId,
        path: '/settings',
        tab: 'connections',
        title: this.instanceLabel(issue.kind, issue.instanceId),
        detail: this.i18n.t(`webhook.${issue.reason}`),
        lastSync: this.lastSync(issue.kind, issue.instanceId),
      });
    }
    for (const key of this.activity.failedTasks()) {
      entries.push({
        id: 'failed:' + key,
        path: '/settings',
        tab: 'tasks',
        title: this.taskLabel(key),
        detail: this.i18n.t('settings.tasks.failed'),
      });
    }
    const failedReads = this.queue.snapshot()?.failedReads ?? [];
    for (const { kind, instanceId } of failedReads) {
      if (
        this.webhookIssues
          .issues()
          .some((issue) => issue.kind === kind && issue.instanceId === instanceId && issue.reason === 'InstanceUnreachable')
      )
        continue;
      entries.push({
        id: 'read:' + kind + ':' + instanceId,
        path: '/settings',
        tab: 'connections',
        title: this.instanceLabel(kind, instanceId),
        detail: this.i18n.t('navigation.queue') + ' · ' + this.i18n.t('notifications.stale'),
        lastSync: this.lastSync(kind, instanceId),
      });
    }
    const blocked = this.queue.snapshot()?.blockedCount ?? 0;
    if (blocked) {
      entries.push({
        id: 'blocked',
        path: '/queue',
        title: this.i18n.tCount(blocked, 'notifications.blockedOne', 'notifications.blocked', { count: String(blocked) }),
        detail: this.i18n.t(this.queue.stale() ? 'notifications.stale' : 'navigation.queue'),
      });
    } else if (this.queue.stale() && !failedReads.length) {
      entries.push({ id: 'queue', path: '/queue', title: this.i18n.t('navigation.queue'), detail: this.i18n.t('notifications.stale') });
    }
    if (
      this.requests.stale() &&
      !this.webhookIssues.issues().some((issue) => issue.kind === 'Seerr' && issue.reason === 'InstanceUnreachable')
    ) {
      entries.push({
        id: 'requests',
        path: '/settings',
        tab: 'connections',
        title: 'Seerr',
        detail: this.i18n.t('webhook.InstanceUnreachable'),
      });
    }
    return entries;
  });

  private readonly tasks = computed(() => this.activity.activities().filter((item) => item.type === 'task'));
  protected readonly otherTasks = computed(() => this.tasks().filter((task) => task.taskKey !== 'arrDataSync'));
  protected readonly syncTask = computed(() => this.tasks().find((task) => task.taskKey === 'arrDataSync'));
  protected readonly syncTitle = computed(() => this.i18n.t('settings.tasks.dataSync.title'));
  protected readonly syncInstances = computed(() =>
    this.activity
      .activities()
      .filter((item) => item.type === 'instanceSync')
      // Keep the API's reservation order for queued instances.
      .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running'))
      .map((item) => ({
        id: item.kind + ':' + item.instanceId,
        title: this.instanceLabel(item.kind, item.instanceId),
        detail: this.i18n.t(`settings.sync.${item.state}`),
        running: item.state === 'running',
        startedAt: item.startedAt,
        lastSync: this.lastSync(item.kind, item.instanceId),
      })),
  );
  protected readonly activityCount = computed(() => this.activity.activities().length);
  protected readonly infoCount = computed(() => this.problems().length + this.actions().length + this.activityCount());
  protected readonly notificationCount = computed(() => this.infoCount() + Number(this.updateAvailable()));

  protected taskLabel(key: string): string {
    return taskName(key, (name) => this.i18n.t(name));
  }

  protected elapsed(start?: string): string {
    if (!start) return '';
    const seconds = Math.max(0, Math.floor((this.now() - Date.parse(start)) / 1000));
    const time = new Intl.NumberFormat(this.i18n.locale(), {
      style: 'unit',
      unit: seconds < 60 ? 'second' : 'minute',
      unitDisplay: 'short',
    }).format(seconds < 60 ? seconds : Math.floor(seconds / 60));
    return this.i18n.t('notifications.elapsed', { time });
  }

  private lastSync(kind: string, id: string): string | undefined {
    const sync = this.activity.syncTimes().find((item) => item.kind === kind.toLowerCase() && item.instanceId === id);
    if (!sync) return undefined;
    const time = new Date(sync.syncedAt).toLocaleString(this.i18n.locale(), { dateStyle: 'short', timeStyle: 'short' });
    return this.i18n.t('notifications.lastSync', { time });
  }

  private instanceLabel(kind: string, id: string): string {
    if (kind === 'Seerr') return kind;
    const instances = kind === 'Sonarr' ? this.settings.sonarrInstances() : this.settings.radarrInstances();
    return kind + ' · ' + (instances.find((instance) => instance.id === id)?.name ?? id);
  }
}
