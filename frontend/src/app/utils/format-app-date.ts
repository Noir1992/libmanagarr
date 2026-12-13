import { formatDate } from '@angular/common';
import { DateDisplayFormat, TimeDisplayFormat } from '../interfaces/general/date-time-format';

export function formatAppDate(
  value: string | number | Date,
  format: string,
  locale: string,
  dateFormat: DateDisplayFormat = 'Auto',
  timeFormat: TimeDisplayFormat = 'Auto',
): string {
  const datePatterns: Record<Exclude<DateDisplayFormat, 'Auto'>, string> = {
    DayMonthYear: 'dd.MM.yyyy',
    MonthDayYear: 'MM/dd/yyyy',
    YearMonthDay: 'yyyy-MM-dd',
  };
  const dateTime = ['short', 'medium', 'long', 'full'].includes(format);
  const timeOnly = format.endsWith('Time');
  const dateOnly = format.endsWith('Date');
  const date = dateFormat === 'Auto' ? null : datePatterns[dateFormat];
  const seconds = !format.startsWith('short');
  const time =
    timeFormat === 'Auto'
      ? null
      : (timeFormat === 'Hour12' ? 'h:mm' : 'HH:mm') + (seconds ? ':ss' : '') + (timeFormat === 'Hour12' ? ' a' : '');
  if (dateTime && (date || time)) {
    return `${formatDate(value, date ?? `${format}Date`, locale)}, ${formatDate(value, time ?? `${format}Time`, locale)}`;
  }
  let displayFormat = format;
  if (timeOnly && time) displayFormat = time;
  if (dateOnly && date) displayFormat = date;
  return formatDate(value, displayFormat, locale);
}
