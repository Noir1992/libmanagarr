import { inject, Injectable } from '@angular/core';
import { ArrApplicationKind } from '../../../interfaces/general/arr-application-kind';
import { ArrWebhookStatus } from '../../../interfaces/settings/arr-webhook-status';
import { ArrWebhookApiService } from '../../../services/arr-webhook-api.service';
import { SeerrWebhookApiService, SeerrWebhookStatus } from '../../../services/seerr-webhook-api.service';

export type WebhookStatus = ArrWebhookStatus | SeerrWebhookStatus;

export function hasIncompleteWebhook(status: WebhookStatus | null): boolean {
  if (!status?.reachable || status.configured) return false;
  return 'agentId' in status ? status.agentId != null && !status.ownershipConflict : !!status.hasWebhook && !status.foreignConfiguration;
}

@Injectable({ providedIn: 'root' })
export class ConnectionWebhooksService {
  private readonly arr = inject(ArrWebhookApiService);
  private readonly seerr = inject(SeerrWebhookApiService);

  get(kind: ArrApplicationKind, id: string): Promise<WebhookStatus> {
    return kind === 'Seerr' ? this.seerr.get() : this.arr.get(kind, id);
  }

  configure(
    kind: ArrApplicationKind,
    id: string,
    status: WebhookStatus | null,
    consolidate: boolean,
    revision: string,
  ): Promise<WebhookStatus> {
    const callback = status?.callbackUrl;
    if (kind === 'Seerr') {
      const base = callback?.replace(/\/api\/seerr\/events\/?$/, '') ?? window.location.origin;
      return this.seerr.configure(base + '/api/seerr/events', revision);
    }
    const base = callback?.replace(/\/api\/integrations\/arr-events\/[^/]+$/, '') ?? window.location.origin;
    return this.arr.configure(kind, id, base, consolidate, revision);
  }

  remove(kind: ArrApplicationKind, id: string, revision?: string): Promise<void> {
    return kind === 'Seerr' ? this.seerr.remove(revision) : this.arr.remove(kind, id, revision);
  }
}
