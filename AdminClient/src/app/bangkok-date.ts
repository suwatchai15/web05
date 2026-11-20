// Shops are in Thailand, so subscription dates mean local midnight in Asia/Bangkok (UTC+7, no DST),
// not UTC midnight, which would start plans 7 hours late.
const BANGKOK_OFFSET = '+07:00';

export function bangkokMidnight(date: string): string {
  return new Date(`${date}T00:00:00${BANGKOK_OFFSET}`).toISOString();
}

export function bangkokDate(instant: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(instant));
}

/** An end date is inclusive: the shop can use the whole day, so access ends at the following midnight. */
export function bangkokEndOfDay(date: string): string {
  const end = new Date(`${date}T00:00:00${BANGKOK_OFFSET}`);
  end.setTime(end.getTime() + 24 * 60 * 60 * 1000);
  return end.toISOString();
}

/** The last day an end instant still allows use: midnight belongs to the previous day. */
export function bangkokEndDate(instant: string): string {
  return bangkokDate(new Date(new Date(instant).getTime() - 1).toISOString());
}

export function todayInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** True once an exclusive end instant has passed: the shop can no longer use that subscription. */
export function hasEnded(instant: string | null | undefined, now = new Date()): boolean {
  return !!instant && new Date(instant).getTime() <= now.getTime();
}
