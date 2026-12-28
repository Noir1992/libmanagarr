import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AppI18nService } from './app-i18n.service';
import { webhookError } from './webhook-error';
import { ArrApplicationKind } from '../interfaces/general/arr-application-kind';
import { ArrWebhookStatus } from '../interfaces/settings/arr-webhook-status';

export class DuplicateWebhookError extends Error {}

@Injectable({ providedIn: 'root' })
export class ArrWebhookApiService {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(AppI18nService);

  get(kind: ArrApplicationKind, id: string): Promise<ArrWebhookStatus> {
    return firstValueFrom(this.http.get<ArrWebhookStatus>(this.url(kind, id), { params: { applicationOrigin: window.location.origin } }));
  }

  async configure(
    kind: ArrApplicationKind,
    id: string,
    callbackBaseUrl: string,
    consolidateDuplicates: boolean,
  ): Promise<ArrWebhookStatus> {
    try {
      return await firstValueFrom(
        this.http.post<ArrWebhookStatus>(this.url(kind, id), {
          callbackBaseUrl,
          consolidateDuplicates,
          applicationOrigin: window.location.origin,
        }),
      );
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409 && error.error?.title === 'Duplicate webhooks')
        throw new DuplicateWebhookError(error.error.detail);
      throw webhookError(error, this.i18n);
    }
  }

  async remove(kind: ArrApplicationKind, id: string): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<void>(this.url(kind, id)));
    } catch (error) {
      throw webhookError(error, this.i18n);
    }
  }

  private url(kind: ArrApplicationKind, id: string): string {
    return `/api/settings/${kind.toLowerCase()}/${encodeURIComponent(id)}/webhook`;
  }
}
