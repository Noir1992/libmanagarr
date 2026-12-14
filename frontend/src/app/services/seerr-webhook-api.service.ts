import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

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
  private readonly url = '/api/settings/seerr/webhook';
  get(): Promise<SeerrWebhookStatus> {
    return firstValueFrom(this.http.get<SeerrWebhookStatus>(this.url));
  }
  async configure(callbackUrl: string): Promise<SeerrWebhookStatus> {
    try {
      return await firstValueFrom(this.http.put<SeerrWebhookStatus>(this.url, { callbackUrl }));
    } catch (error) {
      throw this.error(error);
    }
  }
  async remove(): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<void>(this.url));
    } catch (error) {
      throw this.error(error);
    }
  }

  private error(error: unknown): Error {
    if (error instanceof HttpErrorResponse && typeof error.error?.detail === 'string') return new Error(error.error.detail);
    return error instanceof Error ? error : new Error('Webhook operation failed.');
  }
}
