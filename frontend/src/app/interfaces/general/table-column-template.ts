import { SonarrLibrarySeriesTable } from '../library/sonarr-library-series-table';
import type { SortValue } from '../../utils/table-sort-utils';

export type TableColumnTemplateKind = 'series' | 'season' | 'episode' | 'movie';

export interface TableColumnTemplateDefinition<T = unknown> {
  kind: TableColumnTemplateKind;
  key: string;
  header: string;
  showExpandIcon: boolean;
  /** Column headers sort by this value; a column without it stays unsorted. */
  sortValue?(row: T): SortValue;
}

export interface TableColumnTemplateContext<T> {
  $implicit: T;
  series?: SonarrLibrarySeriesTable;
}
