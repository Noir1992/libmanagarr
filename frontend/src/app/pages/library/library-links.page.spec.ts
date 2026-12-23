import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AppSettingsService } from '../../services/app-settings.service';
import { MediaTitlesService } from '../../services/media-titles.service';
import { RadarrApiService } from '../../services/radarr-api.service';
import { SonarrApiService } from '../../services/sonarr-api.service';
import { SymlinkLiveService } from '../../services/symlink-live.service';
import { MediaDetailsDialogWidget } from '../../widgets/media-details-dialog/media-details-dialog.widget';
import { SonarrSeriesDialogWidget } from '../../widgets/sonarr-series-dialog/sonarr-series-dialog.widget';
import { LibraryPage } from './library.page';

describe('Library links from the queue', () => {
  const sources = ['other', 'main'].map((id) => ({ id, name: id, baseUrl: 'https://' + id + '.example.org' }));
  const batch = (kind: 'movie' | 'series') => ({
    instances: sources.map(({ id }) => ({
      instanceId: id,
      instanceName: id,
      rows: [1, 7].map((number) => ({
        [kind + 'Id']: number,
        [kind + 'Title']: [id, kind, number].join(' '),
        [kind + 'TitleSlug']: String(number),
        seasons: [],
        monitored: true,
        status: kind === 'series' ? 'continuing' : 'released',
      })),
    })),
  });

  function setup(params: Record<string, string | undefined>, filtered = false) {
    const open = vi.fn();
    const toast = vi.fn();
    const navigate = vi.fn();
    const movies = vi.fn().mockReturnValue(of(filtered ? { instances: [] } : batch('movie')));
    const series = vi.fn().mockReturnValue(of(filtered ? { instances: [] } : batch('series')));
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(params) } } },
        { provide: Router, useValue: { navigate } },
        { provide: MatDialog, useValue: { open } },
        { provide: MatSnackBar, useValue: { openFromComponent: toast } },
        { provide: RadarrApiService, useValue: { fetchLibrary: movies } },
        { provide: SonarrApiService, useValue: { fetchLibrary: series } },
        { provide: SymlinkLiveService, useValue: {} },
        { provide: MediaTitlesService, useValue: { revision: signal('en:0') } },
        {
          provide: AppSettingsService,
          useValue: {
            sonarrInstances: signal(sources),
            radarrInstances: signal(sources),
            loadError: signal(null),
            titleSorting: signal({ enabled: false, ignoredLeadingWords: [] }),
          },
        },
      ],
    });
    const page = TestBed.runInInjectionContext(() => new LibraryPage());
    TestBed.tick();
    expect(open).not.toHaveBeenCalled();
    const load = async () => {
      await page['loadData']();
      TestBed.tick();
    };
    return { page, open, toast, navigate, movies, series, load };
  }

  it.each(['movie', 'series'] as const)('opens the exact %s once and keeps its details current', async (kind) => {
    const { load, open, navigate, movies, series } = setup({ instance: 'main', [kind]: '7' });
    await load();
    expect(open).toHaveBeenCalledExactlyOnceWith(
      kind === 'series' ? SonarrSeriesDialogWidget : MediaDetailsDialogWidget,
      expect.objectContaining({ data: expect.objectContaining({ title: 'main ' + kind + ' 7' }) }),
    );
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ replaceUrl: true, queryParams: { instance: null, movie: null, series: null } }),
    );
    expect(movies).toHaveBeenCalledOnce();
    expect(series).toHaveBeenCalledOnce();

    const update = batch(kind);
    update.instances[1].rows[1][kind + 'Title'] = 'Updated';
    (kind === 'series' ? series : movies).mockReturnValue(of(update));
    await load();
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0][1].data.liveData().title).toBe('Updated');
  });

  it.each(['movie', 'series'] as const)('fetches a hidden %s without replacing filtered lists', async (kind) => {
    const { load, page, open, movies, series } = setup({ instance: 'main', [kind]: '7' }, true);
    const api = kind === 'series' ? series : movies;
    api.mockReturnValueOnce(of({ instances: [] })).mockReturnValue(of(batch(kind)));
    await load();
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
    expect(api).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sonarrInstanceFilter: kind === 'series' ? ['main'] : [],
        radarrInstanceFilter: kind === 'movie' ? ['main'] : [],
      }),
    );
    expect(open.mock.calls[0][1].data.title).toBe('main ' + kind + ' 7');
    expect(page['gridItems']()).toEqual([]);
  });

  it.each([{ instance: 'main', movie: '0' }, { instance: 'main', series: 'invalid' }, { movie: '7' }])(
    'ignores incomplete or invalid links %o',
    async (params) => {
      const { load, open, navigate } = setup(params);
      await load();
      expect(open).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it.each([
    { instance: 'gone', movie: '7' },
    { instance: 'main', movie: '99' },
    { instance: 'main', series: '99' },
  ])('reports a missing target for %o without opening a different title', async (params) => {
    const { load, open, toast } = setup(params);
    await load();
    await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
    expect(toast.mock.calls[0][1].data.message).toContain('no longer available');
    expect(open).not.toHaveBeenCalled();
  });

  it('reports a failed lookup separately from a missing title', async () => {
    const { load, movies, toast, open } = setup({ instance: 'main', movie: '7' }, true);
    movies.mockReturnValueOnce(of({ instances: [] })).mockReturnValue(throwError(() => new Error('offline')));
    await load();
    await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
    expect(toast.mock.calls[0][1].data.message).toContain('error occurred while loading');
    expect(open).not.toHaveBeenCalled();
  });

  it('does not open a dialog after leaving the library during a lookup', async () => {
    const { load, series, page, open, toast } = setup({ instance: 'main', series: '7' }, true);
    const pending = new Subject<ReturnType<typeof batch>>();
    series.mockReturnValueOnce(of({ instances: [] })).mockReturnValue(pending);
    await load();
    expect(series).toHaveBeenCalledTimes(2);
    page.ngOnDestroy();
    pending.next(batch('series'));
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});
