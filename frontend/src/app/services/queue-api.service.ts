import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { QueueResponse } from '../interfaces/queue/queue-entry';

@Injectable({ providedIn: 'root' })
export class QueueApiService {
  private readonly http: HttpClient = inject(HttpClient);

  // The backend answers from the state its own 30 second check publishes, so this never reaches an instance.
  fetchQueue(): Observable<QueueResponse> {
    return this.http.get<QueueResponse>('/api/queue');
  }
}
