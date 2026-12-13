import { formatDate, registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import localeFr from '@angular/common/locales/fr';
import { formatAppDate } from './format-app-date';

registerLocaleData(localeDe);
registerLocaleData(localeFr);
const value = new Date(2026, 11, 13, 17, 4, 5);

describe('formatAppDate', () => {
  it.each(['en-US', 'de', 'fr'])('uses language defaults for %s', (locale) => {
    for (const format of ['mediumDate', 'medium', 'short', 'shortTime']) {
      expect(formatAppDate(value, format, locale)).toBe(formatDate(value, format, locale));
    }
  });
  it.each([
    ['DayMonthYear', '13.12.2026'],
    ['MonthDayYear', '12/13/2026'],
    ['YearMonthDay', '2026-12-13'],
  ] as const)('uses %s for every complete date display', (format, expected) => {
    for (const context of ['shortDate', 'mediumDate', 'longDate', 'fullDate']) {
      expect(formatAppDate(value, context, 'en-US', format)).toBe(expected);
    }
    expect(formatAppDate(value, 'medium', 'fr', format, 'Hour24')).toBe(`${expected}, 17:04:05`);
  });
  it('keeps date and time overrides independent', () => {
    expect(formatAppDate(value, 'shortTime', 'de', 'YearMonthDay', 'Hour12')).toBe('5:04 PM');
    expect(formatAppDate(value, 'mediumTime', 'en-US', 'Auto', 'Hour24')).toBe('17:04:05');
    expect(formatAppDate(value, 'mediumDate', 'fr', 'Auto', 'Hour12')).toBe(formatDate(value, 'mediumDate', 'fr'));
    expect(formatAppDate(value, 'medium', 'en-US', 'YearMonthDay')).toBe(`2026-12-13, ${formatDate(value, 'mediumTime', 'en-US')}`);
  });
  it('preserves calendar weekday and month headings', () => {
    expect(formatAppDate(value, 'EEEE', 'de', 'YearMonthDay')).toBe('Sonntag');
    expect(formatAppDate(value, 'LLLL y', 'fr', 'YearMonthDay')).toBe('décembre 2026');
  });
});
