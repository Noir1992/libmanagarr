import { LibraryMediaDetails } from './library-media-details';
import { DownloadActivity } from './download-activity';

export interface SonarrLibraryEpisodeTable {
  downloadActivity?: DownloadActivity | null;
  number: number;
  hasFile?: boolean;
  monitored?: boolean;
  title: string;
  customFormatScore: number | null;
  airDateUtc: string | null;
  hasAired?: boolean;
  mediaDetails?: LibraryMediaDetails | null;
  episodeId?: number;
}
