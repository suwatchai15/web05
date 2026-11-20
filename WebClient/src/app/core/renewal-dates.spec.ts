import { daysLeft, renewalEnd } from './renewal-dates';

describe('renewal dates', () => {
  const now = new Date('2026-11-21T03:00:00Z'); // 10:00 in Bangkok

  it('adds the months to an unexpired subscription', () => {
    const end = new Date('2026-12-14T17:00:00Z'); // Bangkok midnight starting Dec 15
    expect(renewalEnd(end, 12, now).toISOString()).toBe('2027-12-14T17:00:00.000Z');
  });

  it('starts an expired subscription from today, through the same date months later', () => {
    const expired = new Date('2026-10-31T17:00:00Z');
    // Through the end of Dec 21 in Bangkok: midnight starting Dec 22 = Dec 21 17:00 UTC.
    expect(renewalEnd(expired, 1, now).toISOString()).toBe('2026-12-21T17:00:00.000Z');
    expect(renewalEnd(null, 1, now).toISOString()).toBe('2026-12-21T17:00:00.000Z');
  });

  it('clamps to the last day of a shorter month', () => {
    const end = new Date('2027-01-30T17:00:00Z'); // Bangkok midnight starting Jan 31
    expect(renewalEnd(end, 1, now).toISOString()).toBe('2027-02-27T17:00:00.000Z');
  });

  it('rounds the days left up', () => {
    expect(daysLeft(new Date('2026-11-21T15:00:00Z'), now)).toBe(1);
    expect(daysLeft(new Date('2026-11-24T03:00:00Z'), now)).toBe(3);
    expect(daysLeft(new Date('2026-11-20T03:00:00Z'), now)).toBe(-1);
  });
});
