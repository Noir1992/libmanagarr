import { By } from '@angular/platform-browser';
import { provideRouter, RouterLink } from '@angular/router';
import { SymlinkLiveService } from '../../services/symlink-live.service';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { AppSettingsService } from '../../services/app-settings.service';
import { WatchTrendPage } from './watch-trend.page';
import { WatchPoint } from './watch-trend';

describe('WatchTrendPage', () => {
  const library = { movies: { watched: 1, total: 2 }, episodes: { watched: 2, total: 10 } };
  const requests = { movies: { watched: 1, total: 1 }, episodes: { watched: 0, total: 0 } };
  const point: WatchPoint = {
    occurredAt: '2026-03-01T10:00:00Z',
    library,
    users: [
      { id: '1', name: 'Alex', library, requests },
      { id: '2', name: 'Bo', library, requests: null },
    ],
  };

  const active = { connected: true, hasHistory: true, lastObserved: point.occurredAt };
  const retained = { ...active, connected: false };
  function create(status: { connected: boolean; hasHistory: boolean; lastObserved: string | null } = active) {
    let refresh!: () => Promise<void>;
    const unsubscribe = vi.fn();
    TestBed.configureTestingModule({
      imports: [WatchTrendPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SymlinkLiveService,
          useValue: {
            subscribeArea: (area: string, callback: () => Promise<void>) => {
              expect(area).toBe('watch');
              refresh = callback;
              void refresh();
              return unsubscribe;
            },
          },
        },
        { provide: AppSettingsService, useValue: { formatDate: (value: string) => value } },
      ],
    });
    const fixture = TestBed.createComponent(WatchTrendPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/playback/status').flush(status);
    const response = http.expectOne((req) => req.url === '/api/playback/timeline' && req.params.has('start') && req.params.has('end'));
    const request = {
      flush(points: WatchPoint[] | null, error?: { status: number; statusText: string }) {
        if (!points) return response.flush(null, error);
        response.flush({
          initial: null,
          through: null,
          changes: points.map((point, index) => ({
            ...point,
            removed: points[index - 1]?.users.filter((old) => !point.users.some((u) => u.id === old.id)).map((u) => u.id) ?? [],
          })),
        });
      },
    };
    return { fixture, request, http, refresh, unsubscribe, host: fixture.nativeElement as HTMLElement };
  }

  it('hides the date filter until a connection or retained history is available', async () => {
    const { fixture, request, host } = create({ connected: false, hasHistory: false, lastObserved: null });
    expect(host.querySelector('app-page-filter')).toBeNull();
    request.flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('app-page-filter')).toBeNull();
    expect(host.querySelector('.no-arr-instances-configured-state')?.textContent).toContain('No Jellyfin connection configured.');
  });

  it('shows the same empty state as Library Trend while waiting for the first sync', async () => {
    const { fixture, request, host } = create({ connected: true, hasHistory: false, lastObserved: null });
    request.flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('app-no-arr-instances-configured-section')).toBeNull();
    expect(host.querySelector('app-page-filter')).toBeTruthy();
    expect(host.querySelector('.no-data-state')).toBeTruthy();
  });

  it('shows the last observation outside the range, then reflects live reconnection', async () => {
    const { fixture, request, host, http, refresh } = create(retained);
    request.flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.textContent).toContain('No active Jellyfin connection. Data through ' + point.occurredAt);
    expect(host.querySelector('app-no-data-section')?.textContent).toContain('No data available for the current filter');
    expect(host.querySelector('app-page-filter')).toBeTruthy();
    const update = refresh();
    http.expectOne('/api/playback/status').flush(active);
    http.expectOne((req) => req.url === '/api/playback/timeline').flush({ initial: null, through: null, changes: [] });
    await update;
    fixture.detectChanges();
    expect(host.querySelector('.history-notice')).toBeNull();
    http.verify();
  });

  it('confirms deletion, keeps data on failure and links to connections after success', async () => {
    const { fixture, request, host, http } = create(retained);
    request.flush([point]);
    await fixture.whenStable();
    fixture.detectChanges();
    async function confirm(value: boolean) {
      host.querySelector<HTMLButtonElement>('.history-notice button')!.click();
      await fixture.whenStable();
      const dialog = document.querySelector('mat-dialog-container')!;
      expect(dialog.textContent).toContain('Permanently delete');
      dialog.querySelector<HTMLButtonElement>(value ? '.danger-button' : '.close-button')!.click();
      await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
    }
    await confirm(false);
    http.verify();
    await confirm(true);
    http.expectOne({ method: 'DELETE', url: '/api/playback/history' }).flush(null, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Could not delete history');
    expect(host.querySelector('app-trend-chart-widget')).toBeTruthy();
    await confirm(true);
    http.expectOne('/api/playback/history').flush(null);
    await Promise.resolve();
    http.expectOne('/api/playback/status').flush({ connected: false, hasHistory: false, lastObserved: null });
    http.expectOne((req) => req.url === '/api/playback/timeline').flush({ initial: null, through: null, changes: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('.history-notice')).toBeNull();
    expect(host.querySelector('app-page-filter')).toBeNull();
    const card = fixture.debugElement.query(By.css('.no-arr-instances-configured-state'));
    expect(card.nativeElement.textContent).toContain('No Jellyfin connection configured.');
    expect(card.nativeElement.textContent).toContain('Click here to configure Jellyfin');
    expect(card.injector.get(RouterLink).urlTree?.toString()).toBe('/settings?tab=connections');
    http.verify();
  });

  it('zooms between daily, hourly and individual changes locally and retains zoom on live updates', async () => {
    const { fixture, request, http, host, refresh, unsubscribe } = create();
    const series = Array.from({ length: 33 }, (_, day) => ({
      ...point,
      occurredAt: new Date(Date.UTC(2026, 0, day + 1, 10)).toISOString(),
    }));
    request.flush(series);
    await fixture.whenStable();
    fixture.detectChanges();
    const chart = host.querySelector('app-trend-chart-widget')!;
    const label = () => chart.querySelector('.trend-zoom-hint strong')!.textContent;
    const zoom = () => {
      chart.querySelectorAll<HTMLButtonElement>('.trend-zoom-controls button')[1].click();
      fixture.detectChanges();
    };
    expect(label()).toContain('Daily');
    zoom();
    zoom();
    expect(label()).toContain('Hourly');
    for (let i = 0; i < 4; i++) zoom();
    expect(label()).toContain('Individual changes');
    http.verify();
    const update = refresh();
    http.expectOne('/api/playback/status').flush(active);
    http
      .expectOne((req) => req.url === '/api/playback/timeline')
      .flush({ initial: series[0], changes: [], through: series[32].occurredAt });
    await update;
    fixture.detectChanges();
    expect(label()).toContain('Individual changes');
    fixture.destroy();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('renders eight charts, shows precise counts on hover and hides a line and its table row together', async () => {
    const { fixture, request, host } = create();
    request.flush([point, { ...point, occurredAt: '2026-03-02T10:00:00Z' }]);
    await fixture.whenStable();
    fixture.detectChanges();
    const charts = host.querySelectorAll('app-trend-chart-widget');
    expect(charts).toHaveLength(8);
    expect(Array.from(host.querySelectorAll('.trend-overview-item-label'), (item) => item.textContent?.trim())).toEqual([
      'Watched Files',
      'Watched Movies',
      'Watched Episodes',
    ]);
    const [media, byUser] = charts;
    expect(Array.from(charts, (chart) => chart.querySelector('.card-title')?.textContent?.trim())).toEqual([
      'Watched Media',
      'Watched Media by User',
      'Watched Movies by User',
      'Watched Series by User',
      'Requested Media Watched',
      'Requested Media Watched by User',
      'Requested Movies Watched by User',
      'Requested Series Watched by User',
    ]);
    expect(media.querySelectorAll('path.trend-line')).toHaveLength(3);
    expect(byUser.querySelectorAll('path.trend-line')).toHaveLength(2);
    expect(charts[4].querySelectorAll('path.trend-line')).toHaveLength(3);
    expect(charts[5].querySelectorAll('path.trend-line')).toHaveLength(1);
    expect(byUser.querySelector('path')?.style.stroke).toBe(charts[5].querySelector('path')?.style.stroke);
    const svg = media.querySelector('svg.trend-chart')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 160));
    svg.dispatchEvent(new MouseEvent('mouseenter', { clientX: 32 }));
    fixture.detectChanges();
    const cells = () => Array.from(media.querySelectorAll('tbody tr:first-child td'), (td) => td.textContent?.trim());
    expect(cells()).toEqual(['3', '12', '25.00%']);
    expect(media.querySelectorAll('.trend-point')).toHaveLength(3);
    svg.dispatchEvent(new MouseEvent('mouseleave'));
    const trigger = media.querySelector('.trend-zoom-controls button:last-of-type')!;
    expect(trigger.getAttribute('aria-label')).toBe('Filter media types');
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatMenuHarness.with({ selector: '[aria-label="Filter media types"]' }),
    );
    await menu.open();
    const items = await menu.getItems();
    expect(items).toHaveLength(3);
    expect(await items[0].getText()).toContain('Total');
    expect(await items[1].getText()).toContain('Movies');
    expect(await items[2].getText()).toContain('Series (episodes)');
    await items[0].click();
    expect(await menu.isOpen()).toBe(true);
    expect(trigger.classList.contains('filtered')).toBe(true);
    await menu.close();
    fixture.detectChanges();
    svg.dispatchEvent(new MouseEvent('mousemove', { clientX: 32 }));
    fixture.detectChanges();
    expect(cells()).toEqual(['1', '2', '50.00%']);
    expect(media.querySelectorAll('.trend-point')).toHaveLength(2);
    expect(media.querySelectorAll('path.trend-line')).toHaveLength(2);
    svg.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(media.querySelector('table')).toBeNull();
    expect(fixture.componentInstance['models']()[7].chart.points[0].rows?.[0]).toMatchObject({ percentage: '–', y: null });
  });
  it('explains the request list beside the heading and excludes users without requests only from request charts', async () => {
    const { fixture, request, host } = create();
    const empty = { watched: 0, total: 0 };
    const user = { id: '3', name: 'Sam', library, requests: { movies: empty, episodes: empty } };
    request.flush([{ ...point, users: [...point.users, user] }]);
    await fixture.whenStable();
    fixture.detectChanges();

    const header = host.querySelector('.request-header')!;
    expect(header.querySelector('h2')?.textContent).toBe('Request Watch Trend');
    expect(header.textContent).not.toContain('Bo');
    expect(header.textContent).not.toContain('Sam');
    const info = header.querySelector<HTMLButtonElement>('app-info-icon button')!;
    expect(info.getAttribute('aria-label')).toContain('Users without requests');
    info.click();
    fixture.detectChanges();
    expect(document.querySelector('.info-popover')?.textContent).toContain('Only available movies and episodes count.');

    const models = fixture.componentInstance['models']();
    expect(models[1].chart.table?.lines.map((line) => line.name)).toEqual(['Alex', 'Bo', 'Sam']);
    for (const { chart } of models.slice(5)) {
      expect(chart.table?.lines.map((line) => line.name)).toEqual(['Alex']);
      expect(chart.points[0].rows?.map((row) => row.name)).toEqual(['Alex']);
    }
  });

  it('combines personal request counts per date before calculating the media percentages', async () => {
    const { fixture, request, host } = create();
    const other = {
      id: '3',
      name: 'Sam',
      library,
      requests: { movies: { watched: 1, total: 3 }, episodes: { watched: 1, total: 6 } },
    };
    request.flush([
      point,
      { ...point, occurredAt: '2026-03-02T10:00:00Z', users: [point.users[1]] },
      { ...point, occurredAt: '2026-03-03T10:00:00Z', users: [...point.users, other] },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();
    const aggregate = fixture.componentInstance['models']()[4].chart;
    expect(aggregate.points[0].rows?.[0]).toMatchObject({ watched: 1, total: 1, percentage: '100.00%' });
    expect(aggregate.points[0].rows?.[2]).toMatchObject({ percentage: '–', y: null });
    expect(aggregate.points[1].rows).toEqual([]);
    const chart = host.querySelectorAll('app-trend-chart-widget')[4];
    expect(chart.querySelector('.line-filter')?.getAttribute('aria-label')).toBe('Filter media types');
    const svg = chart.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 160));
    svg.dispatchEvent(new MouseEvent('mousemove', { clientX: 300 }));
    fixture.detectChanges();
    expect(chart.querySelector('thead')?.textContent).toContain('Requested');
    expect(
      Array.from(chart.querySelectorAll<HTMLTableRowElement>('tbody tr'), (row) =>
        Array.from(row.cells, (cell) => cell.textContent?.trim()),
      ),
    ).toEqual([
      ['Total', '3', '10', '30.00%'],
      ['Movies', '2', '4', '50.00%'],
      ['Series (episodes)', '1', '6', '16.67%'],
    ]);
  });

  it('keeps the first row at the top and centers the title alongside the controls until they wrap', async () => {
    const { fixture, request, host } = create();
    request.flush([point]);
    await fixture.whenStable();
    fixture.detectChanges();
    const header = host.querySelector<HTMLElement>('.trend-chart-card .card-header')!;
    const title = header.querySelector('.card-title')!;
    const controls = header.querySelector('.trend-zoom-controls')!;
    header.style.boxSizing = 'content-box';
    header.style.height = '120px';
    header.style.width = '800px';
    const text = document.createRange();
    text.selectNodeContents(title);
    const required =
      text.getBoundingClientRect().width + controls.getBoundingClientRect().width + parseFloat(getComputedStyle(header).columnGap);
    header.style.width = Math.ceil(required) + 'px';
    const top = header.getBoundingClientRect().top + parseFloat(getComputedStyle(header).paddingTop);
    const titleBox = title.getBoundingClientRect();
    const controlsBox = controls.getBoundingClientRect();
    expect(Math.min(titleBox.top, controlsBox.top)).toBeCloseTo(top);
    expect(titleBox.top + titleBox.height / 2).toBeCloseTo(controlsBox.top + controlsBox.height / 2, 1);
    header.style.width = Math.ceil(required) - 1 + 'px';
    expect(title.getBoundingClientRect().top).toBeCloseTo(top);
    expect(controls.getBoundingClientRect().top).toBeCloseTo(
      title.getBoundingClientRect().bottom + parseFloat(getComputedStyle(header).rowGap),
    );
  });

  it('filters users per chart from the menu after the navigation buttons and updates the tooltip', async () => {
    const { fixture, request, host } = create();
    request.flush([point, { ...point, occurredAt: '2026-03-02T10:00:00Z' }]);
    await fixture.whenStable();
    fixture.detectChanges();
    const charts = host.querySelectorAll('app-trend-chart-widget');
    expect(host.querySelectorAll('.line-filter')).toHaveLength(8);
    const chart = charts[1];
    const trigger = chart.querySelector('.trend-zoom-controls button:last-of-type')!;
    expect(trigger.getAttribute('aria-label')).toBe('Filter users');
    const menus = await TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(
      MatMenuHarness.with({ selector: '[aria-label="Filter users"]' }),
    );
    expect(menus).toHaveLength(6);
    const menu = menus[0];
    await menu.open();
    const items = await menu.getItems();
    expect(items).toHaveLength(2);
    expect(await items[0].getText()).toContain('Alex');
    await items[0].click();
    expect(await menu.isOpen()).toBe(true);
    expect(await (await items[0].host()).getAttribute('aria-checked')).toBe('false');
    expect(trigger.classList.contains('filtered')).toBe(true);
    expect(chart.querySelectorAll('.trend-line')).toHaveLength(1);
    expect(charts[2].querySelectorAll('.trend-line')).toHaveLength(2);
    await menu.close();
    const svg = chart.querySelector('svg')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 160));
    svg.dispatchEvent(new MouseEvent('mousemove', { clientX: 32 }));
    fixture.detectChanges();
    expect(chart.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(chart.querySelector('tbody th')?.textContent).toContain('Bo');
    await menu.open();
    await (await menu.getItems())[0].click();
    expect(trigger.classList.contains('filtered')).toBe(false);
    expect(chart.querySelectorAll('.trend-line')).toHaveLength(2);
    await menu.close();
    await menus[3].open();
    expect(await menus[3].getItems()).toHaveLength(1);
    await menus[3].close();
  });

  it('follows the closest date after a mouse click and dismisses on leave at every chart width', async () => {
    const { fixture, request, host } = create();
    const later = { ...point, occurredAt: '2026-03-02T10:00:00Z', library: { ...library, movies: { watched: 2, total: 2 } } };
    request.flush([point, later]);
    await fixture.whenStable();
    fixture.detectChanges();
    const svg = host.querySelector('svg.trend-chart[aria-label="Watched Media"]')!;
    const bounds = vi.spyOn(svg, 'getBoundingClientRect');
    for (const width of [320, 960]) {
      bounds.mockReturnValue(new DOMRect(0, 0, width, 160));
      svg.dispatchEvent(new MouseEvent('mousemove', { clientX: width * 0.15, clientY: 75 }));
      fixture.detectChanges();
      const popup = host.querySelector<HTMLElement>('.trend-tooltip')!;
      expect(getComputedStyle(popup).position).toBe('fixed');
      expect(getComputedStyle(popup).pointerEvents).toBe('none');
      expect(popup.textContent).toContain('25.00%');
      expect(popup.querySelector('button')).toBeNull();
      svg.dispatchEvent(new PointerEvent('click', { pointerType: 'mouse', clientX: width * 0.15, clientY: 75 }));
      svg.dispatchEvent(new MouseEvent('mousemove', { clientX: width * 0.88, clientY: 60 }));
      fixture.detectChanges();
      expect(popup.textContent).toContain('33.33%');
      expect(popup.textContent).toContain(later.occurredAt);
      expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
      svg.dispatchEvent(new MouseEvent('mouseleave'));
      fixture.detectChanges();
      expect(host.querySelector('.trend-tooltip')).toBeNull();
    }
  });

  it('uses the Library Trend point position and keeps it stable as the mouse moves vertically', async () => {
    const { fixture, request, host } = create();
    request.flush([point]);
    await fixture.whenStable();
    fixture.detectChanges();
    const svg = host.querySelector('svg.trend-chart[aria-label="Watched Media"]')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 960, 360));
    for (const clientY of [50, 275]) {
      svg.dispatchEvent(new MouseEvent('mousemove', { clientX: 480, clientY }));
      fixture.detectChanges();
      const popup = host.querySelector<HTMLElement>('.trend-tooltip')!;
      // The single sample is centered at x=504. The total (25%) is at y=234.
      expect(popup.style.getPropertyValue('--point-x')).toBe('514px');
      expect(popup.style.top).toBe('266px');
      expect(popup.querySelectorAll('tbody tr')).toHaveLength(3);
    }
    svg.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(host.querySelector('.trend-tooltip')).toBeNull();
  });

  it('keeps a tapped table through synthetic mouseleave and closes it when focus leaves the plot', async () => {
    const { fixture, request, host } = create();
    request.flush([point, { ...point, occurredAt: '2026-03-02T10:00:00Z' }]);
    await fixture.whenStable();
    fixture.detectChanges();
    const plot = host.querySelector('svg.trend-chart')!;
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 160));
    for (const [x, date] of [
      [32, '2026-03-01'],
      [280, '2026-03-02'],
    ] as const) {
      plot.dispatchEvent(new PointerEvent('click', { pointerType: 'touch', clientX: x }));
      plot.dispatchEvent(new MouseEvent('mouseleave'));
      fixture.detectChanges();
      expect(host.querySelector('.trend-table')?.textContent).toContain(date);
    }
    host.querySelector<HTMLButtonElement>('.line-filter')!.focus();
    fixture.detectChanges();
    expect(host.querySelector('.trend-table')).toBeNull();
  });

  it('sizes the overview bars by watched share and leaves categories without files empty', async () => {
    const { fixture, request, host } = create();
    request.flush([{ ...point, library: { movies: { watched: 3, total: 4 }, episodes: { watched: 0, total: 0 } } }]);
    await fixture.whenStable();
    fixture.detectChanges();
    const bars = host.querySelectorAll<HTMLElement>('.watch-progress span');
    expect(Array.from(bars, (bar) => bar.style.width)).toEqual(['75%', '75%', '0%']);
    expect(host.querySelectorAll('.trend-overview-item-value')[2].textContent).toContain('–');
  });

  it('keeps general charts when no Seerr data exists', async () => {
    const { fixture, request, host } = create();
    request.flush([{ ...point, users: [point.users[1]] }]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelectorAll('app-trend-chart-widget')).toHaveLength(4);
    expect(host.textContent).toContain('No request data');
  });
  it('distinguishes a failed fetch from an empty history', async () => {
    const { fixture, request, host } = create();
    request.flush(null, { status: 500, statusText: 'Failure' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('[role=alert]')).toBeTruthy();
  });
});
