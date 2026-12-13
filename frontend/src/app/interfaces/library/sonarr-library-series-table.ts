import { LibraryStatus } from './library-status';
import { DownloadActivity } from './download-activity';
import { SonarrLibrarySeasonTable } from './sonarr-library-season-table';

export interface SonarrLibrarySeriesTable {
  downloadActivity?: DownloadActivity | null;
  searchTitles?: string[];
  url: string;
  id: number;
  title: string;
  titleSlug: string;
  qualityProfileName: string;
  upgradeUntilCustomFormatScore?: number | null;
  status: string;
  totalSize?: number | null;
  addedAt?: string | null;
  libraryStatus?: LibraryStatus;
  monitored: boolean;
  seasons: SonarrLibrarySeasonTable[];
  affectedSeasons: number;
  affectedEpisodes: number;
  genres?: string[];
  tags?: string[];
  libraryEpisodeCount?: number;
  fileCount?: number;
}
