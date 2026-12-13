import { registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import localeFr from '@angular/common/locales/fr';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DateDisplayFormat, TimeDisplayFormat } from '../interfaces/general/date-time-format';
import { formatAppDate } from '../utils/format-app-date';
import { AppSettingsService } from './app-settings.service';
import { AppDateAdapter } from './app-date-adapter';

registerLocaleData(localeDe);
registerLocaleData(localeFr);

describe('AppDateAdapter', () => {
  const dateFormat = signal<DateDisplayFormat>('Auto');
  const timeFormat = signal<TimeDisplayFormat>('Auto');
  const localeId = signal('en-US');
  let adapter: AppDateAdapter;
  const date = new Date(2026, 11, 13, 17, 4);

  beforeEach(() => {
    dateFormat.set('Auto');
    timeFormat.set('Auto');
    localeId.set('en-US');
    TestBed.configureTestingModule({
      providers: [
        AppDateAdapter,
        {
          provide: AppSettingsService,
          useValue: {
            dateFormat,
            timeFormat,
            localeId,
            formatDate: (value: Date, format: string) => formatAppDate(value, format, localeId(), dateFormat(), timeFormat()),
          },
        },
      ],
    });
    adapter = TestBed.inject(AppDateAdapter);
  });

  it.each(['en-US', 'de', 'fr'])('round trips the language default input for %s', (locale) => {
    localeId.set(locale);
    expect(adapter.parse(adapter.format(date, 'appDate'))).toEqual(new Date(2026, 11, 13));
  });

  it.each([
    ['DayMonthYear', '13.12.2026'],
    ['MonthDayYear', '12/13/2026'],
    ['YearMonthDay', '2026-12-13'],
  ] as const)('round trips %s independently of language', (format, expected) => {
    localeId.set('fr');
    dateFormat.set(format);
    expect(adapter.format(date, 'appDate')).toBe(expected);
    expect(adapter.parse(expected)).toEqual(new Date(2026, 11, 13));
  });

  it('rejects invalid calendar dates without overflowing into the next month', () => {
    dateFormat.set('DayMonthYear');
    for (const invalid of ['31.02.2026', '29.02.2026', '01.13.2026', 'hello']) {
      expect(adapter.isValid(adapter.parse(invalid)!)).toBe(false);
    }
    expect(adapter.parse('29.02.2024')).toEqual(new Date(2024, 1, 29));
    expect(adapter.parse('')).toBeNull();
  });

  it('updates the displayed time when the preference changes', () => {
    timeFormat.set('Hour24');
    expect(adapter.format(date, 'appTime')).toBe('17:04');
    timeFormat.set('Hour12');
    expect(adapter.format(date, 'appTime')).toBe('5:04 PM');
    expect(adapter.parseTime('5:04 PM')?.getHours()).toBe(17);
    expect(adapter.parseTime('17:04')?.getHours()).toBe(17);
  });
});
