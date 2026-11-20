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
});
