import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of, Subject } from 'rxjs';
import { userEvent } from 'vitest/browser';
import { CalendarResponse } from '../../interfaces/calendar/calendar-response';
import { AppSettingsService } from '../../services/app-settings.service';
import { CalendarApiService } from '../../services/calendar-api.service';
import { CalendarPage } from './calendar.page';
import { dayKeyFromDate } from './calendar.utils';

describe('Calendar navigation', () => {
  const response = (): CalendarResponse => ({
    fetchedAt: new Date().toISOString(),
    instances: [],
    entries: ['A', 'B', 'C'].map((title, index) => ({
      id: title,
      title,
      application: 'Radarr',
      instanceId: 'movies',
      instanceName: 'Movies',
      mediaId: index + 1,
      seriesId: null,
      titleSlug: null,
      episodeTitle: null,
      seasonNumber: null,
      episodeNumber: null,
      releaseType: 'Digital',
      releaseDate: dayKeyFromDate(new Date()),
      releaseDateTimeUtc: null,
      hasFile: true,
    })),
  });

  async function render(view: 'week' | 'agenda', today = new Date()) {
    const results = new Subject<CalendarResponse>();
    const fetchCalendar = vi.fn().mockReturnValueOnce(of(response())).mockReturnValue(results);
    const open = vi.fn();
    await TestBed.configureTestingModule({
      imports: [CalendarPage],
      providers: [
        { provide: CalendarApiService, useValue: { fetchCalendar } },
        { provide: MatDialog, useValue: { open } },
        {
          provide: AppSettingsService,
          useValue: {
            loadInstances: async () => undefined,
            radarrInstances: () => [{ id: 'movies' }],
            sonarrInstances: () => [],
            localeId: () => 'en-US',
            formatDate: (date: Date) => date.toDateString(),
          },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(CalendarPage);
    const page = fixture.componentInstance;
    page['viewMode'].set(view);
    page['now'].set(today);
    page['anchorDate'].set(today);
    if (view === 'week') fixture.nativeElement.style.cssText = 'display:block;width:380px';
    page['hiddenReleaseTypes'].set(new Set());
    fixture.detectChanges();
    await vi.waitFor(() => expect(fetchCalendar).toHaveBeenCalled());
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    return { fixture, page, root, results, open, fetchCalendar };
  }

  it.each([7, 11])('reveals today only when outside the week viewport (day %i)', async (day) => {
    // Monday starts in view, Friday requires horizontal scrolling.
    const { root, page, fixture, results } = await render('week', new Date(2026, 11, day));
    const viewport = root.querySelector<HTMLElement>('.calendar-week-scroll')!;
    const today = viewport.querySelector('.is-today')!.getBoundingClientRect();
    expect(today.left).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().left);
    expect(today.right).toBeLessThanOrEqual(viewport.getBoundingClientRect().right);
    expect(viewport.scrollLeft > 0).toBe(day === 11);

    viewport.scrollLeft = 100;
    page['load']('poll');
    fixture.detectChanges();
    results.next(response());
    fixture.detectChanges();
    expect(root.querySelector('.calendar-week-scroll')?.scrollLeft).toBe(100);
  });

  it.each(['week', 'agenda'] as const)('shows loading instead of an empty %s while retrying a failed poll', async (view) => {
    const { fixture, page, root, results, fetchCalendar } = await render(view);
    page['load']('poll');
    results.error(new Error('offline'));
    fixture.detectChanges();
    expect(root.querySelector('app-loading-error-section')).toBeTruthy();

    const retry = new Subject<CalendarResponse>();
    fetchCalendar.mockReturnValueOnce(retry);
    page['load']('poll');
    fixture.detectChanges();
    expect(root.querySelector('app-loading-section')).toBeTruthy();
    expect(root.querySelector('app-no-data-section')).toBeNull();
    retry.next(response());
    retry.complete();
    fixture.detectChanges();
    expect(root.querySelector('app-loading-section')).toBeNull();
    expect(root.querySelector('app-loading-error-section')).toBeNull();
  });

  async function renderAgenda() {
    const { fixture, page, root, results, open } = await render('agenda');
    const rows = root.querySelectorAll<HTMLTableRowElement>('tbody tr');
    expect(rows).toHaveLength(3);
    root.querySelector<HTMLElement>('th:last-child [role="button"]')!.focus();
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(rows[0]);
    return { fixture, page, rows, results, open };
  }

  it('moves through the rows in both directions and opens the focused entry', async () => {
    const { rows, open } = await renderAgenda();
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(rows[1]);
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(rows[0]);
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(rows[1]);
    await userEvent.keyboard('{Enter}');
    expect(open.mock.calls[0][1].data.entry.title).toBe(rows[1].querySelector('.calendar-agenda-title')!.textContent);
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(rows[0]);
    await userEvent.keyboard(' ');
    expect(open.mock.calls[1][1].data.entry.title).toBe(rows[0].querySelector('.calendar-agenda-title')!.textContent);
  });

  it('keeps focus on the same entry when the clock or calendar data updates', async () => {
    const { fixture, page, rows, results } = await renderAgenda();
    page['now'].set(new Date());
    fixture.detectChanges();
    expect(document.activeElement).toBe(rows[0]);
    page['load']('poll');
    fixture.detectChanges();
    expect(document.activeElement).toBe(rows[0]);
    results.next(response());
    results.complete();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.activeElement).toBe(rows[0]);
  });
});
