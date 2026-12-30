import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { WebhookIssue } from '../interfaces/settings/webhook-issue';

@Injectable({ providedIn: 'root' })
export class WebhookIssuesService {
  private readonly http = inject(HttpClient);

  load(): Promise<WebhookIssue[]> {
    return firstValueFrom(this.http.get<WebhookIssue[]>('/api/settings/webhook-issues'));
  }
}
