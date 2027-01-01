import { SeerrRequest } from './seerr-request';

export interface SeerrRequestsResponse {
  filteredWindowSize?: number | null;
  requesters?: string[];
  requests: SeerrRequest[];
  total: number;
  pageableTotal?: number;
  page: number;
  limit: number;
}
