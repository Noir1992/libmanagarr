import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { QueueCountSnapshot } from '../interfaces/queue/queue-count';
import {
  QueueAction,
  QueueGrab,
  QueueSelection,
  InstancePreview,
  ImportEdit,
  QueuePreview,
  QueueOption,
  QueueConfirmation,
  QueueOutcome,
} from '../interfaces/queue/queue-action';
import { QueueResponse } from '../interfaces/queue/queue-entry';

@Injectable({ providedIn: 'root' })
export class QueueApiService {
  private readonly http: HttpClient = inject(HttpClient);

  private readonly actions = '/api/queue/actions';

  grab(request: QueueGrab): Observable<void> {
    return this.http.post<void>(this.actions + '/grab', request);
  }

  preview(action: QueueAction, { instance, queueIds }: QueueSelection): Observable<InstancePreview> {
    return this.http.post<InstancePreview>(this.actions + '/preview', {
      action,
      application: instance.application,
      instanceId: instance.instanceId,
      queueIds,
    });
  }

  episodes(token: string, seriesId: number): Observable<QueueOption[]> {
    return this.http.get<QueueOption[]>(this.actions + '/' + token + '/episodes/' + seriesId);
  }

  check(token: string, files: ImportEdit[]): Observable<QueuePreview> {
    return this.http.post<QueuePreview>(this.actions + '/' + token + '/check', files);
  }

  confirm(token: string, options: QueueConfirmation): Observable<QueueOutcome> {
    return this.http.post<QueueOutcome>(this.actions + '/' + token + '/confirm', options);
  }

  status(token: string): Observable<QueueOutcome> {
    return this.http.get<QueueOutcome>(this.actions + '/' + token);
  }

  // Both reads use the published snapshot.
  fetchQueue(): Observable<QueueResponse> {
    return this.http.get<QueueResponse>('/api/queue');
  }

  fetchCount(): Observable<QueueCountSnapshot> {
    return this.http.get<QueueCountSnapshot>('/api/queue/count');
  }
}
