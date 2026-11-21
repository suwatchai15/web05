import { ChangeDetectorRef, Component, DestroyRef, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRouteSnapshot, NavigationEnd, ResolveEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { ICON_PATHS, IconName } from './core/icons';
import { MassageApi } from './core/massage-api';
import { PosSession } from './core/pos-session';
import { mainSiteUrl, shopSlugPattern, shopUrl } from './core/shop-host';
import { ToastService } from './core/toast';
import { Section, WorkspaceStore } from './core/workspace.store';

/** App shell: shop login (the shop comes from the host name), navigation, branch picker; each menu is a routed page. */
@Component({
  imports: [FormsModule, RouterLink, RouterOutlet],
  selector: 'app-root',
  styleUrls: ['./app.scss', './workspace.scss'],
  templateUrl: './app.html',
})
export class App implements OnInit {
  protected readonly sections: { id: Section; label: string; icon: IconName }[] = [
    { id: 'overview', label: 'ภาพรวม', icon: 'layout-dashboard' },
    { id: 'pos', label: 'POS / ขาย', icon: 'shopping-bag' },
    { id: 'booking', label: 'Booking', icon: 'calendar-days' },
    { id: 'orders', label: 'Order', icon: 'clipboard-list' },
    { id: 'finance', label: 'การเงิน / ใบเสร็จ', icon: 'wallet' },
    { id: 'rooms', label: 'ห้อง / เตียง', icon: 'door-open' },
    { id: 'appointments', label: 'นัดหมายใหม่', icon: 'calendar-plus' },
    { id: 'services', label: 'บริการ', icon: 'sparkles' },
    { id: 'team', label: 'Therapist / พนักงาน', icon: 'users-round' },
    { id: 'customers', label: 'ลูกค้า', icon: 'contact-round' },
    { id: 'branches', label: 'จัดการสาขา', icon: 'map-pinned' },
    { id: 'users', label: 'บัญชีผู้ใช้', icon: 'user-round' },
    { id: 'settings', label: 'ตั้งค่า', icon: 'settings' },
  ];
  protected readonly iconPaths = ICON_PATHS;
  protected loginForm = { email: '', password: '' };
  /** Shop code typed on the main domain, which has no shop of its own; submitting goes to that shop's address. */
  protected shopCode = '';
  protected shopCodeError = '';
  protected isSignupPage = false;
  protected passwordDialogOpen = false;
  /** The account menu in the top bar (name, change password, log out); it was at the sidebar's foot. */
  protected accountMenuOpen = false;
  protected passwordForm = { current: '', next: '', confirm: '' };
  protected passwordError = '';

  constructor(
    protected readonly store: WorkspaceStore,
    protected readonly toast: ToastService,
    private readonly pos: PosSession,
    private readonly router: Router,
    private readonly api: MassageApi,
    changeDetector: ChangeDetectorRef,
    destroyRef: DestroyRef,
  ) {
    store.connectView(() => changeDetector.markForCheck());
    // Shared front-desk devices: never leave the last user's password in the form, and start the
    // next user on the overview rather than on the page the last one had open.
    // A lapsed shop can only renew: open the renewal page.
    store.locked.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
      void this.router.navigateByUrl('/settings?tab=renew');
    });
    store.sessionEnded.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
      this.loginForm = { email: '', password: '' };
      void this.router.navigateByUrl('/');
    });
    // Set the section before the page activates, so its initial loads use the right branch filter.
    router.events.pipe(takeUntilDestroyed(destroyRef)).subscribe((event) => {
      if (event instanceof ResolveEnd) {
        this.setSection(this.routeSection(event.state.root));
      }
      if (event instanceof NavigationEnd) {
        this.isSignupPage = event.urlAfterRedirects.split('?')[0] === '/signup';
        changeDetector.markForCheck();
      }
    });
  }

  ngOnInit(): Promise<void> {
    return this.store.restoreSession();
  }

  protected get todayLabel(): string {
    return new Intl.DateTimeFormat('th-TH', {
      day: 'numeric',
      month: 'long',
      weekday: 'long',
      year: 'numeric',
      timeZone: this.store.timeZone,
    }).format(new Date());
  }

  protected get activeSectionLabel(): string {
    return this.sections.find((section) => section.id === this.store.activeSection)?.label ?? 'ภาพรวม';
  }

  protected selectSection(section: Section): void {
    this.store.errorMessage = '';
    void this.router.navigateByUrl(section === 'overview' ? '/' : `/${section}`);
  }

  protected async login(): Promise<void> {
    // The form is `novalidate`; without this the API's English validation text was all the user saw.
    if (!this.loginForm.email.trim() || !this.loginForm.password) {
      this.store.errorMessage = 'กรุณากรอกอีเมลและรหัสผ่าน';
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.loginForm.email.trim())) {
      this.store.errorMessage = 'กรุณากรอกอีเมลให้ถูกต้อง เช่น you@example.com';
      return;
    }
    await this.store.login(this.loginForm.email, this.loginForm.password);
    // Signed in: the password has done its job. A failed attempt keeps it so the user can fix a typo.
    if (this.store.isAuthenticated) this.loginForm.password = '';
  }

  protected goToShop(): void {
    const slug = this.shopCode.trim().toLowerCase();
    const site = this.store.site;
    if (!site) return;
    if (!shopSlugPattern.test(slug)) {
      this.shopCodeError = 'รหัสร้านใช้ได้เฉพาะตัวอักษรภาษาอังกฤษพิมพ์เล็ก ตัวเลข และขีดกลาง';
      return;
    }
    this.shopCodeError = '';
    window.location.assign(shopUrl(site.baseDomain, slug));
  }

  /** The main domain's address; signup lives there, outside any shop. */
  protected get mainSiteUrl(): string {
    return this.store.site ? mainSiteUrl(this.store.site.baseDomain) : '/';
  }

  protected openMainSite(): void {
    window.location.assign(this.mainSiteUrl);
  }

  protected retrySite(): Promise<void> {
    return this.store.restoreSession();
  }

  protected logout(): void {
    this.accountMenuOpen = false;
    this.store.logout();
  }

  /** First letter of the signed-in user's name (or email), for the avatar. */
  protected get accountInitial(): string {
    return (this.store.fullName || this.store.email || '?').trim().charAt(0).toUpperCase();
  }

  protected get accountRoleLabel(): string {
    return ({ Owner: 'เจ้าของร้าน', Manager: 'ผู้จัดการ', Staff: 'พนักงาน' } as Record<string, string>)[this.store.currentUserRole] ?? '';
  }

  protected openPasswordFromMenu(): void {
    this.accountMenuOpen = false;
    this.openPasswordDialog();
  }

  protected openRenewal(): void {
    void this.router.navigateByUrl('/settings?tab=renew');
  }

  protected openPasswordDialog(): void {
    this.passwordForm = { current: '', next: '', confirm: '' };
    this.passwordError = '';
    this.store.errorMessage = '';
    this.passwordDialogOpen = true;
  }

  protected closePasswordDialog(): void {
    if (this.store.busy) return;
    this.passwordDialogOpen = false;
    this.passwordForm = { current: '', next: '', confirm: '' };
  }

  /** Every role can change their own password; Staff had no way to before. */
  protected async changePassword(): Promise<void> {
    this.passwordError = '';
    const { current, next, confirm } = this.passwordForm;
    if (!current) { this.passwordError = 'กรุณากรอกรหัสผ่านปัจจุบัน'; return; }
    if (next.length < 12) { this.passwordError = 'รหัสผ่านใหม่ต้องมีอย่างน้อย 12 ตัวอักษร'; return; }
    if (next !== confirm) { this.passwordError = 'รหัสผ่านใหม่และการยืนยันไม่ตรงกัน'; return; }
    const error = await this.store.run(() => this.api.changePassword(current, next));
    if (error === null) {
      this.passwordDialogOpen = false;
      this.passwordForm = { current: '', next: '', confirm: '' };
    }
  }

  private setSection(section: Section | undefined): void {
    if (!section || section === this.store.activeSection) return;
    this.store.activeSection = section;
    this.store.errorMessage = '';
  }

  private routeSection(route: ActivatedRouteSnapshot): Section | undefined {
    while (route.firstChild) route = route.firstChild;
    const section: unknown = route.data['section'];
    return this.sections.some((item) => item.id === section) ? section as Section : undefined;
  }
}
