import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { QueueCountSnapshot } from '../interfaces/queue/queue-count';
import { QueueResponse } from '../interfaces/queue/queue-entry';

@Injectable({ providedIn: 'root' })
export class QueueApiService {
  private readonly http: HttpClient = inject(HttpClient);

  // Both reads use the published snapshot. Only the backend worker talks to ARR.
  fetchQueue(): Observable<QueueResponse> {
    return this.http.get<QueueResponse>('/api/queue');
  }

  fetchCount(): Observable<QueueCountSnapshot> {
    return this.http.get<QueueCountSnapshot>('/api/queue/count');
  }
}
