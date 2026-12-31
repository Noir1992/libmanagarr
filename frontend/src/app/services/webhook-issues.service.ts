import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { WebhookIssue } from '../interfaces/settings/webhook-issue';

@Injectable({ providedIn: 'root' })
export class WebhookIssuesService {
  private readonly http = inject(HttpClient);

  private revision = 0;
  private appliedRevision = 0;
  private readonly snapshot = signal<WebhookIssue[]>([]);
  readonly issues = this.snapshot.asReadonly();

  clear(): void {
    this.appliedRevision = ++this.revision;
    this.snapshot.set([]);
  }

  async load(): Promise<void> {
    const revision = ++this.revision;
    const issues = await firstValueFrom(this.http.get<WebhookIssue[]>('/api/settings/webhook-issues'));
    if (revision <= this.appliedRevision) return;
    this.appliedRevision = revision;
    this.snapshot.set(issues);
  }
}
