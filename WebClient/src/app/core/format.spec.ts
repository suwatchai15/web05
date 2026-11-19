import { appointmentFormFrom, appointmentRequest } from './appointment-form';
import { addDays, dayRange, localDateValue, minutesOfDay, timeValue, todayValue, zonedDateTime } from './format';
import { Appointment } from './models';

// Zones far from each other (and from whatever the test machine uses) so the browser's zone can't leak in.
const bangkok = 'Asia/Bangkok';      // UTC+7, no DST
const losAngeles = 'America/Los_Angeles'; // UTC-8 / UTC-7 with DST

describe('branch time zone helpers', () => {
  it('reads the calendar date and clock time in the branch zone', () => {
    const instant = new Date('2026-11-18T20:30:00Z');

    expect(localDateValue(instant, bangkok)).toBe('2026-11-19');
    expect(timeValue(instant, bangkok)).toBe('03:30');
    expect(minutesOfDay(instant, bangkok)).toBe(3 * 60 + 30);
    expect(localDateValue(instant, losAngeles)).toBe('2026-11-18');
    expect(timeValue(instant, losAngeles)).toBe('12:30');
  });

  it('turns a branch wall-clock time into the right instant', () => {
    expect(zonedDateTime('2026-11-19', '10:00', bangkok).toISOString()).toBe('2026-11-19T03:00:00.000Z');
    expect(zonedDateTime('2026-11-19', '00:00', bangkok).toISOString()).toBe('2026-11-18T17:00:00.000Z');
    // Los Angeles is on PST (UTC-8) in November and PDT (UTC-7) in July.
    expect(zonedDateTime('2026-11-19', '10:00', losAngeles).toISOString()).toBe('2026-11-19T18:00:00.000Z');
    expect(zonedDateTime('2026-07-01', '10:00', losAngeles).toISOString()).toBe('2026-07-01T17:00:00.000Z');
  });

  it('bounds a day at branch midnight, including across a DST change', () => {
    expect(dayRange('2026-11-19', bangkok)).toEqual({
      from: '2026-11-18T17:00:00.000Z',
      to: '2026-11-19T17:00:00.000Z',
    });
    // 2026-11-01 is the day Los Angeles falls back, so it lasts 25 hours.
    expect(dayRange('2026-11-01', losAngeles)).toEqual({
      from: '2026-11-01T07:00:00.000Z',
      to: '2026-11-02T08:00:00.000Z',
    });
  });

  it('shifts calendar days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('gives today in the branch zone', () => {
    const now = new Date('2026-11-18T18:00:00Z');
    expect(todayValue(bangkok, now)).toBe('2026-11-19');
    expect(todayValue(losAngeles, now)).toBe('2026-11-18');
  });

  it('round-trips an appointment through the form in the branch zone', () => {
    const appointment = { startsAt: '2026-11-19T03:00:00Z', branchId: 'b', serviceId: 's', staffId: 'st',
      customerId: 'c', roomId: 'r', notes: null } as unknown as Appointment;

    const form = appointmentFormFrom(appointment, bangkok);

    expect(form.date).toBe('2026-11-19');
    expect(form.time).toBe('10:00');
    expect(appointmentRequest(form, bangkok).startsAt).toBe('2026-11-19T03:00:00.000Z');
  });
});
