import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MassageApi } from '../../core/massage-api';
import { Appointment } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { BookingPage } from './booking.page';

const date = '2026-10-20';
/** The API returns DateTimeOffset strings, not toISOString()'s `...000Z` form. */
const apiTime = (time: string) => new Date(`${date}T${time}:00`).toISOString().replace('.000Z', '+00:00');

const appointment: Appointment = {
  id: 'appt',
  branchId: 'branch',
  serviceId: 'service',
  staffId: 'staff-a',
  customerId: 'customer',
  roomId: 'room',
  startsAt: apiTime('10:15'),
  endsAt: apiTime('11:15'),
  status: 'Scheduled',
  paidSaleId: null,
  notes: null,
};

describe('BookingPage', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let page: any;
  let destroy: () => void;

  beforeEach(async () => {
    api = {
      appointments: vi.fn().mockResolvedValue([appointment]),
      updateAppointment: vi.fn().mockResolvedValue(appointment),
      setAppointmentStatus: vi.fn().mockImplementation((id: string, status: Appointment['status']) =>
        Promise.resolve({ ...appointment, id, status })),
    };
    TestBed.configureTestingModule({
      imports: [BookingPage],
      providers: [provideRouter([]), { provide: MassageApi, useValue: api }],
    });
    const store = TestBed.inject(WorkspaceStore);
    store.activeSection = 'booking';
    store.selectedDate = date;
    store.selectedBranchId = 'branch';
    store.staff = ['staff-a', 'staff-b'].map((id) => ({ id, branchId: 'branch', name: id, email: null, isActive: true }));
    store.services = [{ id: 'service', name: 'นวดไทย', durationMinutes: 60, price: 500, isActive: true }];
    const fixture = TestBed.createComponent(BookingPage);
    page = fixture.componentInstance;
    destroy = () => fixture.destroy();
    page.ngOnInit();
    await fixture.whenStable();
    api['appointments'].mockClear();
  });

  afterEach(() => destroy());

  /** A 26-slot row 260px wide, so one slot is 10px. */
  function row(): HTMLElement {
    const element = document.createElement('div');
    element.getBoundingClientRect = () => ({ left: 0, width: 260 }) as DOMRect;
    let captured = false;
    element.setPointerCapture = () => { captured = true; };
    element.hasPointerCapture = () => captured;
    element.releasePointerCapture = () => { captured = false; };
    return element;
  }

  function drag(startX: number, dropX: number, resourceId: string): Promise<void> {
    page.startBookingDrag({ clientX: startX, dataTransfer: { setData: () => {} }, preventDefault: () => {} }, appointment);
    return page.dropBooking({ clientX: dropX, currentTarget: row(), dataTransfer: null, preventDefault: () => {} }, resourceId);
  }

  it('does not update an appointment dropped back where it was', async () => {
    await drag(70, 72, 'staff-a');
    expect(api['updateAppointment']).not.toHaveBeenCalled();
  });

  it('moves a dropped appointment by the distance dragged, keeping its minutes', async () => {
    await drag(70, 90, 'staff-a');
    expect(api['updateAppointment']).toHaveBeenCalledWith('appt', expect.objectContaining({
      staffId: 'staff-a',
      startsAt: new Date(`${date}T11:15:00`).toISOString(),
    }));
  });

  it('moves an appointment to another therapist at the same time', async () => {
    await drag(70, 70, 'staff-b');
    expect(api['updateAppointment']).toHaveBeenCalledWith('appt', expect.objectContaining({
      staffId: 'staff-b',
      startsAt: new Date(`${date}T10:15:00`).toISOString(),
    }));
  });

  it('ignores a drop while another save is still running', async () => {
    const store = TestBed.inject(WorkspaceStore);
    store.busy = true;
    await drag(70, 90, 'staff-a');
    expect(api['updateAppointment']).not.toHaveBeenCalled();
  });

  it('opens the booking dialog without the previous error', () => {
    const store = TestBed.inject(WorkspaceStore);
    store.errorMessage = 'ห้องหรือหมอนวดมีคิวนัดอื่นในช่วงเวลานี้แล้ว';
    page.newBooking();
    expect(store.errorMessage).toBe('');
    store.errorMessage = 'ห้องหรือหมอนวดมีคิวนัดอื่นในช่วงเวลานี้แล้ว';
    page.closeBookingDialog();
    expect(store.errorMessage).toBe('');
  });

  it('cancels the appointment from the edit dialog', async () => {
    const store = TestBed.inject(WorkspaceStore);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    page.editBooking(appointment);
    await page.setBookingStatus('Cancelled');
    // Cancelling can't be undone, so it asks first.
    expect(confirmSpy).toHaveBeenCalled();
    expect(api['setAppointmentStatus']).toHaveBeenCalledWith('appt', 'Cancelled');
    expect(store.appointments.find((item) => item.id === 'appt')?.status).toBe('Cancelled');
    expect(page.bookingDialogOpen).toBe(false);
  });

  it('ends a leftward range selection at the slot where the drag began', () => {
    const element = row();
    const event = (clientX: number) => ({ button: 0, pointerId: 1, clientX, currentTarget: element });
    page.startRangeSelection(event(105), 'staff-a'); // 14:00
    page.updateRangeSelection(event(45), 'staff-a'); // 11:00
    expect(page.selectionLabel).toBe('12:30–14:30');
  });

  it('keeps an off-slot start time selectable when editing', () => {
    page.editBooking(appointment);
    expect(page.bookingTimeOptions).toContain('10:15');
    expect(page.bookingTimeOptions).not.toContain('22:00');
  });

  it('reloads the shared appointments once when the date changes', async () => {
    await page.setBookingDate('2026-10-21');
    expect(api['appointments']).toHaveBeenCalledTimes(1);
  });

  it('keeps the latest day when an earlier day responds last', async () => {
    const store = TestBed.inject(WorkspaceStore);
    const nextDay = { ...appointment, id: 'next-day', startsAt: '2026-10-22T03:00:00+00:00', endsAt: '2026-10-22T04:00:00+00:00' };
    let answerFirst!: (value: Appointment[]) => void;
    api['appointments']
      .mockReturnValueOnce(new Promise<Appointment[]>((resolve) => { answerFirst = resolve; }))
      .mockResolvedValueOnce([nextDay]);

    const first = page.setBookingDate('2026-10-21');
    const second = page.setBookingDate('2026-10-22');
    await second;
    expect(store.busy).toBe(true);
    expect(page.bookingLoading).toBe(true);

    answerFirst([]);
    await first;
    expect(store.appointments).toEqual([nextDay]);
    expect(page.selectedBookingAppointments.map((item: Appointment) => item.id)).toEqual(['next-day']);
    expect(store.busy).toBe(false);
    expect(page.bookingLoading).toBe(false);
  });

  it('groups the selected date by therapist, earliest first', () => {
    const later = { ...appointment, id: 'later', startsAt: apiTime('15:00'), endsAt: apiTime('16:00') };
    TestBed.inject(WorkspaceStore).appointments = [later, appointment];
    expect(page.bookingAppointmentsForResource('staff-a').map((item: Appointment) => item.id)).toEqual(['appt', 'later']);
    expect(page.bookingAppointmentsForResource('staff-b')).toEqual([]);
  });

  describe('a therapist who still has bookings but is no longer active here', () => {
    beforeEach(() => {
      const store = TestBed.inject(WorkspaceStore);
      store.staff = [
        ...store.staff,
        { id: 'retired', branchId: 'branch', name: 'ลาออก', email: null, isActive: false },
        { id: 'moved', branchId: 'other', name: 'ย้ายสาขา', email: null, isActive: true },
      ];
      store.branches = [{ id: 'branch', name: 'สาขาหลัก' } as any, { id: 'other', name: 'สาขาสอง' } as any];
      store.appointments = [
        { ...appointment, id: 'r', staffId: 'retired' },
        { ...appointment, id: 'm', staffId: 'moved', startsAt: apiTime('13:00'), endsAt: apiTime('14:00') },
        { ...appointment, id: 'g', staffId: 'gone', startsAt: apiTime('15:00'), endsAt: apiTime('16:00') },
      ];
    });

    it('gets a row so its appointments can still be managed', () => {
      const rows = page.bookingResourceRows;
      expect(rows.map((row: { id: string }) => row.id)).toEqual(['staff-a', 'staff-b', 'retired', 'moved', 'gone']);
      expect(rows.slice(2).map((row: { detail: string; bookable: boolean }) => [row.detail, row.bookable])).toEqual([
        ['ปิดใช้งานแล้ว', false], ['ย้ายไป สาขาสอง', false], ['ไม่มีในระบบแล้ว', false],
      ]);
      expect(page.bookingAppointmentsForResource('retired').map((item: Appointment) => item.id)).toEqual(['r']);
    });

    it('cannot be booked on or dropped onto', () => {
      page.startRangeSelection({ button: 0, currentTarget: row(), clientX: 50, pointerId: 1 }, 'retired');
      expect(page.dragSelection).toBeNull();

      const over = { preventDefault: vi.fn(), dataTransfer: null };
      page.bookingDraggedAppointmentId = 'appt';
      page.allowBookingDrop(over, 'retired');
      expect(over.preventDefault).not.toHaveBeenCalled();
    });

    it('lets its appointment be dragged to an active therapist', async () => {
      const retiredAppointment = { ...appointment, id: 'r', staffId: 'retired' };
      page.startBookingDrag({ clientX: 70, dataTransfer: { setData: () => {} }, preventDefault: () => {} }, retiredAppointment);
      await page.dropBooking({ clientX: 70, currentTarget: row(), dataTransfer: null, preventDefault: () => {} }, 'staff-b');

      expect(api['updateAppointment']).toHaveBeenCalledWith('r', expect.objectContaining({ staffId: 'staff-b' }));
    });
  });
});
