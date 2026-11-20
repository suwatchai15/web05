const DAY_MS = 86_400_000;
/** Plans and renewals run on Bangkok dates (UTC+7, no daylight saving). */
const BANGKOK_OFFSET_MS = 7 * 3_600_000;

/**
 * Subscription end after renewing for `months`, matching the API's RenewalPeriods.NewEnd: time left on an
 * unexpired subscription is kept; an expired or undated one runs from today through the same date `months`
 * later, stored as the next Bangkok midnight (the inclusive end-date convention).
 */
export function renewalEnd(currentEnd: Date | null, months: number, now = new Date()): Date {
  if (currentEnd && currentEnd.getTime() > now.getTime()) return addBangkokMonths(currentEnd, months);
  const local = new Date(now.getTime() + BANGKOK_OFFSET_MS);
  const tomorrow = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1) - BANGKOK_OFFSET_MS;
  return addBangkokMonths(new Date(tomorrow), months);
}

/** Whole days left, rounded up: 12 hours left reads as 1 day, not 0. */
export function daysLeft(end: Date, now = new Date()): number {
  return Math.ceil((end.getTime() - now.getTime()) / DAY_MS);
}

/** Adds calendar months on the Bangkok date, clamping to the month's last day like .NET's AddMonths. */
function addBangkokMonths(date: Date, months: number): Date {
  const local = new Date(date.getTime() + BANGKOK_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(local.getUTCDate(), lastDay);
  return new Date(Date.UTC(year, month, day, local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds()) - BANGKOK_OFFSET_MS);
}
