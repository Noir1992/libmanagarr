import { inject, Injectable } from '@angular/core';
import { ArrApplicationKind } from '../../../interfaces/general/arr-application-kind';
import { ArrWebhookStatus } from '../../../interfaces/settings/arr-webhook-status';
import { ArrWebhookApiService } from '../../../services/arr-webhook-api.service';
import { SeerrWebhookApiService, SeerrWebhookStatus } from '../../../services/seerr-webhook-api.service';

export type WebhookStatus = ArrWebhookStatus | SeerrWebhookStatus;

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
  private readonly arr = inject(ArrWebhookApiService);
  private readonly seerr = inject(SeerrWebhookApiService);

  configure(kind: ArrApplicationKind, id: string, base: string, consolidate: boolean): Promise<WebhookStatus> {
    return kind === 'Seerr' ? this.seerr.configure(base + '/api/seerr/events') : this.arr.configure(kind, id, base, consolidate);
  }

  remove(kind: ArrApplicationKind, id: string): Promise<void> {
    return kind === 'Seerr' ? this.seerr.remove() : this.arr.remove(kind, id);
  }
}
