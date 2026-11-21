import { provideRouter, Router } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { routes } from './app.routes';
import { MassageApi } from './core/massage-api';
import { SiteInfo } from './core/shop-host';
import { WorkspaceStore } from './core/workspace.store';

describe('App', () => {
  let site: SiteInfo;

  beforeEach(async () => {
    site = { baseDomain: 'localhost', tenantSlug: 'baan-sabai', shopName: 'บ้านสบาย' };
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        { provide: MassageApi, useValue: { hasSession: false, site: () => Promise.resolve(site), logout: () => {} } },
      ],
    })
      .compileComponents();
  });

  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('asks only for email and password on a shop subdomain', async () => {
    const compiled = await render();
    expect(compiled.querySelector('h1')?.textContent).toContain('เข้าสู่ระบบร้าน');
    expect(compiled.textContent).toContain('บ้านสบาย');
    expect(compiled.querySelector('input[name="email"]')).not.toBeNull();
    expect(compiled.querySelector('input[name="shopCode"]')).toBeNull();
  });

  it('asks for the shop code on the main domain', async () => {
    site = { baseDomain: 'localhost', tenantSlug: null, shopName: null };
    const compiled = await render();
    expect(compiled.querySelector('input[name="shopCode"]')).not.toBeNull();
    expect(compiled.querySelector('input[name="email"]')).toBeNull();
  });

  it('says the shop does not exist on an unknown subdomain', async () => {
    site = { baseDomain: 'localhost', tenantSlug: 'no-such-shop', shopName: null };
    const compiled = await render();
    expect(compiled.querySelector('h1')?.textContent).toContain('ไม่พบร้านนี้');
    expect(compiled.textContent).toContain('no-such-shop');
  });

  it('renders the public signup page at the direct signup URL', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/signup');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('ทดลองใช้ฟรี 14 วัน');
    expect(compiled.textContent).toContain('ชื่อเจ้าของร้าน');
  });

  it('links the sidebar brand to the overview route', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    TestBed.inject(WorkspaceStore).isAuthenticated = true;
    fixture.detectChanges();

    const brand = (fixture.nativeElement as HTMLElement).querySelector('.sidebar a.brand');
    expect(brand?.getAttribute('href')).toBe('/');
  });

  it('keeps the account and log out in the top bar menu, not the sidebar', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const store = TestBed.inject(WorkspaceStore);
    store.isAuthenticated = true;
    store.fullName = 'สมศรี ใจดี';
    store.email = 'somsri@example.test';
    store.currentUserRole = 'Manager';
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const logout = vi.spyOn(store, 'logout').mockImplementation(() => {});

    expect(root.querySelector('.sidebar .logout-button, .sidebar-bottom')).toBeNull();
    const button = root.querySelector<HTMLButtonElement>('.topbar .account-button')!;
    expect(button.textContent).toContain('สมศรี ใจดี');
    expect(button.querySelector('.avatar')?.textContent?.trim()).toBe('ส');
    expect(root.querySelector('.account-dropdown')).toBeNull();

    button.click();
    fixture.detectChanges();
    const menu = root.querySelector('.account-dropdown')!;
    expect(menu.textContent).toContain('ผู้จัดการ');
    expect([...menu.querySelectorAll('button')].map((item) => item.textContent?.trim())).toEqual(['เปลี่ยนรหัสผ่าน', 'ออกจากระบบ']);

    menu.querySelector<HTMLButtonElement>('button.danger')!.click();
    fixture.detectChanges();
    expect(logout).toHaveBeenCalled();
    expect(root.querySelector('.account-dropdown')).toBeNull();
  });

  it('recognizes direct URLs for the management menus', async () => {
    const router = TestBed.inject(Router);
    for (const menu of ['signup', 'pos', 'booking', 'orders', 'finance', 'rooms', 'appointments', 'services', 'team', 'customers', 'branches', 'users', 'settings']) {
      await router.navigateByUrl(`/${menu}`);
      expect(router.url).toBe(`/${menu}`);
    }
  });
});
