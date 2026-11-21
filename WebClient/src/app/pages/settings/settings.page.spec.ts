import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { MassageApi } from '../../core/massage-api';
import { WorkspaceStore } from '../../core/workspace.store';
import { SettingsPage } from './settings.page';

describe('SettingsPage', () => {
  const taxSettings = {
    vatEnabled: false, vatRate: 7, sellerName: '', sellerTaxId: '',
    sellerAddress: '', sellerPhone: '', sellerBranchCode: '00000',
  };
  const gold = { id: 'gold', name: 'Gold', pointsPer100Baht: 2, bahtPerPoint: 1, isActive: true };
  const footReward = {
    id: 'foot', name: 'นวดเท้าฟรี', description: '', kind: 'FreeService' as const, pointCost: 300, discountAmount: 0,
    serviceId: 'thai', serviceName: 'นวดไทย', value: 500, maxRedemptions: 10, redeemedCount: 3, remaining: 7,
    minimumTierId: 'gold', minimumTierName: 'Gold', isActive: true, unavailableReason: null,
  };
  const rule = {
    id: 'rule', name: 'นวดไทย 10%', branchId: null, serviceId: 'thai', staffId: null,
    calculationType: 'Percent' as const, value: 10, priority: 0, isActive: true,
  };

  const standard = {
    id: 'standard', code: 'STANDARD', name: 'มาตรฐาน', description: null, price: 990, billingCycleMonths: 1,
    maxBranches: 3, maxUsers: 15, maxBillsPerDay: 500, isCurrent: true,
  };
  const pro = { ...standard, id: 'pro', code: 'PRO', name: 'โปร', price: 9900, billingCycleMonths: 12, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isCurrent: false };
  const subscription = {
    plan: standard, isTrial: false, startsAt: '2026-01-01T00:00:00Z', endsAt: '2026-12-14T17:00:00Z', status: 'Active',
    usage: { branches: 1, users: 2, billsToday: 4 }, plans: [standard, pro], renewals: [] as unknown[],
  };

  let api: Record<string, ReturnType<typeof vi.fn>>;
  let navigate: ReturnType<typeof vi.fn>;
  let run: ReturnType<typeof vi.fn>;

  /** Waits for the page's initial load (the first store.run). */
  const loaded = () => run.mock.results[0].value;

  function create(tab: string | null = null) {
    api = {
      taxSettings: vi.fn().mockResolvedValue(taxSettings),
      updateTaxSettings: vi.fn().mockResolvedValue({ ...taxSettings, vatEnabled: true }),
      membershipTiers: vi.fn().mockResolvedValue([gold]),
      createMembershipTier: vi.fn(async (value) => ({ id: 'silver', ...value })),
      updateMembershipTier: vi.fn(async (id, value) => ({ id, ...value })),
      rewards: vi.fn().mockResolvedValue([footReward]),
      createReward: vi.fn(async (value) => ({ id: 'new', ...value })),
      updateReward: vi.fn(async (id, value) => ({ id, ...value })),
      deleteReward: vi.fn().mockResolvedValue(undefined),
      commissionRules: vi.fn().mockResolvedValue([rule]),
      createCommissionRule: vi.fn(),
      updateCommissionRule: vi.fn(),
      deleteCommissionRule: vi.fn().mockResolvedValue(undefined),
      subscription: vi.fn().mockResolvedValue(subscription),
      requestRenewal: vi.fn().mockResolvedValue({ id: 'renewal' }),
      cancelRenewal: vi.fn().mockResolvedValue(undefined),
      uploadRenewalSlip: vi.fn().mockResolvedValue({ id: 'renewal', hasSlip: true }),
    };
    navigate = vi.fn().mockResolvedValue(true);
    const store = {
      busy: false,
      errorMessage: '',
      isTrial: true,
      subscriptionEndsAt: null,
      site: null,
      branches: [],
      services: [{ id: 'thai', name: 'นวดไทย', price: 500, isActive: true }],
      staff: [],
      subscriptionWarning: () => '',
      locked: new Subject<void>(),
      syncSubscription: vi.fn(),
      branchName: () => '',
      serviceName: (id: string) => id === 'thai' ? 'นวดไทย' : '',
      staffName: () => '',
      run: vi.fn(async (action: () => Promise<void>) => {
        await action();
        return null;
      }),
    };
    run = store.run;
    TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [
        { provide: MassageApi, useValue: api },
        { provide: WorkspaceStore, useValue: store },
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(tab ? { tab } : {}) } } },
      ],
    });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    return fixture;
  }

  it('loads every settings tab and saves VAT changes', async () => {
    const fixture = create();
    await loaded();
    const page = fixture.componentInstance as any;
    expect(page.settings).toEqual(taxSettings);
    expect(page.tiers).toEqual([gold]);
    expect(page.rules).toEqual([rule]);

    page.settings.vatEnabled = true;
    await page.saveTaxSettings();
    expect(api['updateTaxSettings']).toHaveBeenCalledWith({ ...taxSettings, vatEnabled: true });
    expect(page.settings.vatEnabled).toBe(true);
  });

  it('opens the tab named in the URL and keeps the URL in step with the menu', async () => {
    const fixture = create('commission');
    await loaded();
    fixture.detectChanges();
    const page = fixture.componentInstance as any;
    const element = fixture.nativeElement as HTMLElement;
    expect(page.active).toBe('commission');
    expect(element.textContent).toContain('ทุกสาขา · นวดไทย · หมอนวดทุกคน');
    expect(element.textContent).toContain('10% ของยอดรายการ');

    page.select('membership');
    expect(navigate).toHaveBeenCalledWith([], { queryParams: { tab: 'membership' }, replaceUrl: true });
  });

  it('ignores an unknown tab in the URL', () => {
    expect((create('printers').componentInstance as any).active).toBe('vat');
  });

  it('adds a membership tier and closes the form', async () => {
    const fixture = create('membership');
    await loaded();
    const page = fixture.componentInstance as any;

    page.openTierCreate();
    Object.assign(page.tierForm, { name: '  Silver ', pointsPer100Baht: 1, bahtPerPoint: 0.5 });
    await page.saveTier();

    expect(api['createMembershipTier']).toHaveBeenCalledWith({ name: 'Silver', pointsPer100Baht: 1, bahtPerPoint: 0.5, isActive: true });
    expect(page.tiers.map((tier: { id: string }) => tier.id)).toEqual(['gold', 'silver']);
    expect(page.tierForm).toBeNull();
  });

  it('lists rewards with their value, quota and minimum tier', async () => {
    const fixture = create('rewards');
    await loaded();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';

    expect(api['rewards']).toHaveBeenCalledWith({ includeInactive: true });
    expect(text).toContain('นวดเท้าฟรี');
    expect(text).toContain('นวดไทย ฟรี (มูลค่า ฿500)');
    expect(text).toContain('ระดับ Gold ขึ้นไป');
    expect(text).toContain('เหลือ 7/10');
  });

  it('saves a discount reward without a service, and a free-service reward without an amount', async () => {
    const fixture = create('rewards');
    await loaded();
    const page = fixture.componentInstance as any;

    page.openRewardCreate();
    Object.assign(page.rewardForm, { name: ' ลด 100 ', kind: 'Discount', discountAmount: 100, serviceId: 'thai' });
    await page.saveReward();
    expect(api['createReward']).toHaveBeenCalledWith(expect.objectContaining({
      name: 'ลด 100', kind: 'Discount', discountAmount: 100, serviceId: null,
    }));
    expect(page.rewardForm).toBeNull();

    page.editReward(footReward);
    await page.saveReward();
    expect(api['updateReward']).toHaveBeenCalledWith('foot', expect.objectContaining({
      kind: 'FreeService', serviceId: 'thai', discountAmount: null, minimumTierId: 'gold', maxRedemptions: 10,
    }));
  });

  it('keeps the reward form open while it is incomplete', async () => {
    const fixture = create('rewards');
    await loaded();
    const page = fixture.componentInstance as any;

    page.openRewardCreate();
    Object.assign(page.rewardForm, { name: 'บริการฟรี', kind: 'FreeService', serviceId: null });
    expect(page.rewardFormInvalid).toBe(true);
    await page.saveReward();
    expect(api['createReward']).not.toHaveBeenCalled();
  });

  it('deletes a reward after confirmation', async () => {
    const fixture = create('rewards');
    await loaded();
    const page = fixture.componentInstance as any;

    page.openRewardDelete(footReward);
    await page.confirmRewardDelete();
    expect(api['deleteReward']).toHaveBeenCalledWith('foot');
    expect(page.rewards).toEqual([]);
    expect(page.rewardDeleteTarget).toBeNull();
  });

  it('deletes a commission rule after confirmation', async () => {
    const fixture = create('commission');
    await loaded();
    const page = fixture.componentInstance as any;

    page.ruleDeleteTarget = rule;
    await page.confirmDeleteRule();

    expect(api['deleteCommissionRule']).toHaveBeenCalledWith('rule');
    expect(page.rules).toEqual([]);
    expect(page.ruleDeleteTarget).toBeNull();
  });

  it('rejects a percentage above 100 before saving a rule', async () => {
    const fixture = create('commission');
    await loaded();
    const page = fixture.componentInstance as any;

    page.openRuleCreate();
    page.ruleForm.value = 150;
    expect(page.ruleValueInvalid).toBe(true);
    page.ruleForm.calculationType = 'Fixed';
    expect(page.ruleValueInvalid).toBe(false);
  });

  it('opens the current plan for links to the old plan tab', () => {
    expect((create('subscription').componentInstance as any).active).toBe('plan');
  });

  it('shows the current plan with its limits and usage', async () => {
    const fixture = create('plan');
    await loaded();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('มาตรฐาน');
    expect(text).toContain('ใช้อยู่ 1');
    expect(text).toContain('บิล/วัน ไม่จำกัด');
  });

  it('sends a renewal for the chosen plan and cycles, then reloads the plan', async () => {
    const fixture = create('renew');
    await loaded();
    const page = fixture.componentInstance as any;
    expect(page.renewPlanId).toBe('standard');

    page.renewPlanId = 'pro';
    page.setCycles(2);
    page.renewMethod = 'BankTransfer';
    page.renewReference = '  TX-1 ';
    expect(page.renewChangesPlan).toBe(true);
    expect(page.renewTotal).toBe(19800);
    expect(page.renewMonths).toBe(24);

    await page.requestRenewal();
    expect(api['requestRenewal']).toHaveBeenCalledWith({ planId: 'pro', cycles: 2, paymentMethod: 'BankTransfer', paymentReference: 'TX-1' });
    expect(api['subscription']).toHaveBeenCalledTimes(2);
    expect(page.renewPlanId).toBe('standard');
  });

  it('keeps the number of cycles between 1 and 24', () => {
    const page = create('renew').componentInstance as any;
    page.setCycles(0);
    expect(page.renewCycles).toBe(1);
    page.setCycles(99);
    expect(page.renewCycles).toBe(24);
  });

  it('uploads the chosen slip right after creating the request', async () => {
    const fixture = create('renew');
    await loaded();
    const page = fixture.componentInstance as any;
    const slip = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'slip.jpg', { type: 'image/jpeg' });
    page.chooseSlip({ target: { files: [slip], value: 'slip.jpg' } });
    expect(page.slipFile).toBe(slip);

    await page.requestRenewal();
    expect(api['uploadRenewalSlip']).toHaveBeenCalledWith('renewal', slip);
    expect(page.slipFile).toBeNull();
  });

  it('refuses slips that are not an image or PDF', async () => {
    const page = create('renew').componentInstance as any;
    page.chooseSlip({ target: { files: [new File(['x'], 'slip.exe', { type: 'application/x-msdownload' })], value: '' } });
    expect(page.slipFile).toBeNull();
    expect(page.slipError).toContain('JPG');
  });
});
