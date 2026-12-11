import { LibraryStatus } from './library-status';
import { DownloadActivity } from './download-activity';
import { SonarrSeasonResponse } from './sonarr-season-response';

export interface SonarrLibraryEntryResponse {
  downloadActivity?: DownloadActivity | null;
  searchTitles?: string[];
  instanceName: string;
  seriesId: number;
  seriesTitle: string;
  seriesTitleSlug: string;
  qualityProfileName: string;
  upgradeUntilCustomFormatScore?: number | null;
  status: string;
  totalSize?: number | null;
  addedAt?: string | null;
  libraryStatus?: LibraryStatus;
  monitored: boolean;
  seasons: SonarrSeasonResponse[];
  totalEpisodes: number;
  airedEpisodes: number;
  genres?: string[];
  tags?: string[];
  libraryEpisodeCount?: number;
  fileCount?: number;
}
