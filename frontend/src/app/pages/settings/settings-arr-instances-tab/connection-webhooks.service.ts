import { inject, Injectable } from '@angular/core';
import { ConnectionKind, JellyfinConnectionsService } from './jellyfin/jellyfin-connections.service';
import { ArrWebhookApiService } from '../../../services/arr-webhook-api.service';
import { SeerrWebhookApiService } from '../../../services/seerr-webhook-api.service';

export interface WebhookStatus {
  configured: boolean;
}

export function callbackBaseUrl(callback?: string | null): string {
  return callback?.replace(/\/api\/(?:seerr\/events|integrations\/arr-events\/[^/]+)\/?$/, '') || window.location.origin;
}

export function validCallbackBase(value: string): boolean {
  try {
    const url = new URL(value);
    return /^https?:\/\//i.test(value) && !!url.hostname && !url.username && !url.password && !/[?#\\\s]/.test(value);
  } catch {
    return false;
  }
}

@Injectable({ providedIn: 'root' })
export class ConnectionWebhooksService {
  private readonly jellyfin = inject(JellyfinConnectionsService);
  private readonly arr = inject(ArrWebhookApiService);
  private readonly seerr = inject(SeerrWebhookApiService);

  configure(kind: ConnectionKind, id: string, base: string, consolidate: boolean): Promise<WebhookStatus> {
    if (kind === 'Jellyfin') return this.jellyfin.configureWebhook(id, base);
    return kind === 'Seerr' ? this.seerr.configure(base + '/api/seerr/events') : this.arr.configure(kind, id, base, consolidate);
  }

  remove(kind: ConnectionKind, id: string): Promise<void> {
    if (kind === 'Jellyfin') return this.jellyfin.removeWebhook(id);
    return kind === 'Seerr' ? this.seerr.remove() : this.arr.remove(kind, id);
  }
}
