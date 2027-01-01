export interface RequestRange {
  startDate: Date | null;
  endDate: Date | null;
}

export interface RequestFilters {
  statuses: string[];
  requesters: string[];
  requested: RequestRange;
  modified: RequestRange;
  mediaType: string | null;
  search: string;
}

export function initialRequestFilters(statuses: string[]): RequestFilters {
  return {
    statuses,
    requesters: [],
    requested: { startDate: null, endDate: null },
    modified: { startDate: null, endDate: null },
    mediaType: null,
    search: '',
  };
}
