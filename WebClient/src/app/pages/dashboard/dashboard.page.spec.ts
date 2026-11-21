import { TestBed } from '@angular/core/testing';
import { todayValue } from '../../core/format';
import { MassageApi } from '../../core/massage-api';
import { WorkspaceStore } from '../../core/workspace.store';
import { DashboardPage } from './dashboard.page';

describe('DashboardPage', () => {
  it('reloads the sales after seeding demo data, so revenue includes the seeded bills', async () => {
    const api: Record<string, ReturnType<typeof vi.fn>> = {
      sales: vi.fn().mockResolvedValue([]),
      appointments: vi.fn().mockResolvedValue([]),
      seedDemoData: vi.fn().mockResolvedValue({
        created: true, message: 'สร้างข้อมูลตัวอย่างแล้ว', branches: 0, services: 0, staff: 0, rooms: 0,
        customers: 0, appointments: 0, sales: 1, membershipTiers: 0, memberships: 0,
      }),
    };
    TestBed.configureTestingModule({ imports: [DashboardPage], providers: [{ provide: MassageApi, useValue: api }] });
    const store = TestBed.inject(WorkspaceStore);
    store.selectedDate = todayValue(store.timeZone);
    store.loadWorkspace = vi.fn().mockResolvedValue(undefined);
    const fixture = TestBed.createComponent(DashboardPage);
    const page: any = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    expect(page.completedRevenue).toBe(0);

    api['sales'].mockResolvedValue([{ id: 'sale', branchId: '', status: 'Paid', total: 500, createdAt: new Date().toISOString() }]);
    await page.seedDemoData();

    expect(page.completedRevenue).toBe(500);
  });

  it('keeps the last date when the date input is cleared', async () => {
    const api: Record<string, ReturnType<typeof vi.fn>> = {
      sales: vi.fn().mockResolvedValue([]),
      appointments: vi.fn().mockResolvedValue([]),
    };
    TestBed.configureTestingModule({ imports: [DashboardPage], providers: [{ provide: MassageApi, useValue: api }] });
    const store = TestBed.inject(WorkspaceStore);
    store.selectedDate = '2026-11-21';
    const fixture = TestBed.createComponent(DashboardPage);
    const page: any = fixture.componentInstance;
    api['sales'].mockClear();
    await page.setDate('');
    // An empty date made the labels throw and broke Dashboard and Booking.
    expect(store.selectedDate).toBe('2026-11-21');
    expect(page.selectedDateLabel).toContain('2569');
    expect(api['sales']).not.toHaveBeenCalled();
  });

  it('counts customers only for bookings that still stand', () => {
    TestBed.configureTestingModule({ imports: [DashboardPage], providers: [{ provide: MassageApi, useValue: {} }] });
    const store = TestBed.inject(WorkspaceStore);
    Object.defineProperty(store, 'selectedAppointments', {
      get: () => [
        { customerId: 'a', status: 'Scheduled' },
        { customerId: 'b', status: 'Cancelled' },
        { customerId: 'a', status: 'Completed' },
      ],
    });
    const page: any = TestBed.createComponent(DashboardPage).componentInstance;
    expect(page.customerCountToday).toBe(1);
  });
});
