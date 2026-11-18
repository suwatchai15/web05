import { TestBed } from '@angular/core/testing';
import { MassageApi } from '../../core/massage-api';
import { Sale } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { OrdersPage } from './orders.page';

const sale = (id: string, status: Sale['status'], total: number): Sale => ({
  id, saleNumber: `S-${id}`, branchId: 'branch', customerId: null, staffId: null, roomId: null,
  paymentMethod: 'Cash', status, subtotal: total, discount: 0, taxRate: 7, taxAmount: 7,
  total, redeemedPoints: 0, earnedPoints: 0, createdAt: '2026-11-18T03:00:00Z', items: [],
});

describe('OrdersPage', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let store: WorkspaceStore;
  let page: any;

  beforeEach(async () => {
    api = {
      sales: vi.fn().mockResolvedValue([sale('1', 'Paid', 100), sale('2', 'Voided', 250)]),
      voidSale: vi.fn().mockResolvedValue({ ...sale('1', 'Voided', 100), voidReason: 'คิดเงินผิด' }),
      appointments: vi.fn().mockResolvedValue([]),
    };
    TestBed.configureTestingModule({ imports: [OrdersPage], providers: [{ provide: MassageApi, useValue: api }] });
    store = TestBed.inject(WorkspaceStore);
    store.selectedBranchId = 'branch';
    store.currentUserRole = 'Owner';
    const fixture = TestBed.createComponent(OrdersPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('keeps voided sales listed but out of the totals', () => {
    expect(page.orderSales.length).toBe(2);
    expect(page.paidSales.length).toBe(1);
    expect(page.orderSalesTotal).toBe(100);
    expect(page.orderVatTotal).toBe(7);
  });

  it('voids a sale with a reason and refreshes the bookings it freed', async () => {
    page.openVoid(page.orderSales[0]);
    page.voidReason = 'คิดเงินผิด';

    await page.confirmVoid();

    expect(api['voidSale']).toHaveBeenCalledWith('1', 'คิดเงินผิด');
    expect(api['appointments']).toHaveBeenCalled();
    expect(page.voidTarget).toBeNull();
    expect(page.orderSalesTotal).toBe(0);
  });

  it('does not void without a reason', async () => {
    page.openVoid(page.orderSales[0]);
    page.voidReason = '  ';

    await page.confirmVoid();

    expect(api['voidSale']).not.toHaveBeenCalled();
  });
});
