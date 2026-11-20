import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { PosSession } from '../../core/pos-session';
import { localDateValue } from '../../core/format';
import { MassageApi } from '../../core/massage-api';
import { Appointment } from '../../core/models';
import { appointmentFormFrom } from '../../core/appointment-form';
import { WorkspaceStore } from '../../core/workspace.store';
import { AppointmentsPage } from './appointments.page';

const appointment: Appointment = {
  id: 'appointment-1',
  branchId: 'branch-1',
  serviceId: 'service-1',
  staffId: 'staff-1',
  customerId: 'customer-1',
  roomId: 'room-1',
  startsAt: '2026-10-20T10:15:00Z',
  endsAt: '2026-10-20T11:15:00Z',
  status: 'Scheduled',
  paidSaleId: null,
  notes: 'หมายเหตุ',
};

describe('AppointmentsPage', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<AppointmentsPage>>;
  let api: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    sessionStorage.clear();
    api = {
      appointments: vi.fn().mockResolvedValue([appointment]),
      createAppointment: vi.fn().mockResolvedValue(appointment),
      updateAppointment: vi.fn().mockResolvedValue(appointment),
      setAppointmentStatus: vi.fn().mockResolvedValue(undefined),
    };
    await TestBed.configureTestingModule({
      imports: [AppointmentsPage],
      providers: [provideRouter([]), { provide: MassageApi, useValue: api }],
    }).compileComponents();

    const store = TestBed.inject(WorkspaceStore);
    vi.spyOn(store, 'loadAppointmentsOnEnter').mockResolvedValue();
    store.activeSection = 'appointments';
    store.selectedBranchId = 'branch-1';
    store.selectedDate = localDateValue(new Date(appointment.startsAt), store.timeZone);
    store.branches = [{ id: 'branch-1', name: 'สาขาหลัก', address: null, timeZone: 'Asia/Bangkok', isActive: true }];
    store.services = [{ id: 'service-1', name: 'นวดไทย', durationMinutes: 60, price: 500, isActive: true }];
    store.staff = [{ id: 'staff-1', branchId: 'branch-1', name: 'พนักงานหนึ่ง', email: null, isActive: true }];
    store.rooms = [{ id: 'room-1', branchId: 'branch-1', name: 'ห้องหนึ่ง', isActive: true }];
    store.appointments = [appointment];
    store.customers = [{
      id: 'customer-1', name: 'ลูกค้าหนึ่ง', type: 'ทั่วไป', email: null, phone: null, notes: null,
    }];

    fixture = TestBed.createComponent(AppointmentsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('shows appointments in a table and opens the edit modal for a row', async () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.appointment-table')).not.toBeNull();
    expect(root.querySelector('.appointment-table tbody')?.textContent).toContain('ลูกค้าหนึ่ง');

    root.querySelector<HTMLButtonElement>('.appointment-edit-button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector('[role="dialog"] h2')?.textContent).toContain('แก้ไขนัดหมาย');
    expect(root.querySelector<HTMLInputElement>('input[name="appointmentDate"]')?.value)
      .toBe(appointmentFormFrom(appointment, 'Asia/Bangkok').date);
  });

  it('ignores a cleared date filter instead of breaking the shared date', async () => {
    const store = TestBed.inject(WorkspaceStore);
    const before = store.selectedDate;
    api['appointments'].mockClear();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.appointment-date-filter input')!;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    expect(store.selectedDate).toBe(before);
    expect(api['appointments']).not.toHaveBeenCalled();
    expect(store.errorMessage).toBe('');
  });

  it('sends a started appointment to POS for payment', async () => {
    const store = TestBed.inject(WorkspaceStore);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    store.appointments = [{ ...appointment, status: 'InProgress' }];
    fixture.destroy();
    fixture = TestBed.createComponent(AppointmentsPage);
    fixture.detectChanges();
    await fixture.whenStable();

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.appointment-pay-button')!.click();
    expect(TestBed.inject(PosSession).pendingAppointment?.id).toBe('appointment-1');
    expect(navigate).toHaveBeenCalledWith('/pos');
  });

  it('opens the add modal from the page action', () => {
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.appointment-toolbar .primary-button')!.click();
    fixture.detectChanges();

    expect(root.querySelector('[role="dialog"] h2')?.textContent).toContain('เพิ่มนัดหมาย');
  });
});
