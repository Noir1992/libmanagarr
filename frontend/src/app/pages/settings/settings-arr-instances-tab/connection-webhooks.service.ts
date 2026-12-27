import { inject, Injectable } from '@angular/core';
import { ArrApplicationKind } from '../../../interfaces/general/arr-application-kind';
import { ArrWebhookStatus } from '../../../interfaces/settings/arr-webhook-status';
import { ArrWebhookApiService } from '../../../services/arr-webhook-api.service';
import { SeerrWebhookApiService, SeerrWebhookStatus } from '../../../services/seerr-webhook-api.service';

export type WebhookStatus = ArrWebhookStatus | SeerrWebhookStatus;

@Injectable({ providedIn: 'root' })
export class ConnectionWebhooksService {
  private readonly arr = inject(ArrWebhookApiService);
  private readonly seerr = inject(SeerrWebhookApiService);

  get(kind: ArrApplicationKind, id: string): Promise<WebhookStatus> {
    return kind === 'Seerr' ? this.seerr.get() : this.arr.get(kind, id);
  }

  configure(kind: ArrApplicationKind, id: string, status: WebhookStatus | null, consolidate: boolean): Promise<WebhookStatus> {
    const callback = status?.callbackUrl;
    if (kind === 'Seerr') {
      const base = callback?.replace(/\/api\/seerr\/events\/?$/, '') ?? window.location.origin;
      return this.seerr.configure(base + '/api/seerr/events');
    }
    const base = callback?.replace(/\/api\/integrations\/arr-events\/[^/]+$/, '') ?? window.location.origin;
    return this.arr.configure(kind, id, base, consolidate);
  }

  remove(kind: ArrApplicationKind, id: string): Promise<void> {
    return kind === 'Seerr' ? this.seerr.remove() : this.arr.remove(kind, id);
  }
}
