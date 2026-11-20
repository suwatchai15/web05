import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { PackagesPage } from './page/packages/packages.page';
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
        provideRouter(routes),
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

  it('should expose account, subscription, membership, and commission management', async () => {
    const fixture = await open();
    const root = fixture.nativeElement as HTMLElement;
    root
      .querySelector<HTMLFormElement>('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(fixture);
    expect(TestBed.inject(Router).url).toBe('/dashboard');

    const groups = root.querySelectorAll<HTMLButtonElement>('.nav-group-toggle');
    expect(groups).toHaveLength(2);
    expect(groups[0].textContent).toContain('Users & Access');
    expect(groups[1].textContent).toContain('Pricing & Packages');

    groups[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.nav-child')!.click();
    await settle(fixture);
    expect(root.querySelector('.welcome h1')?.textContent).toContain('บัญชีผู้ใช้ร้าน');
    expect(root.textContent).toContain('เลือกร้าน');
    expect(root.querySelector('.feature-placeholder')).toBeNull();

    groups[1].click();
    fixture.detectChanges();
    Array.from(root.querySelectorAll<HTMLButtonElement>('.nav-child'))
      .find((button) => button.textContent?.includes('Packages'))!
      .click();
    await settle(fixture);
    expect(root.querySelector('.welcome h1')?.textContent).toContain('Packages');
    expect(root.textContent).toContain('ราคาต่อรอบบิลและเพดาน');
    expect(root.textContent).toContain('กำหนดแพ็กเกจให้ร้าน');

    Array.from(root.querySelectorAll<HTMLButtonElement>('.nav-child'))
      .find((button) => button.textContent?.includes('Commission Rules'))!
      .click();
    await settle(fixture);
    expect(root.querySelector('.welcome h1')?.textContent).toContain('Commission Rules');
    expect(root.textContent).toContain('เลือกร้าน');
    expect(root.textContent).toContain('Priority');
    expect(root.querySelector('.feature-placeholder')).toBeNull();

    Array.from(root.querySelectorAll<HTMLButtonElement>('.nav-child'))
      .find((button) => button.textContent?.includes('Memberships'))!
      .click();
    await settle(fixture);
    expect(root.querySelector('.welcome h1')?.textContent).toContain('Customer Memberships');
    expect(root.textContent).toContain('สะสม/แลกคะแนน');
  });

  it('lists plans and shops in tables and edits them in modals', async () => {
    const createPlan = vi.fn().mockResolvedValue(undefined);
    TestBed.overrideProvider(PlatformApi, {
      useValue: {
        hasSession: true,
        tenants: async () => [{ id: 't1', name: 'บ้านสบาย', slug: 'baan-sabai', isActive: true, planName: 'Starter' }],
        plans: async () => [{ id: 'p1', code: 'STARTER', name: 'Starter', price: 990, billingCycleMonths: 1, maxBranches: null, maxUsers: null, maxBillsPerDay: null, isActive: true }],
        subscription: async () => ({ planId: 'p1', startsAt: '2026-11-19T17:00:00Z', endsAt: null, status: 'Active' }),
        createPlan,
      },
    });
    const fixture = await open('/packages');
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.includes(text))!;
    const picker = (name: string) => root.querySelector(`ng-select[name="${name}"]`);

    expect(root.querySelector('select')).toBeNull();
    expect(root.querySelectorAll('.data-table')).toHaveLength(2);
    expect(root.querySelector('.data-table tbody')?.textContent).toContain('STARTER');
    expect(root.querySelector('app-modal')).toBeNull();

    button('เพิ่มแพ็กเกจ').click();
    await settle(fixture);
    expect(root.querySelector('app-modal h2')?.textContent).toContain('สร้างแพ็กเกจ');
    expect(picker('planActive')?.querySelector('.ng-value-label')?.textContent).toContain('เปิดใช้งาน');
    root.querySelector<HTMLFormElement>('app-modal form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(fixture);
    expect(createPlan).toHaveBeenCalled();
    // A successful save closes the modal.
    expect(root.querySelector('app-modal')).toBeNull();

    button('กำหนดแพ็กเกจ').click();
    await settle(fixture);
    await settle(fixture);
    expect(root.querySelector('app-modal h2')?.textContent).toContain('บ้านสบาย');
    expect(picker('subscriptionPlan')?.querySelector('.ng-value-label')?.textContent).toContain('Starter');
    expect(picker('subscriptionStatus')?.querySelector('.ng-value-label')?.textContent).toContain('Active');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle(fixture);
    expect(root.querySelector('app-modal')).toBeNull();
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
    const app = TestBed.createComponent(PackagesPage).componentInstance as any;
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
