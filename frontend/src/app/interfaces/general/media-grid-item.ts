import { LibraryStatus } from '../library/library-status';
import { MediaDetailData } from './media-detail-data';
import { DownloadActivity } from '../library/download-activity';

export type MediaGridItemKind = 'movie' | 'series';

export type MediaGridDetailTone = 'success' | 'warning' | 'danger' | 'info';

export interface MediaGridItem {
  liveData?: () => MediaGridItem | undefined;
  downloadActivity?: DownloadActivity | null;
  kind: MediaGridItemKind;
  id: number;
  title: string;
  url: string;
  posterUrl: string | null;
  size?: number | null;
  detailRows: { key?: string; label: string; value: string; tone?: MediaGridDetailTone }[];
  movieData?: MediaDetailData;
  seriesData?: {
    seasons: {
      number: number;
      monitored?: boolean;
      episodes: {
        downloadActivity?: DownloadActivity | null;
        details?: MediaDetailData;
        number: number;
        title?: string;
        hasFile?: boolean;
        monitored?: boolean;
        customFormatScore?: number | null;
        airDateUtc?: string | null;
      }[];
    }[];
    qualityProfileName?: string;
    instanceName?: string;
    status?: string;
    addedAt?: string | null;
    libraryStatus?: LibraryStatus;
    monitored?: boolean;
    genres?: string[];
    tags?: string[];
    upgradeUntilCustomFormatScore?: number | null;
  };
}
