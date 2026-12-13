import { LibraryMediaDetails } from './library-media-details';
import { DownloadActivity } from './download-activity';

export interface SonarrEpisodeResponse {
  downloadActivity?: DownloadActivity | null;
  number: number;
  monitored?: boolean;
  title: string;
  airDateUtc: string | null;
  customFormatScore: number | null;
  hasFile: boolean;
  hasAired?: boolean;
  mediaDetails?: LibraryMediaDetails | null;
  episodeId?: number;
}
