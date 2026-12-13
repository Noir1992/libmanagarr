import { effect, inject, Injectable } from '@angular/core';
import { DateAdapter, MAT_DATE_FORMATS, MAT_NATIVE_DATE_FORMATS, NativeDateAdapter } from '@angular/material/core';
import { AppSettingsService } from './app-settings.service';

@Injectable()
export class AppDateAdapter extends NativeDateAdapter {
  private readonly settings = inject(AppSettingsService);
  private readonly settingsEffect = effect(() => {
    this.settings.dateFormat();
    this.settings.timeFormat();
    this.setLocale(this.settings.localeId());
  });

  override format(date: Date, displayFormat: object | string): string {
    if (displayFormat === 'appDate') {
      return this.settings.dateFormat() === 'Auto'
        ? new Intl.DateTimeFormat(this.settings.localeId(), { year: 'numeric', month: 'numeric', day: 'numeric' }).format(date)
        : this.settings.formatDate(date, 'shortDate');
    }
    if (displayFormat === 'appTime') return this.settings.formatDate(date, 'shortTime');
    return super.format(date, displayFormat);
  }

  override parse(value: unknown): Date | null {
    if (typeof value !== 'string' || !value.trim()) return value ? super.parse(value) : null;
    const format = this.settings.dateFormat();
    let order: string[];
    switch (format) {
      case 'Auto':
        order = new Intl.DateTimeFormat(this.settings.localeId())
          .formatToParts(new Date(2006, 10, 22))
          .filter((part) => ['year', 'month', 'day'].includes(part.type))
          .map((part) => part.type);
        break;
      case 'YearMonthDay':
        order = ['year', 'month', 'day'];
        break;
      case 'MonthDayYear':
        order = ['month', 'day', 'year'];
        break;
      default:
        order = ['day', 'month', 'year'];
    }
    const parts = value.trim().split(/[.\-/\s]+/);
    if (parts.length !== 3 || parts.some((part) => !/^\d+$/.test(part))) return this.invalid();
    const fields = Object.fromEntries(order.map((key, index) => [key, Number(parts[index])]));
    const year = fields['year'],
      month = fields['month'],
      day = fields['day'];
    if (year < 100 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return this.invalid();
    const date = this.createDate(year, month - 1, 1);
    date.setDate(day);
    return date.getMonth() === month - 1 ? date : this.invalid();
  }
}

export const APP_DATE_ADAPTER_PROVIDERS = [
  { provide: DateAdapter, useClass: AppDateAdapter },
  {
    provide: MAT_DATE_FORMATS,
    useValue: {
      ...MAT_NATIVE_DATE_FORMATS,
      display: { ...MAT_NATIVE_DATE_FORMATS.display, dateInput: 'appDate', timeInput: 'appTime', timeOptionLabel: 'appTime' },
    },
  },
];
