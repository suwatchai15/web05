import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MassageApi } from '../../core/massage-api';
import { Appointment, MassageService, Sale } from '../../core/models';
import { PosSession } from '../../core/pos-session';
import { WorkspaceStore } from '../../core/workspace.store';
import { PosPage } from './pos.page';

const service: MassageService = { id: 'service', name: 'นวดไทย', durationMinutes: 60, price: 500, isActive: true };
const appointment: Appointment = {
  id: 'appt',
  branchId: 'branch-a',
  serviceId: 'service',
  staffId: 'staff',
  customerId: 'customer',
  roomId: 'room',
  startsAt: '2026-10-20T03:00:00+00:00',
  endsAt: '2026-10-20T04:00:00+00:00',
  status: 'InProgress',
  paidSaleId: null,
  notes: null,
};

/** A paid ฿500 walk-in sale, for receipt tests. */
const receiptSale = (): Sale => ({
  id: 'sale-id', saleNumber: 'S-261114-0001', branchId: 'branch-a', customerId: null, staffId: null, roomId: null,
  paymentMethod: 'Cash', status: 'Paid', subtotal: 500, discount: 0, taxRate: 0, taxAmount: 0, total: 500,
  redeemedPoints: 0, earnedPoints: 0, createdAt: '2026-11-14T04:00:00Z', items: [],
});

describe('PosPage', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let store: WorkspaceStore;
  let pos: PosSession;
  let fixture: ComponentFixture<PosPage>;
  let page: any;

  beforeEach(async () => {
    api = {
      sales: vi.fn().mockResolvedValue([]),
      createSale: vi.fn().mockResolvedValue({ id: 'sale' }),
      appointments: vi.fn().mockResolvedValue([]),
      customerMembership: vi.fn().mockResolvedValue({
        customerId: 'customer',
        customerName: 'ลูกค้า',
        tierId: 'tier',
        tierName: 'สมาชิก',
        pointsBalance: 120,
        bahtPerPoint: 0.5,
        tierIsActive: true,
      }),
      rewards: vi.fn().mockResolvedValue([]),
      services: vi.fn().mockResolvedValue([service]),
      taxSettings: vi.fn().mockResolvedValue({
        vatEnabled: false, vatRate: 7, sellerName: '', sellerTaxId: '',
        sellerAddress: '', sellerPhone: '', sellerBranchCode: '00000',
      }),
    };
    TestBed.configureTestingModule({ imports: [PosPage], providers: [{ provide: MassageApi, useValue: api }] });
    store = TestBed.inject(WorkspaceStore);
    pos = TestBed.inject(PosSession);
    pos.reset();
    store.selectedBranchId = 'branch-a';
    store.services = [service];
    fixture = TestBed.createComponent(PosPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('drops a pending appointment checkout when the branch changes, even away from POS', async () => {
    pos.startCheckout(appointment, service);
    store.branches = [
      { id: 'branch-a', isActive: true } as any,
      { id: 'branch-b', isActive: true } as any,
    ];
    store.pendingBranchId = 'branch-b';
    await store.changeBranch();
    expect(pos.pendingAppointment).toBeNull();
    expect(pos.cart).toEqual([]);
  });

  it('drops the pending appointment when the cart is emptied', () => {
    pos.startCheckout(appointment, service);
    page.removePosService('service');
    expect(pos.pendingAppointment).toBeNull();
  });

  it('drops the pending appointment when its booked service is removed from the cart', () => {
    const extra: MassageService = { ...service, id: 'extra', name: 'ประคบ' };
    pos.startCheckout(appointment, service);
    page.addPosService(extra);
    page.removePosService('service');
    expect(pos.pendingAppointment).toBeNull();
    expect(pos.cart.map((item) => item.service.id)).toEqual(['extra']);
  });

  it('keeps the appointment therapist and room at checkout even if they were deactivated', async () => {
    store.staff = [{ id: 'other-staff', branchId: 'branch-a', name: 'อื่น', email: null, isActive: true }];
    store.rooms = [{ id: 'other-room', branchId: 'branch-a', name: 'อื่น', isActive: true }];
    pos.startCheckout(appointment, service);
    // Re-entering POS (what Booking's "ชำระ" does) must not swap in the first active therapist/room.
    page.ngOnInit();
    await fixture.whenStable();

    expect(pos.staffId).toBe('staff');
    expect(pos.roomId).toBe('room');
    await page.submitPosSale();
    expect(api['createSale']).toHaveBeenCalledWith(expect.objectContaining({ staffId: 'staff', roomId: 'room', appointmentId: 'appt' }));
  });

  it('links the sale to the pending appointment of the same branch', async () => {
    pos.startCheckout(appointment, service);
    await page.submitPosSale();
    expect(api['createSale']).toHaveBeenCalledWith(expect.objectContaining({ branchId: 'branch-a', appointmentId: 'appt' }));
  });

  it('never links a sale to an appointment of another branch', async () => {
    pos.startCheckout(appointment, service);
    store.selectedBranchId = 'branch-b';
    await page.submitPosSale();
    // Paying without the link would leave the booking chargeable again, so the sale is refused.
    expect(api['createSale']).not.toHaveBeenCalled();
    expect(pos.pendingAppointment).toBeNull();
    expect(store.errorMessage).toContain('สาขาอื่น');
  });

  it('calculates membership redemption and submits the points used with the sale', async () => {
    page.addPosService(service);
    page.selectCustomer('customer');
    await vi.waitFor(() => expect(page.customerMembership?.pointsBalance).toBe(120));
    page.pointsToRedeem = 40;

    expect(page.pointsDiscount).toBe(20);
    expect(page.posTotal).toBe(480);
    expect(page.canRedeemPoints).toBe(true);

    await page.submitPosSale();
    expect(api['createSale']).toHaveBeenCalledWith(expect.objectContaining({
      customerId: 'customer',
      redeemPoints: 40,
    }));
  });

  it('blocks redeeming points when the member tier is switched off, but still lets the sale go through', async () => {
    api['customerMembership'].mockResolvedValue({
      customerId: 'customer', customerName: 'ลูกค้า', tierId: 'tier', tierName: 'สมาชิกเก่า',
      pointsBalance: 120, bahtPerPoint: 0.5, tierIsActive: false,
    });
    page.addPosService(service);
    page.selectCustomer('customer');
    await vi.waitFor(() => expect(page.customerMembership?.tierIsActive).toBe(false));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('input[name="redeemPoints"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('.pos-membership').textContent).toContain('ถูกปิดใช้งาน');
    page.pointsToRedeem = 40;
    expect(page.canRedeemPoints).toBe(false);
    page.pointsToRedeem = 0;
    expect(page.canRedeemPoints).toBe(true);
  });

  describe('rewards', () => {
    const foot: MassageService = { id: 'foot', name: 'นวดเท้า', durationMinutes: 45, price: 400, isActive: true };
    const reward = (overrides: Record<string, unknown> = {}) => ({
      id: 'free-foot', name: 'นวดเท้าฟรี', description: '', kind: 'FreeService', pointCost: 100, discountAmount: 0,
      serviceId: 'foot', serviceName: 'นวดเท้า', value: 400, maxRedemptions: 0, redeemedCount: 0, remaining: null,
      minimumTierId: null, minimumTierName: null, isActive: true, unavailableReason: null, ...overrides,
    });

    async function withRewards(rewards: unknown[]) {
      store.services = [service, foot];
      api['rewards'].mockResolvedValue(rewards);
      page.addPosService(service);
      page.selectCustomer('customer');
      await vi.waitFor(() => expect(page.customerRewards.length).toBe(rewards.length));
    }

    it('lists the member\'s rewards and puts a free service in the cart when it is chosen', async () => {
      await withRewards([reward()]);
      expect(api['rewards']).toHaveBeenCalledWith({ customerId: 'customer' });

      page.chooseReward('free-foot');

      expect(pos.cart.map((item) => item.service.id)).toEqual(['service', 'foot']);
      expect(page.rewardDiscount).toBe(400);
      expect(page.posTotal).toBe(500);
      expect(page.canPay).toBe(true);
      await page.submitPosSale();
      expect(api['createSale']).toHaveBeenCalledWith(expect.objectContaining({ rewardId: 'free-foot', redeemPoints: 0 }));
      expect(page.selectedRewardId).toBe('');
    });

    it('drops a free-service reward when its service leaves the cart', async () => {
      await withRewards([reward()]);
      page.chooseReward('free-foot');

      page.removePosService('foot');

      expect(page.selectedRewardId).toBe('');
      expect(page.rewardDiscount).toBe(0);
    });

    it('adds a discount reward on top of points, within the points balance', async () => {
      await withRewards([reward({ id: 'minus-100', kind: 'Discount', discountAmount: 100, serviceId: null, serviceName: null, value: 100 })]);
      page.chooseReward('minus-100');
      page.pointsToRedeem = 20; // worth ฿10 at 0.5 baht per point

      expect(pos.cart.map((item) => item.service.id)).toEqual(['service']);
      expect(page.pointsDiscount).toBe(10);
      expect(page.posTotal).toBe(390);
      expect(page.canPay).toBe(true);

      page.pointsToRedeem = 30; // 100 for the reward + 30 > the 120 points the member has
      expect(page.rewardProblem).toContain('แต้มไม่พอ');
      expect(page.canPay).toBe(false);
    });

    it('will not take payment for a reward the member cannot redeem', async () => {
      await withRewards([reward({ unavailableReason: 'ของรางวัลนี้สำหรับสมาชิกระดับ Gold ขึ้นไป' })]);
      page.chooseReward('free-foot');

      expect(pos.cart.map((item) => item.service.id)).toEqual(['service']);
      expect(page.rewardProblem).toContain('Gold ขึ้นไป');
      expect(page.canPay).toBe(false);
    });

    it('reloads the member\'s rewards when the sale is refused because another device took the last one', async () => {
      await withRewards([reward({ maxRedemptions: 1, remaining: 1 })]);
      page.chooseReward('free-foot');
      page.paymentDialogOpen = true;
      api['createSale'].mockRejectedValueOnce(new HttpErrorResponse({
        status: 409, error: { error: 'ของรางวัล "นวดเท้าฟรี" ถูกแลกครบจำนวนแล้ว' },
      }));
      api['rewards'].mockResolvedValue([
        reward({ maxRedemptions: 1, redeemedCount: 1, remaining: 0, unavailableReason: 'ของรางวัล "นวดเท้าฟรี" ถูกแลกครบจำนวนแล้ว' }),
      ]);

      await page.submitPosSale();

      expect(api['rewards']).toHaveBeenCalledTimes(2);
      expect(page.paymentDialogOpen).toBe(false);
      // The cart and the choice stay, but the reward now says why it can't be redeemed and payment is blocked.
      expect(pos.cart.map((item) => item.service.id)).toEqual(['service', 'foot']);
      expect(page.selectedRewardId).toBe('free-foot');
      expect(page.rewardProblem).toContain('ครบจำนวน');
      expect(page.canPay).toBe(false);
    });

    it('clears the chosen points and reward with the cart', async () => {
      await withRewards([reward()]);
      page.chooseReward('free-foot');
      page.pointsToRedeem = 20;

      page.clearPosCart();

      expect(page.selectedRewardId).toBe('');
      expect(page.pointsToRedeem).toBe(0);
      expect(page.rewardProblem).toBe('');
    });
  });

  it('charges the current price of a service that changed after it went into the cart', () => {
    page.addPosService(service); // ฿500 when added
    store.services = [{ ...service, price: 550 }];

    expect(page.posSubtotal).toBe(550);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.pos-item-price').textContent).toContain('550');
  });

  it('warns on the receipt when the recorded total differs from the one shown', async () => {
    page.addPosService(service);
    api['createSale'].mockResolvedValue({ ...receiptSale(), total: 550 });
    api['planLimits'] = vi.fn().mockResolvedValue(null);

    await page.submitPosSale();

    expect(page.saleTotalNotice).toContain('550.00');
    expect(page.saleTotalNotice).toContain('500.00');
    expect(api['services']).toHaveBeenCalledTimes(2); // on entry, and again after the mismatch
  });

  it('keeps a service at 99 per bill, the most the API accepts', () => {
    page.addPosService(service);
    pos.cart[0].quantity = 99;

    page.changePosQuantity('service', 1);

    expect(pos.cart[0].quantity).toBe(99);
  });

  it('shows the reward as part of the discount on the receipt, not as a second deduction', () => {
    pos.lastSale = {
      ...receiptSale(), subtotal: 900, discount: 450, total: 450, rewardName: 'นวดเท้าฟรี', rewardDiscount: 400,
      rewardPoints: 300, redeemedPoints: 100,
    };
    page.receiptDialogOpen = true;
    fixture.detectChanges();
    const rows = [...fixture.nativeElement.querySelectorAll('.receipt-totals > div')].map((row: Element) => row.textContent!.replace(/\s+/g, ' ').trim());

    expect(rows).toContain('ของรางวัล: นวดเท้าฟรี฿400');
    expect(rows).toContain('ส่วนลดจากคะแนน฿50');
    expect(rows.some((row) => row.includes('-฿'))).toBe(false);
    expect(rows).toContain('ใช้แต้มแลกของรางวัล300');
    // The breakdown sits right under the discount line, before VAT and the grand total.
    expect(rows.indexOf('ของรางวัล: นวดเท้าฟรี฿400')).toBe(rows.indexOf('ส่วนลด฿450') + 1);
  });

  it('adds VAT to the discounted subtotal when the shop has enabled VAT', async () => {
    page.taxSettings = {
      vatEnabled: true, vatRate: 7, sellerName: '', sellerTaxId: '',
      sellerAddress: '', sellerPhone: '', sellerBranchCode: '00000',
    };
    page.addPosService(service);
    page.selectCustomer('customer');
    await vi.waitFor(() => expect(page.customerMembership?.pointsBalance).toBe(120));
    page.pointsToRedeem = 40;

    expect(page.posTaxableAmount).toBe(480);
    expect(page.posTaxAmount).toBe(33.6);
    expect(page.posTotal).toBe(513.6);
  });

  it('prints the configured seller tax details on the POS receipt', () => {
    page.taxSettings = {
      vatEnabled: true,
      vatRate: 7,
      sellerName: 'ร้านตัวอย่าง',
      sellerTaxId: '0101234567890',
      sellerAddress: 'กรุงเทพฯ',
      sellerPhone: '02-123-4567',
      sellerBranchCode: '00001',
    };
    const sale: Sale = {
      id: 'sale-id',
      saleNumber: 'S-261114-0001',
      branchId: 'branch-a',
      customerId: null,
      staffId: null,
      roomId: null,
      paymentMethod: 'Cash',
      status: 'Paid',
      subtotal: 500,
      discount: 0,
      taxRate: 7,
      taxAmount: 35,
      total: 535,
      redeemedPoints: 0,
      earnedPoints: 0,
      createdAt: '2026-11-14T04:00:00Z',
      items: [],
    };
    pos.lastSale = sale;
    page.receiptDialogOpen = true;
    fixture.detectChanges();

    const receipt = fixture.nativeElement.querySelector('.receipt-paper') as HTMLElement;
    expect(receipt.textContent).toContain('ร้านตัวอย่าง');
    expect(receipt.textContent).toContain('เลขประจำตัวผู้เสียภาษี 0101234567890');
    expect(receipt.textContent).toContain('สาขา 00001');
    expect(receipt.textContent).toContain('กรุงเทพฯ');
    expect(receipt.textContent).toContain('โทร. 02-123-4567');
    expect(fixture.nativeElement.querySelector('.receipt-tax-button')).toBeNull();
    expect(fixture.nativeElement.querySelector('.tax-invoice-dialog')).toBeNull();
  });

  it('disables payment once the daily bills reached the plan, and re-reads the count after a sale', async () => {
    const full = { planName: 'เล็ก', maxBranches: null, maxUsers: null, maxBillsPerDay: 1, branches: 1, users: 1, billsToday: 1 };
    api['planLimits'] = vi.fn()
      .mockResolvedValueOnce({ ...full, billsToday: 0 })
      .mockResolvedValue(full);
    page.ngOnInit();
    await fixture.whenStable();
    expect(store.billLimitMessage).toBe('');
    page.addPosService(service);

    await page.submitPosSale();
    page.addPosService(service);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await fixture.whenStable();

    expect(api['planLimits']).toHaveBeenCalledTimes(2);
    const payButton = fixture.nativeElement.querySelector('.pos-pay-button') as HTMLButtonElement;
    expect(payButton.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('.plan-limit-note')?.textContent).toContain('สูงสุด 1 บิลต่อวัน');
  });

  it('starts the next bill as a walk-in after a sale, so points never go to the previous customer', async () => {
    page.addPosService(service);
    page.selectCustomer('customer');
    await vi.waitFor(() => expect(page.customerMembership?.pointsBalance).toBe(120));

    await page.submitPosSale();
    expect(pos.customerId).toBe('');
    expect(page.customerMembership).toBeNull();

    page.addPosService(service);
    await page.submitPosSale();
    expect(api['createSale']).toHaveBeenLastCalledWith(expect.objectContaining({ customerId: null }));
  });

  it('starts a walk-in bill after paying for an appointment', async () => {
    pos.startCheckout(appointment, service);
    await page.submitPosSale();
    expect(pos.customerId).toBe('');
  });

  it('goes back to a walk-in when the customer select is cleared', async () => {
    page.selectCustomer('customer');
    await vi.waitFor(() => expect(page.customerMembership).not.toBeNull());
    page.selectCustomer(null);
    expect(pos.customerId).toBe('');
    expect(page.customerMembership).toBeNull();
  });

  it('gives back the appointment customer, therapist and room when its checkout cart is cleared', () => {
    store.staff = [{ id: 'other-staff', branchId: 'branch-a', name: 'อื่น', email: null, isActive: true }];
    store.rooms = [{ id: 'other-room', branchId: 'branch-a', name: 'อื่น', isActive: true }];
    pos.startCheckout(appointment, service);

    page.clearPosCart();

    expect(pos.pendingAppointment).toBeNull();
    expect(pos.cart).toEqual([]);
    expect(pos.customerId).toBe('');
    // The appointment's therapist and room were deactivated. They are dropped, not swapped for the branch's
    // first ones: a walk-in paid without choosing would otherwise give that therapist the commission.
    expect(pos.staffId).toBe('');
    expect(pos.roomId).toBe('');
  });

  it('keeps the chosen customer when an ordinary cart is cleared', () => {
    page.addPosService(service);
    page.selectCustomer('customer');
    page.clearPosCart();
    expect(pos.cart).toEqual([]);
    expect(pos.customerId).toBe('customer');
  });

  it('re-reads the bill count when the API refuses a sale', async () => {
    api['planLimits'] = vi.fn().mockResolvedValue({ planName: 'เล็ก', maxBranches: null, maxUsers: null, maxBillsPerDay: 1, branches: 1, users: 1, billsToday: 1 });
    api['createSale'].mockRejectedValue(new Error('refused'));
    page.addPosService(service);

    await page.submitPosSale();

    expect(api['planLimits']).toHaveBeenCalled();
    expect(store.billLimitMessage).toContain('สูงสุด 1 บิลต่อวัน');
  });

  it('does not pick the branch\'s first therapist and room for a walk-in', () => {
    store.staff = [{ id: 'first-staff', branchId: 'branch-a', name: 'คนแรก', email: null, isActive: true }];
    store.rooms = [{ id: 'first-room', branchId: 'branch-a', name: 'ห้องแรก', isActive: true }];
    store.branchChanged.next('branch-a');
    // Paying without choosing used to credit the first therapist with the commission.
    expect(pos.staffId).toBe('');
    expect(pos.roomId).toBe('');
  });

  it('computes the points discount in satang like the server (no float truncation error)', async () => {
    api['customerMembership'].mockResolvedValue({
      customerId: 'customer', customerName: 'ลูกค้า', tierId: 'tier', tierName: 'สมาชิก',
      pointsBalance: 120, bahtPerPoint: 0.29, tierIsActive: true,
    });
    page.addPosService(service);
    page.selectCustomer('customer');
    await vi.waitFor(() => expect(page.customerMembership?.bahtPerPoint).toBe(0.29));
    page.pointsToRedeem = 1;
    // 1 × 0.29 × 100 is 28.999… in binary floating point; truncating that gave 0.28.
    expect(page.pointsDiscount).toBe(0.29);
  });

  it('drops a booking link that was cancelled or paid on another device', async () => {
    store.staff = [{ id: 'staff', branchId: 'branch-a', name: 'หมอนวด', email: null, isActive: true }];
    pos.startCheckout(appointment, service);
    api['createSale'].mockRejectedValue(new HttpErrorResponse({
      status: 409, error: { code: 'appointment_cancelled', error: 'คิวนัดนี้ถูกยกเลิกแล้ว' },
    }));
    api['planLimits'] = vi.fn().mockResolvedValue(null);

    await page.submitPosSale();

    expect(pos.pendingAppointment).toBeNull();
    expect(store.errorMessage).toBe('คิวนัดนี้ถูกยกเลิกแล้ว');
    // The items stay, so the cashier can still charge them as a walk-in on purpose.
    expect(pos.cart.length).toBe(1);
  });

  it('does not carry a paid booking\'s therapist and room over to the next bill', async () => {
    store.staff = [{ id: 'staff', branchId: 'branch-a', name: 'หมอนวด', email: null, isActive: true }];
    store.rooms = [{ id: 'room', branchId: 'branch-a', name: 'ห้อง', isActive: true }];
    api['planLimits'] = vi.fn().mockResolvedValue(null);
    api['createSale'].mockResolvedValue({ id: 'sale', total: 500 });
    pos.startCheckout(appointment, service);
    await page.submitPosSale();
    // The next walk-in would otherwise credit the booking's therapist with its commission.
    expect(pos.staffId).toBe('');
    expect(pos.roomId).toBe('');
  });

  it('keeps the chosen points and reward when leaving POS and coming back', async () => {
    page.addPosService(service);
    page.selectCustomer('customer');
    await vi.waitFor(() => expect(page.customerMembership?.pointsBalance).toBe(120));
    page.pointsToRedeem = 10;
    fixture.destroy();

    const again: any = TestBed.createComponent(PosPage).componentInstance;
    again.ngOnInit();
    await vi.waitFor(() => expect(again.customerMembership?.pointsBalance).toBe(120));
    expect(again.pointsToRedeem).toBe(10);
  });
});
