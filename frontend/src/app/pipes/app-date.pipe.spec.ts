import { Component, signal } from '@angular/core';
import { DateDisplayFormat } from '../interfaces/general/date-time-format';
import { formatAppDate } from '../utils/format-app-date';
import { TestBed } from '@angular/core/testing';
import { AppDatePipe } from './app-date.pipe';
import { AppSettingsService } from '../services/app-settings.service';

describe('AppDatePipe', () => {
  let pipe: AppDatePipe;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        AppDatePipe,
        {
          provide: AppSettingsService,
          useValue: {
            formatDate: (value: string, format: string): string => formatAppDate(value, format, 'en-US'),
          },
        },
      ],
    });

    pipe = TestBed.inject(AppDatePipe);
  });

  it('should format dates using the app locale', () => {
    expect(pipe.transform('2024-01-15T12:34:56Z', 'mediumDate')).toContain('2024');
  });

  it('should return a dash for missing values', () => {
    expect(pipe.transform(null)).toBe('-');
  });
});

@Component({ imports: [AppDatePipe], template: `{{ value | appDate }}` })
class DateHost {
  readonly value = '2026-12-13';
}

describe('AppDatePipe preference changes', () => {
  it('updates an existing view without changing its date input', async () => {
    const preference = signal<DateDisplayFormat>('YearMonthDay');
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AppSettingsService,
          useValue: {
            formatDate: (value: string, format: string) => formatAppDate(value, format, 'en-US', preference()),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DateHost);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('2026-12-13');
    preference.set('DayMonthYear');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('13.12.2026');
  });
});
