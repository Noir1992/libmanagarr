import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AppI18nService } from './app-i18n.service';
import { webhookError } from './webhook-error';

export interface SeerrWebhookStatus {
  configured: boolean;
  foreignConfiguration: boolean;
  callbackUrl: string | null;
  reachable: boolean;
  hasWebhook?: boolean;
}

@Injectable({ providedIn: 'root' })
export class SeerrWebhookApiService {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(AppI18nService);
  private readonly url = '/api/settings/seerr/webhook';
  get(): Promise<SeerrWebhookStatus> {
    return firstValueFrom(this.http.get<SeerrWebhookStatus>(this.url));
  }
  async configure(callbackUrl: string): Promise<SeerrWebhookStatus> {
    try {
      return await firstValueFrom(this.http.put<SeerrWebhookStatus>(this.url, { callbackUrl }));
    } catch (error) {
      throw webhookError(error, this.i18n);
    }
  }
  async remove(): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<void>(this.url));
    } catch (error) {
      throw webhookError(error, this.i18n);
    }
  }
}
