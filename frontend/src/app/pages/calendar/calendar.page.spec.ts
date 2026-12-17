import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of, Subject } from 'rxjs';
import { userEvent } from 'vitest/browser';
import { CalendarResponse } from '../../interfaces/calendar/calendar-response';
import { AppSettingsService } from '../../services/app-settings.service';
import { CalendarApiService } from '../../services/calendar-api.service';
import { CalendarPage } from './calendar.page';
import { dayKeyFromDate } from './calendar.utils';

describe('Calendar agenda keyboard navigation', () => {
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

  async function renderAgenda() {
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
    page['viewMode'].set('agenda');
    page['hiddenReleaseTypes'].set(new Set());
    fixture.detectChanges();
    await vi.waitFor(() => expect(fetchCalendar).toHaveBeenCalled());
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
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
