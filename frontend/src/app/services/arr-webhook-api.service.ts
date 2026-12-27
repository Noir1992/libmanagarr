import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { connectionOptions } from './connection-revision';
import { ArrApplicationKind } from '../interfaces/general/arr-application-kind';
import { ArrWebhookStatus } from '../interfaces/settings/arr-webhook-status';

@Injectable({ providedIn: 'root' })
export class ArrWebhookApiService {
  private readonly http = inject(HttpClient);

  get(kind: ArrApplicationKind, id: string): Promise<ArrWebhookStatus> {
    return firstValueFrom(this.http.get<ArrWebhookStatus>(this.url(kind, id), { params: { applicationOrigin: window.location.origin } }));
  }

  async configure(
    kind: ArrApplicationKind,
    id: string,
    callbackBaseUrl: string,
    consolidateDuplicates: boolean,
    revision?: string,
  ): Promise<ArrWebhookStatus> {
    try {
      return await firstValueFrom(
        this.http.post<ArrWebhookStatus>(
          this.url(kind, id),
          {
            callbackBaseUrl,
            consolidateDuplicates,
            applicationOrigin: window.location.origin,
          },
          connectionOptions(revision),
        ),
      );
    } catch (error) {
      throw this.error(error);
    }
  }

  async remove(kind: ArrApplicationKind, id: string, revision?: string): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<void>(this.url(kind, id), connectionOptions(revision)));
    } catch (error) {
      throw this.error(error);
    }
  }

  private url(kind: ArrApplicationKind, id: string): string {
    return `/api/settings/${kind.toLowerCase()}/${encodeURIComponent(id)}/webhook`;
  }

  private error(error: unknown): Error {
    if (error instanceof HttpErrorResponse && typeof error.error?.detail === 'string') return new Error(error.error.detail);
    return error instanceof Error ? error : new Error('Webhook operation failed.');
  }
}
