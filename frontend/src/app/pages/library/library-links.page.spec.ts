import { HttpErrorResponse } from '@angular/common/http';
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

  function setup(params: Record<string, string | undefined>) {
    const closed = new Subject<void>();
    const close = vi.fn(() => closed.next());
    const open = vi.fn().mockReturnValue({ beforeClosed: () => closed, close });
    const toast = vi.fn();
    const navigate = vi.fn();
    const movies = vi.fn().mockReturnValue(of(batch('movie')));
    const series = vi.fn().mockReturnValue(of(batch('series')));
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ connectionId: 'source', ...params }) } } },
        { provide: Router, useValue: { navigate } },
        { provide: MatDialog, useValue: { open } },
        { provide: MatSnackBar, useValue: { openFromComponent: toast } },
        { provide: RadarrApiService, useValue: { fetchLibrary: movies, fetchFilterValues: () => of({}) } },
        { provide: SonarrApiService, useValue: { fetchLibrary: series, fetchFilterValues: () => of({}) } },
        { provide: SymlinkLiveService, useValue: {} },
        { provide: MediaTitlesService, useValue: { revision: signal('en:0') } },
        {
          provide: AppSettingsService,
          useValue: {
            loadInstances: vi.fn().mockResolvedValue(undefined),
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
      await page['initializeSettingsAsync']();
      await vi.waitFor(() => expect(page['loading']()).toBe(false));
    };
    return { page, open, close, toast, navigate, movies, series, load };
  }

  it.each(['movie', 'series'] as const)('opens the exact %s independently of a failed list', async (kind) => {
    const { load, open, navigate, movies, series, page } = setup({ instance: 'main', [kind]: '7' });
    (kind === 'series' ? movies : series).mockReturnValue(throwError(() => new Error('offline')));
    await load();
    expect(page['loadError']()).toBe('offline');
    expect(open).toHaveBeenCalledExactlyOnceWith(
      kind === 'series' ? SonarrSeriesDialogWidget : MediaDetailsDialogWidget,
      expect.objectContaining({ data: expect.objectContaining({ title: 'main ' + kind + ' 7' }) }),
    );
    expect(open.mock.calls[0][1].data.posterUrl).toContain('/poster/7?w=342&connectionId=source');
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ replaceUrl: true, queryParams: { instance: null, movie: null, series: null, connectionId: null } }),
    );
  });

  it.each(['movie', 'series'] as const)('updates a hidden %s only while its dialog is open', async (kind) => {
    const { load, page, open, close, movies, series } = setup({ instance: 'main', [kind]: '7' });
    const api = kind === 'series' ? series : movies;
    const updated = batch(kind);
    api.mockImplementation((filter) => of(filter.mediaId ? updated : { instances: [] }));
    await load();
    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionId: 'source',
        mediaId: 7,
        sonarrInstanceFilter: kind === 'series' ? ['main'] : [],
        radarrInstanceFilter: kind === 'movie' ? ['main'] : [],
      }),
    );
    expect(open.mock.calls[0][1].data.title).toBe('main ' + kind + ' 7');
    updated.instances[1].rows[1][kind + 'Title'] = 'Updated';
    await page['refreshLiveLibrary'](kind === 'movie');
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0][1].data.liveData().title).toBe('Updated');
    expect(page['gridItems']().some((item) => item.kind === kind)).toBe(false);

    close();
    api.mockClear();
    await page['refreshLiveLibrary'](false);
    expect(api).toHaveBeenCalledOnce();
    expect(api.mock.calls[0][0].mediaId).toBeUndefined();
  });

  it('lets live work finish during a slow dialog read and recovers after a failed read', async () => {
    const { load, page, movies, open, close, toast } = setup({ instance: 'main', movie: '7' });
    await load();
    const current = open.mock.calls[0][1].data.liveData;
    const pending = new Subject<ReturnType<typeof batch>>();
    const updated = batch('movie');
    updated.instances[1].rows[1]['movieTitle'] = 'Updated';
    movies.mockImplementation((filter) => (filter.mediaId ? pending : of(updated)));

    await page['refreshLiveLibrary'](false);
    expect(page['gridItems']().some((item) => item.title === 'Updated')).toBe(true);
    pending.error(new Error('offline'));
    await Promise.resolve();
    expect(current().title).toBe('main movie 7');
    expect(close).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();

    movies.mockReturnValue(of(updated));
    await page['refreshLiveLibrary'](false);
    await vi.waitFor(() => expect(current().title).toBe('Updated'));
    expect(open).toHaveBeenCalledOnce();
  });

  it('retries a failed dialog read independently until the title can be refreshed', async () => {
    const { load, page, movies, open, toast } = setup({ instance: 'main', movie: '7' });
    await load();
    const updated = batch('movie');
    updated.instances[1].rows[1]['movieTitle'] = 'Recovered';
    const details = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValue(of(updated));
    const list = vi.fn(() => of(updated));
    movies.mockImplementation((filter) => (filter.mediaId ? details() : list()));

    vi.useFakeTimers();
    try {
      await page['refreshLiveLibrary'](false);
      vi.advanceTimersByTime(999);
      expect(details).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(1);
      expect(open.mock.calls[0][1].data.liveData().title).toBe('Recovered');
      vi.advanceTimersByTime(10000);
      expect(details).toHaveBeenCalledTimes(2);
      expect(list).toHaveBeenCalledOnce();
      expect(toast).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds retries with backoff and still handles a later event after exhausting them', async () => {
    const { load, page, series, close, toast } = setup({ instance: 'main', series: '7' });
    await load();
    const details = vi.fn().mockReturnValue(throwError(() => new Error('offline')));
    series.mockImplementation((filter) => (filter.mediaId ? details() : of(batch('series'))));
    vi.useFakeTimers();
    try {
      await page['refreshLiveLibrary'](false);
      vi.advanceTimersByTime(2999);
      expect(details).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(4000);
      expect(details).toHaveBeenCalledTimes(3);
      vi.advanceTimersByTime(60000);
      expect(details).toHaveBeenCalledTimes(4);
      expect(close).not.toHaveBeenCalled();
      expect(toast).not.toHaveBeenCalled();

      details.mockReturnValue(of({ instances: [] }));
      await page['refreshLiveLibrary'](false);
      expect(close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['close', 'destroy', 'update'])('cancels a scheduled retry on %s', async (action) => {
    const { load, page, movies, close } = setup({ instance: 'main', movie: '7' });
    await load();
    const details = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValue(of(batch('movie')));
    movies.mockImplementation((filter) => (filter.mediaId ? details() : of(batch('movie'))));
    vi.useFakeTimers();
    try {
      await page['refreshLiveLibrary'](false);
      expect(details).toHaveBeenCalledOnce();
      if (action === 'close') close();
      if (action === 'destroy') page.ngOnDestroy();
      if (action === 'update') await page['refreshLiveLibrary'](false);
      vi.advanceTimersByTime(10000);
      expect(details).toHaveBeenCalledTimes(action === 'update' ? 2 : 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('still propagates list refresh failures for the live service to retry', async () => {
    const { load, page, series } = setup({ instance: 'main', movie: '7' });
    await load();
    series.mockReturnValue(throwError(() => new Error('list offline')));
    await expect(page['refreshLiveLibrary'](false)).rejects.toThrow('list offline');
  });

  it('keeps the queued episode in the dialog while the list shows only monitored episodes', async () => {
    const { load, page, open, series } = setup({ instance: 'main', series: '7' });
    const filter = page['filterOptions']().find((option) => option.id === 'episode-monitored-filter')!;
    Object.assign(filter, { selectedValue: 'monitored' });
    series.mockImplementation((request) => {
      const result = batch('series');
      const episodes = [
        { number: 1, monitored: true },
        { number: 2, monitored: false },
      ];
      Object.assign(result.instances[1].rows[1], {
        seasons: [{ number: 1, episodes: request.episodeMonitoredFilter === 'monitored' ? episodes.slice(0, 1) : episodes }],
      });
      return of(result);
    });
    await load();
    expect(open.mock.calls[0][1].data.seriesData.seasons[0].episodes).toHaveLength(2);
    const listed = page['gridItems']().find((item) => item.title === 'main series 7');
    expect(listed?.seriesData?.seasons[0].episodes).toHaveLength(1);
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
    { instance: 'main', movie: '7', connectionId: undefined },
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

  it.each([404, 409])('closes the dialog when the original connection is gone (%i)', async (status) => {
    const { load, movies, page, close, toast } = setup({ instance: 'main', movie: '7' });
    await load();
    movies.mockImplementation((filter) =>
      filter.connectionId === 'source' ? throwError(() => new HttpErrorResponse({ status })) : of(batch('movie')),
    );
    await page['refreshLiveLibrary'](false);
    expect(close).toHaveBeenCalledOnce();
    expect(toast.mock.calls[0][1].data.message).toContain('no longer available');
  });

  it('explains how to recover a link that needs a verified library snapshot', async () => {
    const { load, movies, toast, open } = setup({ instance: 'main', movie: '7' });
    movies.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409, error: { code: 'librarySyncRequired' } })));
    await load();
    expect(toast.mock.calls[0][1].data.message).toContain('Sync the library');
    expect(open).not.toHaveBeenCalled();
  });

  it('reports a failed lookup separately from a missing title', async () => {
    const { load, movies, toast, open } = setup({ instance: 'main', movie: '7' });
    movies.mockReturnValueOnce(throwError(() => new Error('offline')));
    await load();
    await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
    expect(toast.mock.calls[0][1].data.message).toContain('error occurred while loading');
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the newest live result if the first response arrives late', async () => {
    const { load, movies, page, open, toast } = setup({ instance: 'main', movie: '7' });
    const first = new Subject<ReturnType<typeof batch>>();
    movies.mockReturnValueOnce(first);
    await load();
    await page['refreshLiveLibrary'](false);
    first.next({ instances: [] });
    await Promise.resolve();
    expect(open).toHaveBeenCalledOnce();
    expect(toast).not.toHaveBeenCalled();
  });

  it('closes the dialog when the linked title disappears', async () => {
    const { load, movies, page, close, toast } = setup({ instance: 'main', movie: '7' });
    await load();
    movies.mockReturnValue(of({ instances: [] }));
    await page['refreshLiveLibrary'](false);
    expect(close).toHaveBeenCalledOnce();
    expect(toast.mock.calls[0][1].data.message).toContain('no longer available');
  });

  it('does not open a dialog after leaving the library during a lookup', async () => {
    const { load, series, page, open, toast } = setup({ instance: 'main', series: '7' });
    const pending = new Subject<ReturnType<typeof batch>>();
    series.mockReturnValueOnce(pending);
    await load();
    expect(series).toHaveBeenCalledTimes(2);
    page.ngOnDestroy();
    pending.next(batch('series'));
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});
