import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { App } from './app';
import { provideAdminRouter } from './route-reuse';
import { SubscriptionPage } from './page/subscription/subscription.page';
import { PlatformApi } from './services/platform-api';

/** Nav clicks navigate to lazily loaded pages, so let routing finish before asserting. */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
}

/** Opens the app at `url`; a signed-out admin is redirected to the login layout. */
async function open(url = '/'): Promise<ComponentFixture<App>> {
  const fixture = TestBed.createComponent(App);
  await TestBed.inject(Router).navigateByUrl(url);
  await settle(fixture);
  return fixture;
}

describe('App', () => {
  let tenantRecords: { id: string; name: string; slug: string; isActive: boolean }[];

  beforeEach(async () => {
    tenantRecords = [];
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        ...provideAdminRouter(),
        {
          provide: PlatformApi,
          useValue: {
            hasSession: false,
            login: async () => undefined,
            tenants: async () => tenantRecords,
            plans: async () => [],
          },
        },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should require platform admin credentials before showing tenant controls', async () => {
    const fixture = await open('/organizations');
    expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2Forganizations');
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('เข้าสู่ระบบผู้ดูแล');
    expect(compiled.textContent).toContain('ชื่อผู้ใช้');
  });

  it('shows a message when the platform admin login is rejected', async () => {
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: false,
        login: async () => { throw new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }); },
        tenants: async () => [],
        plans: async () => [],
      },
    });
    const fixture = await open('/login');
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLFormElement>('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    // No manual detectChanges: the app must re-render by itself once the request settles.
    expect(root.querySelector('.error-banner')?.textContent).toContain('เข้าสู่ระบบไม่สำเร็จ');
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  it('should search tenants by name and filter them by active status', async () => {
    tenantRecords = [
      { id: '1', name: 'บ้านสบาย', slug: 'baan-sabai', isActive: true },
      { id: '2', name: 'สปาร่มเย็น', slug: 'spa-romyen', isActive: false },
      { id: '3', name: 'สบายดี', slug: 'sabai-dee', isActive: true },
    ];

    const fixture = await open();
    const root = fixture.nativeElement as HTMLElement;
    const username = root.querySelector<HTMLInputElement>('input[name="username"]')!;
    const password = root.querySelector<HTMLInputElement>('input[name="password"]')!;
    username.value = 'admin';
    username.dispatchEvent(new Event('input'));
    password.value = 'password';
    password.dispatchEvent(new Event('input'));
    root
      .querySelector<HTMLFormElement>('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(fixture);
    expect(TestBed.inject(Router).url).toBe('/dashboard');

    root.querySelectorAll<HTMLButtonElement>('.nav-item')[1].click();
    await settle(fixture);
    const search = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'spa';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(root.querySelector('tbody tr')?.textContent).toContain('สปาร่มเย็น');

    search.value = '';
    search.dispatchEvent(new Event('input'));
    root.querySelectorAll<HTMLButtonElement>('.tenant-filters button')[2].click();
    fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(root.querySelector('tbody tr')?.textContent).toContain('สปาร่มเย็น');
  });

  it('manages users, subscription, memberships and commission inside each organization', async () => {
    const tenantUsers = vi.fn().mockResolvedValue([
      { id: 'u1', email: 'owner@baan.test', role: 'Owner', isActive: true, fullName: 'คุณสมชาย', phoneNumber: null },
    ]);
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: true,
        tenants: async () => [
          { id: 't1', name: 'บ้านสบาย', slug: 'baan-sabai', isActive: true, planName: 'Starter' },
          { id: 't2', name: 'สปาร่มเย็น', slug: 'spa-romyen', isActive: false },
        ],
        plans: async () => [{ id: 'p1', code: 'STARTER', name: 'Starter', price: 990, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true }],
        tenantUsers,
        subscription: async () => ({ planId: 'p1', planCode: 'STARTER', planName: 'Starter', price: 990, startsAt: '2026-11-19T17:00:00Z', endsAt: null, status: 'Active' }),
        membershipTiers: async () => [{ id: 'm1', name: 'Gold', pointsPer100Baht: 2, bahtPerPoint: 1, isActive: true }],
        commissionOptions: async () => ({ branches: [], services: [], staff: [] }),
        commissionRules: async () => [],
      },
    });
    const fixture = await open('/dashboard');
    const root = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    const go = async (url: string) => { await router.navigateByUrl(url); await settle(fixture); await settle(fixture); };

    // Platform-wide menus only; shop-level work moved into Organizations.
    expect(Array.from(root.querySelectorAll('.nav-item')).map((item) => item.querySelectorAll('span')[1]?.textContent?.trim()))
      .toEqual(['Dashboard', 'Organizations', 'Packages', 'Renewals']);

    await go('/organizations');
    root.querySelector<HTMLAnchorElement>('tbody a.table-button')!.click();
    await settle(fixture);
    await settle(fixture);
    expect(router.url).toBe('/organizations/t1/users');
    expect(root.querySelector('.welcome h1')?.textContent).toContain('บ้านสบาย');
    expect(Array.from(root.querySelectorAll('.tabs a')).map((tab) => tab.textContent?.trim()))
      .toEqual(['ผู้ใช้', 'แพ็กเกจ', 'ระดับสมาชิก', 'คอมมิชชัน']);
    expect(tenantUsers).toHaveBeenCalledWith('t1');
    expect(root.querySelector('tbody')?.textContent).toContain('owner@baan.test');
    expect(root.textContent).toContain('สิทธิ์ตามบทบาท');

    await go('/organizations/t1/subscription');
    expect(root.querySelector('.tabs a.active')?.textContent).toContain('แพ็กเกจ');
    expect(root.querySelector('tbody')?.textContent).toContain('Starter');

    await go('/organizations/t1/memberships');
    expect(root.querySelector('tbody')?.textContent).toContain('Gold');

    await go('/organizations/t1/commission-rules');
    expect(root.textContent).toContain('ยังไม่มีกฎคอมมิชชัน');

    // A suspended shop's database can't be opened, so its database tabs show a notice instead.
    tenantUsers.mockClear();
    await go('/organizations/t2/users');
    expect(root.textContent).toContain('ร้านนี้ถูกระงับ');
    expect(tenantUsers).not.toHaveBeenCalled();
    await go('/organizations/t2/subscription');
    expect(root.textContent).not.toContain('ร้านนี้ถูกระงับ');

    // Old menu URLs land on the new home of their content.
    await go('/users');
    expect(router.url).toBe('/organizations');
    await go('/service-pricing');
    expect(router.url).toBe('/packages');
  });

  it('creates, edits and deletes plans on the Packages page', async () => {
    let plans = [
      { id: 'p0', code: 'TRIAL', name: 'Trial', price: 0, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true },
      { id: 'p1', code: 'STARTER', name: 'Starter', price: 990, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true },
    ];
    const createPlan = vi.fn().mockResolvedValue(undefined);
    const updatePlan = vi.fn().mockResolvedValue(undefined);
    const deletePlan = vi.fn().mockImplementation(async (id: string) => { plans = plans.filter((plan) => plan.id !== id); });
    TestBed.overrideProvider(PlatformApi, {
      useValue: { hasSession: true, tenants: async () => [], plans: async () => plans, createPlan, updatePlan, deletePlan },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = await open('/packages');
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const button = (text: string, scope: ParentNode = root) =>
      Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.includes(text))!;
    const submit = async () => {
      root.querySelector<HTMLFormElement>('app-modal form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await settle(fixture);
    };

    expect(root.querySelector('select')).toBeNull();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(2);
    // The system trial plan has no edit or delete.
    expect(root.querySelector('tbody tr')?.querySelectorAll('button')).toHaveLength(0);

    button('เพิ่มแพ็กเกจ').click();
    await settle(fixture);
    expect(root.querySelector('app-modal h2')?.textContent).toContain('สร้างแพ็กเกจ');
    expect(root.querySelector('ng-select[name="planActive"] .ng-value-label')?.textContent).toContain('เปิดใช้งาน');
    await submit();
    expect(createPlan).toHaveBeenCalled();
    expect(root.querySelector('app-modal')).toBeNull();

    button('แก้ไข', root.querySelectorAll('tbody tr')[1]).click();
    await settle(fixture);
    expect(root.querySelector<HTMLInputElement>('app-modal input[name="planCode"]')?.value).toBe('STARTER');
    await submit();
    expect(updatePlan).toHaveBeenCalledWith('p1', expect.objectContaining({ code: 'STARTER', price: 990 }));

    button('ลบ', root.querySelectorAll('tbody tr')[1]).click();
    await settle(fixture);
    expect(deletePlan).toHaveBeenCalledWith('p1');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('explains why a plan in use cannot be deleted', async () => {
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: true,
        tenants: async () => [],
        plans: async () => [{ id: 'p1', code: 'STARTER', name: 'Starter', price: 990, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true }],
        deletePlan: async () => {
          throw new HttpErrorResponse({ status: 409, error: { error: 'มีร้านใช้แพ็กเกจนี้อยู่ 2 ร้าน ลบไม่ได้ — ปิดใช้งานแพ็กเกจแทน' } });
        },
      },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = await open('/packages');
    // Packages reloads plans and shops after the catalog; wait for that so the delete button is enabled.
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    Array.from(root.querySelectorAll<HTMLButtonElement>('tbody button')).find((item) => item.textContent?.includes('ลบ'))!.click();
    await settle(fixture);
    // Shown as a toast: the delete button can sit far below the page banner.
    expect(root.querySelector('.app-toast')?.textContent).toContain('ปิดใช้งานแพ็กเกจแทน');
    expect(root.querySelector('.error-banner')).toBeNull();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('renames a shop from the organizations table', async () => {
    let tenants = [{ id: 't1', name: 'บ้านสบาย', slug: 'baan-sabai', isActive: true }];
    const updateTenant = vi.fn().mockImplementation(async (_id: string, value: { name: string }) => {
      tenants = [{ ...tenants[0], name: value.name }];
    });
    TestBed.overrideProvider(PlatformApi, {
      useValue: { hasSession: true, tenants: async () => tenants, plans: async () => [], updateTenant },
    });
    const fixture = await open('/organizations');
    const root = fixture.nativeElement as HTMLElement;
    Array.from(root.querySelectorAll<HTMLButtonElement>('tbody button')).find((item) => item.textContent?.includes('แก้ไข'))!.click();
    await settle(fixture);
    expect(root.querySelector<HTMLInputElement>('app-modal input[name="editSlug"]')?.disabled).toBe(true);
    const name = root.querySelector<HTMLInputElement>('app-modal input[name="editName"]')!;
    name.value = '  บ้านสบาย สาขาใหม่  ';
    name.dispatchEvent(new Event('input'));
    root.querySelector<HTMLFormElement>('app-modal form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(fixture);
    expect(updateTenant).toHaveBeenCalledWith('t1', { name: 'บ้านสบาย สาขาใหม่' });
    expect(root.querySelector('app-modal')).toBeNull();
    expect(root.querySelector('tbody')?.textContent).toContain('บ้านสบาย สาขาใหม่');
  });

  it('keeps a modal open with the error when saving fails', async () => {
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: true,
        tenants: async () => [],
        plans: async () => [],
        createPlan: async () => { throw new HttpErrorResponse({ status: 409, error: { error: 'มีรหัสแพ็กเกจนี้แล้ว' } }); },
      },
    });
    const fixture = await open('/packages');
    const root = fixture.nativeElement as HTMLElement;
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.includes('เพิ่มแพ็กเกจ'))!.click();
    await settle(fixture);
    root.querySelector<HTMLFormElement>('app-modal form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(fixture);
    expect(root.querySelector('app-modal')).not.toBeNull();
    expect(root.querySelector('app-modal .modal-error')?.textContent).toContain('มีรหัสแพ็กเกจนี้แล้ว');
  });

  it('keeps a shop on its deactivated plan while changing the subscription', async () => {
    const assignSubscription = vi.fn().mockResolvedValue(undefined);
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: true,
        tenants: async () => [{ id: 't1', name: 'บ้านสบาย', slug: 'baan-sabai', isActive: true, planName: 'Legacy', planId: 'old' }],
        plans: async () => [
          { id: 'old', code: 'LEGACY', name: 'Legacy', price: 500, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: false },
          { id: 'p1', code: 'STARTER', name: 'Starter', price: 990, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true },
          { id: 'p2', code: 'RETIRED', name: 'Retired', price: 100, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: false },
        ],
        subscription: async () => ({ planId: 'old', planCode: 'LEGACY', planName: 'Legacy', price: 500, startsAt: '2026-01-01T00:00:00Z', endsAt: null, status: 'Active' }),
        assignSubscription,
      },
    });
    const fixture = await open('/organizations/t1/subscription');
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.includes('เปลี่ยนแพ็กเกจ'))!.click();
    await settle(fixture);
    // The current (deactivated) plan stays selected and labelled; other deactivated plans are not offered.
    expect(root.querySelector('ng-select[name="subscriptionPlan"] .ng-value-label')?.textContent).toContain('Legacy');
    expect(root.querySelector('ng-select[name="subscriptionPlan"] .ng-value-label')?.textContent).toContain('(ปิดใช้งาน)');
    const page = fixture.debugElement.query(By.directive(SubscriptionPage)).componentInstance as any;
    expect(page.planOptions.map((plan: { id: string }) => plan.id)).toEqual(['old', 'p1']);

    page.subscriptionForm.status = 'Cancelled';
    root.querySelector<HTMLFormElement>('app-modal form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(fixture);
    expect(assignSubscription).toHaveBeenCalledWith('t1', expect.objectContaining({ planId: 'old', status: 'Cancelled' }));
  });

  it('flags expired subscriptions and opens a new shop after creating it', async () => {
    const createTenant = vi.fn().mockResolvedValue({ id: 'new-shop', name: 'ร้านใหม่', slug: 'new-shop', isActive: true });
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: true,
        tenants: async () => [
          { id: 't1', name: 'ร้านหมดอายุ', slug: 'expired', isActive: true, planName: 'Starter', planId: 'p1', subscriptionStatus: 'Active', subscriptionEndsAt: '2026-01-01T17:00:00Z' },
          { id: 't2', name: 'ร้านระงับ', slug: 'paused', isActive: false, planName: 'Starter', planId: 'p1', subscriptionStatus: 'Active', subscriptionEndsAt: null },
        ],
        plans: async () => [{ id: 'p1', code: 'STARTER', name: 'Starter', price: 990, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true }],
        createTenant,
        tenantUsers: async () => [],
      },
    });
    const fixture = await open('/organizations?new=1');
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);

    // ?new=1 opened the form and was then dropped, so a refresh won't reopen it.
    expect(root.querySelector('app-modal h2')?.textContent).toContain('สร้างร้านสมาชิก');
    expect(router.url).toBe('/organizations');

    const rows = Array.from(root.querySelectorAll('tbody tr'));
    expect(rows[0].textContent).toContain('หมดอายุ 2026-01-01');
    // A suspended shop opens on the subscription tab, the only one its closed database allows.
    expect(rows[1].querySelector('a.table-button')?.getAttribute('href')).toBe('/organizations/t2/subscription');
    expect(rows[0].querySelector('a.table-button')?.getAttribute('href')).toBe('/organizations/t1');

    root.querySelector<HTMLFormElement>('app-modal form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(fixture);
    await settle(fixture);
    expect(createTenant).toHaveBeenCalled();
    expect(router.url).toBe('/organizations/new-shop/users');
  });

  it('counts shops per plan by plan id, not by name', async () => {
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: true,
        tenants: async () => [{ id: 't1', name: 'ร้าน', slug: 'shop', isActive: true, planName: 'Same', planId: 'p2' }],
        plans: async () => [
          { id: 'p1', code: 'A', name: 'Same', price: 1, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true },
          { id: 'p2', code: 'B', name: 'Same', price: 2, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true },
        ],
      },
    });
    const fixture = await open('/packages');
    await settle(fixture);
    const table = (fixture.nativeElement as HTMLElement).querySelector('.data-table')!;
    const column = Array.from(table.querySelectorAll('th')).findIndex((th) => th.textContent?.includes('ร้านที่ใช้'));
    const counts = Array.from(table.querySelectorAll('tbody tr'))
      .map((row) => row.querySelectorAll('td')[column].textContent?.trim());
    expect(counts).toEqual(['0', '1']);
  });

  it('surfaces pending renewals, usage over a smaller plan and the user ceiling', async () => {
    const pendingRenewal = {
      tenantId: 't1', tenantName: 'บ้านสบาย', tenantSlug: 'baan-sabai', currentEndsAt: null, confirmEndsAt: null,
      renewal: {
        id: 'r1', planId: 'p1', planName: 'Starter', unitPrice: 990, cycles: 1, months: 1, amount: 990,
        paymentMethod: 'BankTransfer', paymentReference: 'TX-1', status: 'Pending', rejectionReason: null,
        requestedBy: 'owner@baan.test', createdAt: '2026-11-21T03:00:00Z', reviewedAt: null, newEndsAt: null, hasSlip: false,
      },
    };
    const renewals = vi.fn().mockResolvedValue([pendingRenewal]);
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: true,
        tenants: async () => [{ id: 't1', name: 'บ้านสบาย', slug: 'baan-sabai', isActive: true, planName: 'Starter', planId: 'p1' }],
        plans: async () => [
          { id: 'p1', code: 'STARTER', name: 'Starter', price: 990, billingCycleMonths: 1, maxBranches: 3, maxUsers: 2, maxBillsPerDay: null, isActive: true },
          { id: 'mini', code: 'MINI', name: 'Mini', price: 290, billingCycleMonths: 1, maxBranches: 1, maxUsers: 1, maxBillsPerDay: 5, isActive: true },
        ],
        renewals,
        tenantUsage: async () => ({ branches: 2, users: 2, billsToday: 7 }),
        subscription: async () => ({ planId: 'p1', planCode: 'STARTER', planName: 'Starter', price: 990, startsAt: '2026-11-01T00:00:00Z', endsAt: null, status: 'Active' }),
        tenantUsers: async () => [
          { id: 'u1', email: 'owner@baan.test', role: 'Owner', isActive: true, fullName: null, phoneNumber: null },
          { id: 'u2', email: 'staff@baan.test', role: 'Staff', isActive: true, fullName: null, phoneNumber: null },
        ],
      },
    });
    const fixture = await open('/dashboard');
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const router = TestBed.inject(Router);
    const go = async (url: string) => { await router.navigateByUrl(url); await settle(fixture); await settle(fixture); };

    // The admin's main chore is visible without opening Renewals.
    const renewalsNav = Array.from(root.querySelectorAll('.nav-item')).find((item) => item.textContent?.includes('Renewals'))!;
    expect(renewalsNav.querySelector('.nav-count')?.textContent?.trim()).toBe('1');
    expect(root.querySelector('.attention-panel')?.textContent).toContain('คำขอต่ออายุรอยืนยัน 1 รายการ');

    await go('/organizations/t1/subscription');
    expect(renewals).toHaveBeenCalledWith('Pending', 't1');
    expect(root.querySelector('.modal-warning a')?.getAttribute('href')).toBe('/renewals');

    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.includes('เปลี่ยนแพ็กเกจ'))!.click();
    await settle(fixture);
    expect(root.querySelector('app-modal')?.textContent).toContain('ได้เวลาเพิ่มซ้ำ');
    const page = fixture.debugElement.query(By.directive(SubscriptionPage)).componentInstance as any;
    expect(page.limitWarnings).toEqual([]);
    page.subscriptionForm.planId = 'mini';
    expect(page.limitWarnings).toHaveLength(3);
    expect(page.limitWarnings.join(' ')).toContain('เกินเพดาน 1 สาขา');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await go('/organizations/t1/users');
    expect(root.querySelector('.modal-warning')?.textContent).toContain('2 / 2');
  });

  it('keeps an untouched subscription end time and treats a picked end date as inclusive', async () => {
    const assignSubscription = vi.fn().mockResolvedValue(undefined);
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: false, login: async () => undefined, tenants: async () => [], plans: async () => [],
        // A trial that ends mid-afternoon Bangkok time (13:23 on 3 Dec).
        subscription: async () => ({ planId: 'trial', startsAt: '2026-11-19T06:23:00Z', endsAt: '2026-12-03T06:23:00Z', status: 'Active' }),
        assignSubscription,
      },
    });
    const app = TestBed.createComponent(SubscriptionPage).componentInstance as any;
    app.subscriptionTenantId = 't1';
    await app.selectSubscriptionTenant();
    expect(app.subscriptionForm.endsAt).toBe('2026-12-03');

    app.subscriptionForm.status = 'Cancelled';
    await app.saveSubscription();
    expect(assignSubscription).toHaveBeenLastCalledWith('t1', expect.objectContaining({
      startsAt: '2026-11-19T06:23:00Z', endsAt: '2026-12-03T06:23:00Z',
    }));

    app.subscriptionForm.endsAt = '2026-12-31';
    await app.saveSubscription();
    // Usable through 31 Dec, so access ends at midnight Bangkok starting 1 Jan.
    expect(assignSubscription).toHaveBeenLastCalledWith('t1', expect.objectContaining({ endsAt: '2026-12-31T17:00:00.000Z' }));
  });
});
