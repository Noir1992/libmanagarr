import { MatDialog } from '@angular/material/dialog';
import { MediaGridItem } from '../interfaces/general/media-grid-item';
import { MediaDetailsDialogWidget } from '../widgets/media-details-dialog/media-details-dialog.widget';
import { SonarrSeriesDialogWidget } from '../widgets/sonarr-series-dialog/sonarr-series-dialog.widget';

export function openMediaDialog(dialog: MatDialog, item: MediaGridItem, liveData: () => MediaGridItem | undefined) {
  const size = { width: '700px', maxWidth: '95vw' };
  if (item.seriesData) {
    return dialog.open(SonarrSeriesDialogWidget, { ...size, data: { ...item, liveData } });
  } else if (item.movieData) {
    return dialog.open(MediaDetailsDialogWidget, { ...size, data: { ...item.movieData, liveData: () => liveData()?.movieData } });
  }
  return undefined;
}
