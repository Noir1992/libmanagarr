import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { ArrApplicationKind } from '../../../interfaces/general/arr-application-kind';
import { ArrInstanceSettings } from '../../../interfaces/settings/arr-instance-settings';
import { AppSettingsService } from '../../../services/app-settings.service';
import { AppI18nService } from '../../../services/app-i18n.service';
import { RequestsService } from '../../../services/requests.service';
import { openErrorToast, openSuccessToast } from '../../../utils/feedback-toast-utils';
import { ConnectionDialog, ConnectionDialogData, PartialConnectionSave } from './connection-dialog/connection-dialog';
import { ConnectionWebhooksService, hasIncompleteWebhook, WebhookStatus } from './connection-webhooks.service';
import { RemoveConnectionDialog } from './remove-connection-dialog';

type ConnectionInstance = ArrInstanceSettings & { webhookConfigured?: boolean | null; connectionRevision?: string };

interface ConnectionGroup {
  kind: ArrApplicationKind;
  title: string;
  instances: readonly ConnectionInstance[];
  single?: boolean;
}

const dialogOptions = { width: '480px', maxWidth: '95vw', panelClass: 'libmanagarr-dialog-panel', disableClose: true };

@Component({
  selector: 'app-settings-arr-instances-tab-widget',
  imports: [MatButtonModule, MatTooltipModule, NgOptimizedImage],
  templateUrl: './settings-arr-instances-tab.widget.html',
  styleUrl: './settings-arr-instances-tab.widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsArrInstancesTabWidget implements OnInit {
  private readonly settings = inject(AppSettingsService);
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
    ];
  });
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  private editor?: ConnectionDialog;
  private readonly statuses = signal<Record<string, WebhookStatus | null | undefined>>({});

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.failed.set(false);
    const results = await Promise.allSettled([this.settings.loadInstances(), this.settings.loadSeerrInstance()]);
    if (results.some((result) => result.status === 'rejected')) {
      this.failed.set(true);
      return;
    }
    this.loaded.set(true);
    for (const group of this.groups()) {
      for (const instance of group.instances) void this.refresh(group.kind, instance.id);
    }
  }

  protected statusFor(kind: ArrApplicationKind, id: string): WebhookStatus | null | undefined {
    return this.statuses()[kind + '/' + id];
  }

  protected statusLabel(status: WebhookStatus | null | undefined): string {
    if (status === undefined) return this.i18n.t('instances.loading');
    if (!status?.reachable) return this.i18n.t('settings.push.unknown');
    if (hasIncompleteWebhook(status)) return this.i18n.t('settings.push.incomplete');
    return this.i18n.t(status.configured ? 'settings.push.on' : 'settings.push.off');
  }

  private async refresh(kind: ArrApplicationKind, id: string, reloadSettings = false): Promise<void> {
    const key = kind + '/' + id;
    this.statuses.update((current) => ({ ...current, [key]: undefined }));
    if (reloadSettings) {
      // Webhook metadata belongs to the backend and is absent from the editor payload.
      try {
        if (kind === 'Seerr') await this.settings.loadSeerrInstance();
        else await this.settings.loadInstances();
      } catch {
        this.failed.set(true);
        return;
      }
    }
    const status = await this.webhooks.get(kind, id).catch(() => null);
    this.statuses.update((current) => ({ ...current, [key]: status }));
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
            sync: () => this.sync(group.kind, instance.id),
            remove: (onStart, partial) => this.remove(group, index, onStart, partial),
          }
        : undefined,
      status: instance ? (this.statusFor(group.kind, instance.id) ?? null) : null,
    };
    try {
      const dialog = this.dialogs.open<ConnectionDialog, ConnectionDialogData, boolean>(ConnectionDialog, {
        ...dialogOptions,
        data,
        autoFocus: 'first-heading',
      });
      this.editor = dialog.componentInstance;
      if (!(await firstValueFrom(dialog.afterClosed()))) return;
    } finally {
      this.editor = undefined;
    }
    const saved = this.groups().find((item) => item.kind === group.kind)?.instances[index];
    if (saved) await this.refresh(group.kind, saved.id, true);
  }

  protected isSyncing(kind: ArrApplicationKind, id: string): boolean {
    return kind === 'Seerr' ? this.requests.loading() : this.settings.isSyncing(kind, id);
  }

  protected async sync(kind: ArrApplicationKind, id: string): Promise<void> {
    if (this.isSyncing(kind, id)) return;
    try {
      if (kind === 'Seerr') {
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

  private async removeWebhook(kind: ArrApplicationKind, id: string, revision?: string): Promise<boolean> {
    try {
      await this.webhooks.remove(kind, id, revision);
      return true;
    } catch {
      openErrorToast(this.snackBar, this.i18n.t('settings.push.cleanupFailed'));
      return false;
    }
  }

  private hasConfiguredWebhook(kind: ArrApplicationKind, instance: ConnectionInstance): boolean {
    const status = this.statusFor(kind, instance.id);
    if (hasIncompleteWebhook(status ?? null)) return true;
    if (kind !== 'Seerr') return !!instance.webhookVerifiedAt;

    // Seerr persists the result of a successful status check after the instance settings were loaded.
    return status?.reachable ? status.configured : !!instance.webhookConfigured;
  }

  protected async remove(group: ConnectionGroup, index: number, onStart: () => void, partial?: PartialConnectionSave): Promise<boolean> {
    const { kind, instances } = group;
    const instance = instances[index];
    const revision = partial?.revision ?? instance.connectionRevision ?? instance.snapshotSourceId;
    try {
      let removeWebhook = false;
      if (partial?.offerCleanup ?? this.hasConfiguredWebhook(kind, instance)) {
        const dialog = this.dialogs.open(RemoveConnectionDialog, dialogOptions);
        const choice = await firstValueFrom(dialog.afterClosed());
        if (choice !== 'instanceOnly' && choice !== 'removeAgent') return false;
        removeWebhook = choice === 'removeAgent';
      }
      onStart();
      if (removeWebhook && !(await this.removeWebhook(kind, instance.id, revision))) return false;
      if (kind === 'Seerr') await this.settings.deleteSeerrInstance(revision);
      else if (kind === 'Sonarr') await this.settings.deleteSonarrInstance(index, revision);
      else await this.settings.deleteRadarrInstance(index, revision);
      openSuccessToast(this.snackBar, this.i18n.t('settings.deleteSuccess'));
      return true;
    } catch (error) {
      openErrorToast(this.snackBar, error instanceof Error ? error.message : this.i18n.t('settings.deleteError'));
      return false;
    }
  }
}
