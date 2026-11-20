import { TestBed } from '@angular/core/testing';
import { MassageApi } from '../../core/massage-api';
import { Appointment, Room } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { RoomsPage } from './rooms.page';

const room: Room = { id: 'room', branchId: 'branch', name: 'ห้อง 1', isActive: true };
const minutes = (offset: number) => new Date(Date.now() + offset * 60_000).toISOString();
const appointment = (status: Appointment['status'], startOffset: number, endOffset: number): Appointment => ({
  id: `appt-${status}-${startOffset}`, branchId: 'branch', serviceId: 'service', staffId: 'staff', customerId: 'customer',
  roomId: 'room', startsAt: minutes(startOffset), endsAt: minutes(endOffset), status, paidSaleId: null, notes: null,
});

describe('RoomsPage', () => {
  let page: any;

  async function render(appointments: Appointment[]): Promise<void> {
    const api = { appointments: vi.fn().mockResolvedValue(appointments) };
    TestBed.configureTestingModule({ imports: [RoomsPage], providers: [{ provide: MassageApi, useValue: api }] });
    const store = TestBed.inject(WorkspaceStore);
    store.selectedBranchId = 'branch';
    store.rooms = [room];
    const fixture = TestBed.createComponent(RoomsPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('keeps a booking whose time has come as booked until it is started', async () => {
    await render([appointment('Scheduled', -10, 50)]);
    expect(page.roomStatus(room)).toBe('booked');
  });

  it('keeps the room busy while a started session runs over its end time', async () => {
    await render([appointment('InProgress', -70, -10)]);
    expect(page.roomStatus(room)).toBe('busy');
    expect(page.roomTimeRemaining(page.roomCurrentAppointment(room))).toBe('เกินเวลา 10 นาที');
  });

  it('shows the running session ahead of a later booking in the same room', async () => {
    const running = appointment('InProgress', -30, 30);
    await render([appointment('Scheduled', 60, 120), running]);
    expect(page.roomCurrentAppointment(room).id).toBe(running.id);
  });

  it('treats a no-show booking that has ended as available', async () => {
    await render([appointment('Scheduled', -90, -30)]);
    expect(page.roomStatus(room)).toBe('available');
  });
});
