import { RemoveJellyfinChoice, RemoveJellyfinData, RemoveJellyfinDialog } from './jellyfin/remove-jellyfin-dialog/remove-jellyfin.dialog';
import { WebhookIssuesService } from '../../../services/webhook-issues.service';
import { WebhookIssue } from '../../../interfaces/settings/webhook-issue';
import { FeedbackIconWidget } from '../../../widgets/feedback-icon/feedback-icon.widget';
import { InfoIconWidget } from '../../../widgets/info-icon/info-icon.widget';
import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { ConnectionInstance, ConnectionKind, JellyfinConnectionsService } from './jellyfin/jellyfin-connections.service';
import { AppSettingsService } from '../../../services/app-settings.service';
import { AppI18nService } from '../../../services/app-i18n.service';
import { RequestsService } from '../../../services/requests.service';
import { openErrorToast, openSuccessToast } from '../../../utils/feedback-toast-utils';
import { ConnectionDialog, ConnectionDialogData, RemovalResult } from './connection-dialog/connection-dialog';
import { ConnectionWebhooksService } from './connection-webhooks.service';
import { RemoveConnectionDialog } from './remove-connection-dialog';
import { i18nEn } from '../../../services/i18n/_i18n-en';
import type { TranslationKey } from '../../../services/i18n/_i18n-key';

interface ConnectionGroup {
  kind: ConnectionKind;
  title: string;
  instances: readonly ConnectionInstance[];
  single?: boolean;
}

const dialogOptions = { width: '480px', maxWidth: '95vw', panelClass: 'libmanagarr-dialog-panel', disableClose: true };

@Component({
  selector: 'app-settings-arr-instances-tab-widget',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, NgOptimizedImage, InfoIconWidget, FeedbackIconWidget],
  templateUrl: './settings-arr-instances-tab.widget.html',
  styleUrl: './settings-arr-instances-tab.widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsArrInstancesTabWidget implements OnInit {
  private readonly settings = inject(AppSettingsService);
  private readonly jellyfin = inject(JellyfinConnectionsService);
  private readonly requests = inject(RequestsService);
  private readonly dialogs = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly webhooks = inject(ConnectionWebhooksService);
  protected readonly i18n = inject(AppI18nService);
  protected readonly groups = computed<ConnectionGroup[]>(() => {
    const seerr = this.settings.seerrInstance();
    return [
      { kind: 'Radarr', title: this.i18n.t('settings.radarr'), instances: this.settings.radarrInstances() },
      { kind: 'Sonarr', title: this.i18n.t('settings.sonarr'), instances: this.settings.sonarrInstances() },
      { kind: 'Seerr', title: this.i18n.t('settings.seerr'), instances: seerr ? [{ ...seerr, name: 'Seerr' }] : [], single: true },
      { kind: 'Jellyfin', title: 'Jellyfin', instances: this.jellyfin.servers() },
    ];
  });
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  private readonly issueService = inject(WebhookIssuesService);
  private readonly issues = signal<WebhookIssue[]>([]);

  protected warning(kind: ConnectionKind, id: string): string | undefined {
    const issue = this.issues().find((item) => item.kind === kind && item.instanceId === id);
    if (!issue) return undefined;
    const details = (issue.detail ?? '').split(',').flatMap((entry) => {
      const [code, event] = entry.split(':');
      const key = `webhook.detail.${code}`;
      if (!Object.hasOwn(i18nEn, key)) return [];
      return [this.i18n.t(key as TranslationKey, { event })];
    });
    const text = details.length ? details.join('\n') : `${this.i18n.t(`webhook.${issue.reason}`)}.`;
    const checked = this.settings.formatDate(issue.lastCheckedAt, 'medium');
    return `${this.i18n.t('settings.push.label')} – ${text}\n${this.i18n.t('webhook.checked')} ${checked}`;
  }

  private async loadIssues(): Promise<void> {
    this.issues.set(await this.issueService.load().catch(() => []));
  }

  private editor?: ConnectionDialog;

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.failed.set(false);
    const results = await Promise.allSettled([
      this.settings.loadInstances(),
      this.settings.loadSeerrInstance(),
      this.jellyfin.load(),
      this.loadIssues(),
    ]);
    if (results.some((result) => result.status === 'rejected')) {
      this.failed.set(true);
      return;
    }
    this.loaded.set(true);
  }

  protected hasConfiguredWebhook(kind: ConnectionKind, instance: ConnectionInstance): boolean {
    if ('provider' in instance) return !!instance.callbackBaseUrl;
    return kind === 'Seerr' ? !!instance.webhookConfigured : !!instance.webhookVerifiedAt;
  }

  canDeactivate(): boolean {
    return this.editor?.canDeactivate() ?? true;
  }

  protected async edit(group: ConnectionGroup, index = group.instances.length): Promise<void> {
    const instance = group.instances[index];
    const data: ConnectionDialogData = {
      kind: group.kind,
      index,
      instance,
      actions: instance
        ? {
            isSyncing: () => this.isSyncing(group.kind, instance.id),
            sync: () => this.sync(group.kind, instance.id),
            remove: (onStart) => this.remove(group, index, onStart),
          }
        : undefined,
      webhookEnabled: !!instance && this.hasConfiguredWebhook(group.kind, instance),
    };
    try {
      const dialog = this.dialogs.open<ConnectionDialog, ConnectionDialogData, boolean>(ConnectionDialog, {
        ...dialogOptions,
        data,
        autoFocus: 'first-heading',
      });
      this.editor = dialog.componentInstance;
      if (!(await firstValueFrom(dialog.afterClosed()))) return this.loadIssues();
    } finally {
      this.editor = undefined;
    }
    // Reload only local settings, including the callback and verification state saved by the backend.
    await this.load();
  }

  protected syncState(kind: ConnectionKind, id: string) {
    if (kind === 'Seerr') return undefined;
    if (kind === 'Jellyfin') return this.jellyfin.isSyncing() ? 'running' : undefined;
    return this.settings.syncState(kind, id);
  }

  protected isSyncing(kind: ConnectionKind, id: string): boolean {
    if (kind === 'Jellyfin') return this.jellyfin.isSyncing();
    return kind === 'Seerr' ? this.requests.loading() : this.settings.isSyncing(kind, id);
  }

  protected async sync(kind: ConnectionKind, id: string): Promise<void> {
    if (this.isSyncing(kind, id)) return;
    try {
      if (kind === 'Jellyfin') {
        await this.jellyfin.sync();
      } else if (kind === 'Seerr') {
        await this.requests.loadAsync();
        const error = this.requests.loadError();
        if (error || this.requests.notConfigured()) throw new Error(error ?? this.i18n.t('settings.syncError'));
      } else {
        await this.settings.syncInstance(kind, id);
      }
      openSuccessToast(this.snackBar, this.i18n.t('settings.connections.synced'));
    } catch (error) {
      openErrorToast(this.snackBar, error instanceof Error ? error.message : this.i18n.t('settings.syncError'));
    }
  }

  private async removeWebhook(kind: ConnectionKind, id: string): Promise<boolean> {
    try {
      await this.webhooks.remove(kind, id);
      return true;
    } catch {
      openErrorToast(this.snackBar, this.i18n.t('settings.push.cleanupFailed'));
      return false;
    }
  }

  private async removalChoice(
    kind: ConnectionKind,
    instance: ConnectionInstance,
    last: boolean,
  ): Promise<RemoveJellyfinChoice | undefined> {
    const webhook = this.hasConfiguredWebhook(kind, instance);
    if (kind === 'Jellyfin') {
      const dialog = this.dialogs.open<RemoveJellyfinDialog, RemoveJellyfinData, RemoveJellyfinChoice>(RemoveJellyfinDialog, {
        ...dialogOptions,
        data: { name: instance.name, last, webhook },
      });
      return firstValueFrom(dialog.afterClosed());
    }
    if (!webhook) return { removeWebhook: false, deleteHistory: false };
    const choice = await firstValueFrom(this.dialogs.open(RemoveConnectionDialog, dialogOptions).afterClosed());
    if (choice !== 'instanceOnly' && choice !== 'removeAgent') return undefined;
    return { removeWebhook: choice === 'removeAgent', deleteHistory: false };
  }

  protected async remove(group: ConnectionGroup, index: number, onStart: () => void): Promise<RemovalResult> {
    let webhookRemoved = false;
    const { kind, instances } = group;
    const instance = instances[index];
    try {
      const last = instances.length === 1;
      const choice = await this.removalChoice(kind, instance, last);
      if (!choice || this.isSyncing(kind, instance.id)) return 'unchanged';
      onStart();
      if (choice.removeWebhook) {
        webhookRemoved = await this.removeWebhook(kind, instance.id);
        if (!webhookRemoved) return 'unchanged';
      }
      if (kind === 'Jellyfin') {
        const localOnly = !choice.removeWebhook && this.hasConfiguredWebhook(kind, instance);
        await this.jellyfin.remove(instance.id, localOnly, choice.deleteHistory);
        if (!last) void this.sync(kind, instance.id);
      } else if (kind === 'Seerr') await this.settings.deleteSeerrInstance();
      else if (kind === 'Sonarr') await this.settings.deleteSonarrInstance(index);
      else await this.settings.deleteRadarrInstance(index);
      openSuccessToast(this.snackBar, this.i18n.t('settings.deleteSuccess'));
      return 'removed';
    } catch (error) {
      if (webhookRemoved) {
        openErrorToast(this.snackBar, this.i18n.t('settings.push.partialRemoval'));
        return 'webhookRemoved';
      }
      openErrorToast(this.snackBar, error instanceof Error ? error.message : this.i18n.t('settings.deleteError'));
      return 'unchanged';
    }
  }
}
