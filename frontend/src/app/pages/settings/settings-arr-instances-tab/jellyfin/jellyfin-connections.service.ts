import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ArrApplicationKind } from '../../../../interfaces/general/arr-application-kind';
import { ArrInstanceSettings } from '../../../../interfaces/settings/arr-instance-settings';
import { AppI18nService } from '../../../../services/app-i18n.service';
import { ScheduledTaskService } from '../../../../services/scheduled-task.service';
import { webhookError } from '../../../../services/webhook-error';
import { TranslationKey } from '../../../../services/i18n/_i18n-key';

export type ConnectionKind = ArrApplicationKind | 'Jellyfin';
export interface JellyfinInstance extends ArrInstanceSettings {
  provider: 'jellyfin';
  callbackBaseUrl?: string | null;
  libraryIds: string[];
  userIds: string[];
  seerrUsers: Record<string, string>;
}
export type ConnectionInstance = (ArrInstanceSettings & { webhookConfigured?: boolean | null }) | JellyfinInstance;
export type Choice = { id: string; name: string };
export type SeerrAccount = Choice & { jellyfinUserId?: string | null };
export type Discovery = { users: Choice[]; libraries: Choice[] };
const serversUrl = '/api/playback/servers';
const serverUrl = (id: string) => serversUrl + '/' + encodeURIComponent(id);

@Injectable({ providedIn: 'root' })
export class JellyfinConnectionsService {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(AppI18nService);
  private readonly tasks = inject(ScheduledTaskService);
  readonly servers = signal<JellyfinInstance[]>([]);

  async load() {
    this.servers.set(await firstValueFrom(this.http.get<JellyfinInstance[]>(serversUrl)));
  }

  isSyncing() {
    return !!this.tasks.states()['watchDataSync']?.running;
  }

  sync() {
    return this.tasks.run('watchDataSync');
  }

  async test(instance: JellyfinInstance) {
    try {
      return await firstValueFrom(this.http.post<Discovery>('/api/playback/test', instance));
    } catch (error) {
      throw new Error(this.i18n.t('watch.testError'), { cause: error });
    }
  }

  async accounts() {
    return firstValueFrom(this.http.get<SeerrAccount[]>('/api/playback/accounts')).catch(() => null);
  }

  async save(instance: JellyfinInstance) {
    try {
      return await firstValueFrom(this.http.put<JellyfinInstance>(serversUrl, instance));
    } catch (error) {
      const conflicts = new Map<string, TranslationKey>([
        ['webhookActive', 'watch.hookRemove'],
        ['alreadyConnected', 'watch.alreadyConnected'],
        ['differentServer', 'watch.differentServer'],
        ['changed', 'watch.changed'],
      ]);
      let key: TranslationKey = 'settings.saveError';
      if (error instanceof HttpErrorResponse) {
        if (error.status === 409) key = conflicts.get(error.error?.code) ?? key;
        if (error.status === 502) key = 'watch.testError';
      }
      throw new Error(this.i18n.t(key), { cause: error });
    }
  }

  async remove(id: string, localOnly = false, deleteHistory = false) {
    const params: Record<string, boolean> = {};
    if (localOnly) params['localOnly'] = true;
    if (deleteHistory) params['deleteHistory'] = true;
    await firstValueFrom(this.http.delete(serverUrl(id), { params }));
    this.servers.update((servers) => servers.filter((server) => server.id !== id));
  }

  async configureWebhook(id: string, callbackBaseUrl: string) {
    try {
      return await firstValueFrom(this.http.put<{ configured: boolean }>(serverUrl(id) + '/webhook', { callbackBaseUrl }));
    } catch (error) {
      throw this.webhookError(error);
    }
  }

  async removeWebhook(id: string) {
    try {
      await firstValueFrom(this.http.delete(serverUrl(id) + '/webhook'));
    } catch (error) {
      throw this.webhookError(error);
    }
  }

  private webhookError(error: unknown) {
    const messages: Record<number, TranslationKey> = {
      403: 'watch.pluginDenied',
      409: 'watch.hookConflict',
      424: 'watch.pluginMissing',
    };
    const key = error instanceof HttpErrorResponse && messages[error.status];
    return key ? new Error(this.i18n.t(key), { cause: error }) : webhookError(error, this.i18n);
  }
}
