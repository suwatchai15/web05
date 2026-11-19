import { Appointment, Sale } from './models';

/** Branches default to Thailand; used until the selected branch (and its time zone) is known. */
export const defaultTimeZone = 'Asia/Bangkok';

const wallClockFormats = new Map<string, Intl.DateTimeFormat>();

/** The calendar date and clock time `date` shows on a wall clock in `timeZone`. */
function wallClock(date: Date, timeZone: string) {
  let format = wallClockFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    wallClockFormats.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(date).map((part) => [part.type, part.value]));
  return {
    year: Number(parts['year']), month: Number(parts['month']), day: Number(parts['day']),
    hour: Number(parts['hour']) % 24, minute: Number(parts['minute']), second: Number(parts['second']),
  };
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** `YYYY-MM-DD` of `date` in `timeZone` (the branch's, not the browser's). */
export function localDateValue(date: Date, timeZone: string): string {
  const wall = wallClock(date, timeZone);
  return `${pad(wall.year, 4)}-${pad(wall.month)}-${pad(wall.day)}`;
}

/** Today's `YYYY-MM-DD` in `timeZone`. */
export function todayValue(timeZone: string, now = new Date()): string {
  return localDateValue(now, timeZone);
}

/** Minutes since midnight of `date` in `timeZone`. */
export function minutesOfDay(date: Date, timeZone: string): number {
  const wall = wallClock(date, timeZone);
  return wall.hour * 60 + wall.minute;
}

/** `HH:mm` of `date` in `timeZone`. */
export function timeValue(date: Date, timeZone: string): string {
  const wall = wallClock(date, timeZone);
  return `${pad(wall.hour)}:${pad(wall.minute)}`;
}

/** Shifts a `YYYY-MM-DD` value by whole calendar days. */
export function addDays(dateValue: string, days: number): string {
  const [year, month, day] = dateValue.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** How far `timeZone`'s wall clock is ahead of UTC at `instant`, in ms. */
function zoneOffset(instant: number, timeZone: string): number {
  const wall = wallClock(new Date(instant), timeZone);
  const wallAsUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return wallAsUtc - Math.floor(instant / 1000) * 1000;
}

/** The instant a wall clock in `timeZone` shows `dateValue` `time` (`HH:mm`). */
export function zonedDateTime(dateValue: string, time: string, timeZone: string): Date {
  const [year, month, day] = dateValue.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes settle the offset around DST changes; Thailand has none, but branch zones are configurable.
  const first = wallAsUtc - zoneOffset(wallAsUtc, timeZone);
  return new Date(wallAsUtc - zoneOffset(first, timeZone));
}

/** Midnight-to-midnight bounds of a `YYYY-MM-DD` day in `timeZone`, as ISO strings for API range queries. */
export function dayRange(dateValue: string, timeZone: string): { from: string; to: string } {
  return {
    from: zonedDateTime(dateValue, '00:00', timeZone).toISOString(),
    to: zonedDateTime(addDays(dateValue, 1), '00:00', timeZone).toISOString(),
  };
}

/** Thai label of a `YYYY-MM-DD` calendar day (no time zone involved). */
export function dateLabel(dateValue: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }): string {
  return new Intl.DateTimeFormat('th-TH', { ...options, timeZone: 'UTC' }).format(new Date(`${dateValue}T12:00:00Z`));
}

export function timeLabel(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(value));
}

export function dateTimeLabel(value: string, timeZone: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }): string {
  return new Intl.DateTimeFormat('th-TH', { ...options, timeZone }).format(new Date(value));
}

export function statusLabel(status: Appointment['status']): string {
  return status === 'Scheduled' ? 'นัดหมายแล้ว'
    : status === 'InProgress' ? 'กำลังให้บริการ'
      : status === 'Completed' ? 'เสร็จสิ้น' : 'ยกเลิก';
}

export function paymentMethodLabel(method: Sale['paymentMethod']): string {
  return { Cash: 'เงินสด', BankTransfer: 'QR พร้อมเพย์', Card: 'บัตรเครดิต' }[method];
}
