import { TestBed } from '@angular/core/testing';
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
  const rule = {
    id: 'rule', name: 'นวดไทย 10%', branchId: null, serviceId: 'thai', staffId: null,
    calculationType: 'Percent' as const, value: 10, priority: 0, isActive: true,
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
      commissionRules: vi.fn().mockResolvedValue([rule]),
      createCommissionRule: vi.fn(),
      updateCommissionRule: vi.fn(),
      deleteCommissionRule: vi.fn().mockResolvedValue(undefined),
    };
    navigate = vi.fn().mockResolvedValue(true);
    const store = {
      busy: false,
      errorMessage: '',
      isTrial: true,
      subscriptionEndsAt: null,
      site: null,
      branches: [],
      services: [{ id: 'thai', name: 'นวดไทย' }],
      staff: [],
      subscriptionWarning: () => '',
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
});
