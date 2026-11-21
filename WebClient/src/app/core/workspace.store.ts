import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { dayRange, defaultTimeZone, localDateValue, todayValue } from './format';
import { MassageApi } from './massage-api';
import { Appointment, Branch, Customer, DemoDataStatus, MassageService, PlanLimitsStatus, Room, StaffMember } from './models';
import { PosSession } from './pos-session';
import { SiteInfo, takeHandoffCode } from './shop-host';

export type Section = 'overview' | 'pos' | 'booking' | 'orders' | 'finance' | 'rooms' | 'appointments' | 'services' | 'team' | 'customers' | 'branches' | 'users' | 'settings';

const branchStorageKey = 'massage.branchId';
/** Sections whose API is Owner/Manager-only; Staff never see their menu items or pages. */
export const manageOnlySections: ReadonlySet<Section> = new Set<Section>(['finance', 'users', 'settings']);
/** Start warning this many days before the trial or plan ends. */
const subscriptionWarningDays = 3;
const sessionEndedMessage = 'เซสชันหมดอายุหรือถูกยกเลิก กรุณาเข้าสู่ระบบใหม่';
const staffLapsedMessage = 'แพ็กเกจของร้านหมดอายุแล้ว กรุณาแจ้งเจ้าของร้านหรือผู้จัดการให้ต่ออายุ';
/** Server error codes that mean the current session can no longer be used. */
const sessionEndingCodes = new Set(['subscription_inactive', 'user_access_changed', 'tenant_unavailable']);

/**
 * Session, reference data and selections shared by every page of the shop workspace.
 * Pages keep their own section-specific state and read/write shared state here.
 */
@Injectable({ providedIn: 'root' })
export class WorkspaceStore {
  isAuthenticated = false;
  /** True once branches, services, staff, rooms and customers have loaded; pages render only after this. */
  workspaceLoaded = false;
  busy = false;
  errorMessage = '';
  activeSection: Section = 'overview';
  /** Which shop this host name is (from the API); null until loaded or if loading failed. */
  site: SiteInfo | null = null;
  /** Shop slug from the host name; empty on the main domain. */
  tenantSlug = '';
  email = '';
  fullName = '';
  phoneNumber = '';
  currentUserId = '';
  currentUserRole = '';
  subscriptionEndsAt: string | null = null;
  isTrial = false;
  /**
   * The trial/plan has lapsed. The API then refuses everything but signing in and renewing, so an
   * Owner/Manager is kept on the renewal page instead of being logged out with no way to pay.
   */
  subscriptionLocked = false;
  /** Fires when the shop becomes locked, so the shell can open the renewal page. */
  readonly locked = new Subject<void>();
  /** Plan limits and usage; null until loaded (or if loading failed), which never blocks anything. */
  planLimits: PlanLimitsStatus | null = null;
  selectedDate = todayValue(defaultTimeZone);
  branches: Branch[] = [];
  services: MassageService[] = [];
  staff: StaffMember[] = [];
  rooms: Room[] = [];
  customers: Customer[] = [];
  /** Appointments on `selectedDate`, for the branch filter of the active section. */
  appointments: Appointment[] = [];
  selectedBranchId = '';
  pendingBranchId = '';
  branchDialogOpen = false;
  branchSelectionRequired = false;
  dashboardBranchId = 'all';
  demoDataStatus: DemoDataStatus | null = null;
  /** Emits the new branch id whenever the working branch changes, so pages can reload branch-scoped data. */
  readonly branchChanged = new Subject<string>();
  /** Fires when a session ends (logout, expiry, access revoked), so the shell can clear the login form. */
  readonly sessionEnded = new Subject<void>();
  /**
   * Bumped on every logout. Work started in an earlier session (a late 401 or a late workspace load)
   * must not overwrite the logged-out state or its message.
   */
  private session = 0;
  private notifyView: () => void = () => {};
  /** Date/branch filter the current `appointments` were fetched for. */
  private appointmentsKey = '';
  /** Set by loadWorkspace so the first page shown doesn't refetch the appointments it just loaded. */
  private appointmentsJustLoaded = false;
  /** Sequence number of the latest `reloadAppointments` call. */
  private appointmentsRequest = 0;
  /** `run` blocks still in flight, so `busy` stays on until the last one settles. */
  private running = 0;

  constructor(
    private readonly api: MassageApi,
    private readonly pos: PosSession,
  ) {}

  /** The app is zoneless: the shell registers its change detector so async results get rendered. */
  connectView(notify: () => void): void {
    this.notifyView = notify;
  }

  get canManage(): boolean {
    return this.currentUserRole === 'Owner' || this.currentUserRole === 'Manager';
  }

  canView(section: Section): boolean {
    if (this.subscriptionLocked) return section === 'settings';
    return this.canManage || !manageOnlySections.has(section);
  }

  /** Thai warning shown while the trial/plan is about to end, so the shop isn't cut off mid-sale. */
  subscriptionWarning(now = new Date()): string {
    if (this.subscriptionLocked) return 'แพ็กเกจของร้านหมดอายุแล้ว ระบบเปิดให้ใช้เฉพาะการต่ออายุ เมื่อผู้ดูแลยืนยันการชำระเงินแล้วกด “ตรวจสอบอีกครั้ง”';
    if (!this.subscriptionEndsAt) return '';
    const endsAt = new Date(this.subscriptionEndsAt);
    const msLeft = endsAt.getTime() - now.getTime();
    if (msLeft <= 0 || msLeft > subscriptionWarningDays * 24 * 60 * 60 * 1000) return '';
    const what = this.isTrial ? 'ช่วงทดลองใช้' : 'แพ็กเกจของร้าน';
    const when = subscriptionEndLabel(endsAt);
    const hoursLeft = Math.ceil(msLeft / (60 * 60 * 1000));
    const remaining = hoursLeft <= 24 ? `อีก ${hoursLeft} ชั่วโมง` : `อีก ${Math.ceil(hoursLeft / 24)} วัน`;
    return `${what}จะหมดใน${remaining} (${when}) หลังจากนั้นจะใช้งานระบบไม่ได้ เจ้าของร้านหรือผู้จัดการต่ออายุได้ที่ ตั้งค่า → แพ็กเกจ`;
  }

  get currentBranchName(): string {
    return this.branches.find((branch) => branch.id === this.selectedBranchId)?.name ?? 'เลือกสาขา';
  }

  /** Time zone of the selected branch: dates, day ranges and clock times follow the branch, not the browser. */
  get timeZone(): string {
    return this.timeZoneOf(this.selectedBranchId);
  }

  timeZoneOf(branchId: string): string {
    return this.branches.find((branch) => branch.id === branchId)?.timeZone || defaultTimeZone;
  }

  /**
   * API range covering `selectedDate` for one branch, or for every active branch when `branchId` is undefined.
   * Branches may be in different zones, so "all" spans the earliest local midnight to the latest; callers then
   * keep only what falls on `selectedDate` in its own branch's zone (`isOnSelectedDate`).
   */
  selectedDayRange(branchId: string | undefined): { from: string; to: string } {
    const zones = branchId ? [this.timeZoneOf(branchId)]
      : [...new Set(this.activeBranches.map((branch) => branch.timeZone || defaultTimeZone))];
    const ranges = (zones.length ? zones : [this.timeZone]).map((zone) => dayRange(this.selectedDate, zone));
    return {
      from: ranges.map((range) => range.from).reduce((first, second) => first < second ? first : second),
      to: ranges.map((range) => range.to).reduce((first, second) => first > second ? first : second),
    };
  }

  /** Whether `instant` falls on `selectedDate` in the branch's own time zone. */
  isOnSelectedDate(instant: string, branchId: string): boolean {
    return localDateValue(new Date(instant), this.timeZoneOf(branchId)) === this.selectedDate;
  }

  /** Keeps "today" meaning today at the branch when the branch (and possibly its time zone) changes. */
  private followBranchToday(previousTimeZone: string): void {
    if (this.selectedDate === todayValue(previousTimeZone)) this.selectedDate = todayValue(this.timeZone);
  }

  get activeBranches(): Branch[] {
    return this.branches.filter((branch) => branch.isActive);
  }

  get selectedAppointments(): Appointment[] {
    return this.appointments.filter((appointment) =>
      this.isOnSelectedDate(appointment.startsAt, appointment.branchId)
      && (this.activeSection === 'overview'
        ? this.matchesDashboardBranch(appointment.branchId)
        : appointment.branchId === this.selectedBranchId),
    );
  }

  matchesDashboardBranch(branchId: string): boolean {
    return this.dashboardBranchId === 'all' || branchId === this.dashboardBranchId;
  }

  activeStaffIn(branchId: string): StaffMember[] {
    return this.staff.filter((member) => member.isActive && member.branchId === branchId);
  }

  activeRoomsIn(branchId: string): Room[] {
    return this.rooms.filter((room) => room.isActive && room.branchId === branchId);
  }

  branchName(branchId: string): string {
    return this.branches.find((branch) => branch.id === branchId)?.name ?? 'ไม่พบสาขา';
  }

  serviceName(serviceId: string): string {
    return this.services.find((service) => service.id === serviceId)?.name ?? 'ไม่พบบริการ';
  }

  staffName(staffId: string): string {
    return this.staff.find((member) => member.id === staffId)?.name ?? 'ไม่พบหมอนวด';
  }

  customerName(customerId: string): string {
    return this.customers.find((customer) => customer.id === customerId)?.name ?? 'ไม่พบลูกค้า';
  }

  roomName(roomId: string): string {
    return this.rooms.find((room) => room.id === roomId)?.name ?? 'ไม่พบห้อง';
  }

  /** True when this host is an active shop, so the shop login form applies. */
  get isShopSite(): boolean {
    return !!this.site?.shopName;
  }

  /**
   * Finds out which shop this host is, signs in with the handoff code signup sent along (if any),
   * then resumes a session stored for this host.
   */
  async restoreSession(): Promise<void> {
    if (!this.site) {
      let site = null as SiteInfo | null; // `as` keeps TS from narrowing to null across the callback
      await this.run(async () => { site = await this.api.site(); });
      if (!site) return;
      this.site = site;
      this.tenantSlug = this.site.tenantSlug ?? '';
    }
    if (!this.isShopSite) {
      // The main domain, or a shop that doesn't exist (any more): no stored token can be used here.
      this.api.logout();
      return;
    }
    const handoffCode = takeHandoffCode();
    if (handoffCode) await this.run(() => this.api.redeemHandoff(handoffCode));
    if (!this.api.hasSession) return;
    const error = await this.run(async () => {
      await this.loadCurrentUser();
      await this.loadWorkspaceOrLock();
    });
    if (error instanceof HttpErrorResponse && error.status === 401 && this.api.hasSession) {
      // A stored token that no longer works: the user never submitted the login form, so don't say login failed.
      this.logout();
      this.errorMessage = sessionEndedMessage;
    }
  }

  async login(email: string, password: string): Promise<void> {
    await this.run(async () => {
      await this.api.login(email, password);
      await this.loadCurrentUser();
      await this.loadWorkspaceOrLock();
    });
    if (!this.isAuthenticated) {
      this.api.logout();
      sessionStorage.removeItem(branchStorageKey);
      this.selectedBranchId = '';
      this.pendingBranchId = '';
      this.dashboardBranchId = 'all';
      this.branchDialogOpen = false;
      this.branchSelectionRequired = false;
    }
  }

  /** Ends the session and drops everything tied to it, so the next login in this tab starts clean. */
  logout(): void {
    this.session += 1;
    this.appointmentsRequest += 1;
    this.api.logout();
    this.pos.reset();
    sessionStorage.removeItem(branchStorageKey);
    this.selectedBranchId = '';
    this.pendingBranchId = '';
    this.dashboardBranchId = 'all';
    this.branchDialogOpen = false;
    this.branchSelectionRequired = false;
    this.isAuthenticated = false;
    this.workspaceLoaded = false;
    this.email = '';
    this.fullName = '';
    this.phoneNumber = '';
    this.currentUserId = '';
    this.currentUserRole = '';
    this.subscriptionEndsAt = null;
    this.isTrial = false;
    this.subscriptionLocked = false;
    this.planLimits = null;
    this.demoDataStatus = null;
    this.branches = [];
    this.services = [];
    this.staff = [];
    this.rooms = [];
    this.customers = [];
    this.appointments = [];
    this.errorMessage = '';
    // The next user in this tab starts on the overview of today, not where the last one left off.
    this.activeSection = 'overview';
    this.selectedDate = todayValue(defaultTimeZone);
    this.sessionEnded.next();
  }

  openBranchDialog(pendingBranchId = this.selectedBranchId): void {
    this.pendingBranchId = pendingBranchId;
    this.branchSelectionRequired = false;
    this.branchDialogOpen = true;
  }

  closeBranchDialog(): void {
    if (!this.branchSelectionRequired) this.branchDialogOpen = false;
  }

  async changeBranch(): Promise<void> {
    const branch = this.branches.find((item) => item.id === this.pendingBranchId && item.isActive);
    if (!branch) return;
    const changed = branch.id !== this.selectedBranchId;
    const previousTimeZone = this.timeZone;
    this.selectedBranchId = branch.id;
    this.followBranchToday(previousTimeZone);
    sessionStorage.setItem(branchStorageKey, branch.id);
    this.branchDialogOpen = false;
    this.branchSelectionRequired = false;
    if (changed) {
      // A checkout started from another branch's booking can't be paid at this branch.
      if (this.pos.pendingAppointment && this.pos.pendingAppointment.branchId !== branch.id) this.pos.clearCart();
      this.pos.staffId = '';
      this.pos.roomId = '';
      await this.run(() => this.reloadAppointments());
      this.branchChanged.next(branch.id);
    }
  }

  /**
   * Re-reads plan limits and usage, e.g. after adding a branch, a user or a sale. A failure only leaves the
   * buttons enabled (the API still enforces the limits), so it never fails the surrounding `run`.
   */
  /**
   * Keeps the "plan ends soon" banner in step when the settings page re-reads the plan, e.g. after
   * the platform admin confirmed a renewal; otherwise it only changes at the next login.
   */
  syncSubscription(endsAt: string | null, isTrial: boolean): void {
    this.subscriptionEndsAt = endsAt;
    this.isTrial = isTrial;
  }

  async reloadPlanLimits(): Promise<void> {
    try {
      this.planLimits = await this.api.planLimits();
    } catch {
      this.planLimits = null;
    }
  }

  /** Thai message when one more branch would exceed the plan, otherwise ''. */
  get branchLimitMessage(): string {
    const limits = this.planLimits;
    return limits && planLimitReached(limits.branches, limits.maxBranches)
      ? `แพ็กเกจ ${limits.planName ?? 'ปัจจุบัน'} เปิดได้สูงสุด ${limits.maxBranches} สาขา ต่ออายุเป็นแพ็กเกจที่ใหญ่ขึ้นได้ที่หน้าตั้งค่า`
      : '';
  }

  /** Thai message when one more active user would exceed the plan, otherwise ''. */
  get userLimitMessage(): string {
    const limits = this.planLimits;
    return limits && planLimitReached(limits.users, limits.maxUsers)
      ? `แพ็กเกจ ${limits.planName ?? 'ปัจจุบัน'} มีผู้ใช้ได้สูงสุด ${limits.maxUsers} บัญชี ต่ออายุเป็นแพ็กเกจที่ใหญ่ขึ้นได้ที่หน้าตั้งค่า`
      : '';
  }

  /** Thai message when today's bills already reached the plan, otherwise ''. */
  get billLimitMessage(): string {
    const limits = this.planLimits;
    return limits && planLimitReached(limits.billsToday, limits.maxBillsPerDay)
      ? `แพ็กเกจ ${limits.planName ?? 'ปัจจุบัน'} เปิดบิลได้สูงสุด ${limits.maxBillsPerDay} บิลต่อวัน วันนี้ครบแล้ว`
      : '';
  }

  /** Reloads `appointments` for `selectedDate`, reporting errors in the banner. */
  async loadAppointments(): Promise<void> {
    await this.run(() => this.reloadAppointments());
  }

  /** Page-entry refresh of `appointments`, skipped when loadWorkspace has just fetched the same date and branch. */
  async loadAppointmentsOnEnter(): Promise<void> {
    const fresh = this.appointmentsJustLoaded && this.appointmentsKey === this.currentAppointmentsKey();
    this.appointmentsJustLoaded = false;
    if (!fresh) await this.loadAppointments();
  }

  /** Reloads `appointments` for `selectedDate`; for use inside a `run` block. */
  async reloadAppointments(): Promise<void> {
    const request = ++this.appointmentsRequest;
    const key = this.currentAppointmentsKey();
    const branchFilter = this.appointmentBranchFilter();
    const { from, to } = this.selectedDayRange(branchFilter);
    const appointments = await this.api.appointments(from, to, branchFilter);
    // Paging days quickly can return responses out of order; only the latest request may set the list.
    // (logout() bumps the counter too, so a late answer can't refill a logged-out tab.)
    if (request !== this.appointmentsRequest) return;
    this.appointments = appointments;
    this.appointmentsKey = key;
  }

  replaceAppointment(updated: Appointment): void {
    this.appointments = this.appointments.map((item) => item.id === updated.id ? updated : item);
  }

  /** Reloads one reference list after it was edited; for use inside a `run` block. */
  async reloadServices(): Promise<void> {
    this.services = await this.api.services();
  }

  async reloadStaff(): Promise<void> {
    this.staff = await this.api.staff();
  }

  async reloadRooms(): Promise<void> {
    this.rooms = await this.api.rooms();
  }

  async reloadCustomers(): Promise<void> {
    this.customers = await this.api.customers();
  }

  async loadWorkspace(): Promise<void> {
    const session = this.session;
    const [branches, services, staff, rooms, customers] = await Promise.all([
      this.api.branches(),
      this.api.services(),
      this.api.staff(),
      this.api.rooms(),
      this.api.customers(),
    ]);
    // Logged out while loading: don't refill the workspace of a session that has ended.
    if (session !== this.session) return;
    this.branches = branches;
    if (this.dashboardBranchId !== 'all' && !branches.some((branch) => branch.id === this.dashboardBranchId && branch.isActive)) {
      this.dashboardBranchId = 'all';
    }
    this.services = services;
    this.staff = staff;
    this.rooms = rooms;
    this.customers = customers;
    const activeBranches = this.activeBranches;
    const savedBranchId = sessionStorage.getItem(branchStorageKey);
    const hasSavedBranch = activeBranches.some((branch) => branch.id === savedBranchId);
    const branchId = hasSavedBranch ? savedBranchId! : activeBranches[0]?.id ?? '';
    const changed = this.workspaceLoaded && branchId !== this.selectedBranchId;
    const previousTimeZone = this.workspaceLoaded ? this.timeZone : defaultTimeZone;
    this.selectedBranchId = branchId;
    this.followBranchToday(previousTimeZone);
    this.pendingBranchId = branchId;
    this.branchSelectionRequired = activeBranches.length > 1 && !hasSavedBranch;
    this.branchDialogOpen = this.branchSelectionRequired;
    if (activeBranches.length === 1) sessionStorage.setItem(branchStorageKey, branchId);
    await Promise.all([this.reloadAppointments(), this.reloadPlanLimits()]);
    if (session !== this.session) return;
    const demoDataStatus = this.canManage ? await this.api.demoDataStatus() : null;
    // Logged out while these were loading: leave the tab logged out (no workspaceLoaded, no stale data).
    if (session !== this.session) return;
    this.demoDataStatus = demoDataStatus;
    this.appointmentsJustLoaded = !this.workspaceLoaded;
    this.workspaceLoaded = true;
    if (changed) this.branchChanged.next(branchId);
  }

  async run(action: () => Promise<void>): Promise<unknown | null> {
    const session = this.session;
    this.running += 1;
    this.busy = true;
    this.errorMessage = '';
    try {
      await action();
      return null;
    } catch (error) {
      // Started before a logout: the session's end already set the message (e.g. "session expired");
      // a second 401 from the same expiry must not replace it with "login failed".
      if (session !== this.session) return error;
      if (error instanceof HttpErrorResponse && this.isAuthenticated && error.error?.code === 'subscription_inactive' && this.canManage) {
        // Lapsed mid-session: an Owner/Manager can still renew, so lock instead of logging out.
        this.enterLock(typeof error.error?.error === 'string' ? error.error.error : '');
        return error;
      }
      const endsSession = error instanceof HttpErrorResponse && this.isAuthenticated &&
        (sessionEndingCodes.has(error.error?.code) || error.status === 401);
      if (endsSession) {
        const serverMessage = typeof error.error?.error === 'string' ? error.error.error : '';
        const shopGone = error.error?.code === 'tenant_unavailable';
        this.logout();
        if (shopGone) {
          // The shop was switched off: re-read the host so the shell shows "shop not found", not its login form.
          this.site = null;
          void this.restoreSession();
        }
        // A plain 401 (expired token) has no body; the coded responses carry their own Thai message.
        // A lapsed plan reaching here means Staff (Owner/Manager lock instead): only the shop's owner can renew.
        this.errorMessage = error.error?.code === 'subscription_inactive'
          ? staffLapsedMessage
          : serverMessage || sessionEndedMessage;
        return error;
      }
      this.errorMessage = error instanceof HttpErrorResponse && error.status === 400
        ? ''
        : this.errorText(error);
      return error;
    } finally {
      this.running -= 1;
      this.busy = this.running > 0;
      this.notifyView();
    }
  }

  /**
   * After the platform admin confirmed a renewal: re-reads the plan and, if the shop is active again,
   * loads the workspace and leaves the lock.
   */
  async recheckSubscription(): Promise<void> {
    await this.run(async () => {
      await this.loadCurrentUser();
      if (!this.subscriptionLocked) await this.loadWorkspace();
    });
  }

  private async loadWorkspaceOrLock(): Promise<void> {
    if (!this.subscriptionLocked) {
      await this.loadWorkspace();
      return;
    }
    if (!this.canManage) {
      // Staff can't renew; only the owner or a manager can.
      this.logout();
      this.errorMessage = staffLapsedMessage;
      return;
    }
    this.enterLock('');
  }

  private enterLock(message: string): void {
    this.subscriptionLocked = true;
    this.workspaceLoaded = true;
    this.activeSection = 'settings';
    this.errorMessage = message;
    this.locked.next();
  }

  /** Re-reads the signed-in user's details, e.g. after they edited their own account. For use inside `run`. */
  reloadCurrentUser(): Promise<void> {
    return this.loadCurrentUser();
  }

  /** Retries loading the workspace after a failed load left the shell without pages. */
  async retryWorkspace(): Promise<void> {
    await this.run(() => this.loadWorkspace());
  }

  private async loadCurrentUser(): Promise<void> {
    const user = await this.api.currentUser();
    this.email = user.email;
    this.fullName = user.fullName ?? '';
    this.phoneNumber = user.phoneNumber ?? '';
    this.currentUserId = user.id;
    this.currentUserRole = user.role;
    this.subscriptionEndsAt = user.subscriptionEndsAt ?? null;
    this.isTrial = user.isTrial ?? false;
    this.subscriptionLocked = user.subscriptionActive === false;
    this.isAuthenticated = true;
    this.notifyView();
  }

  private currentAppointmentsKey(): string {
    return `${this.selectedDate}|${this.appointmentBranchFilter() ?? 'all'}`;
  }

  private appointmentBranchFilter(): string | undefined {
    if (this.activeSection === 'overview') return this.dashboardBranchId === 'all' ? undefined : this.dashboardBranchId;
    return this.selectedBranchId || undefined;
  }

  private errorText(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const message = typeof error.error?.error === 'string' ? error.error.error : '';
      if (message) return message;
      if (error.status === 0) return 'เชื่อมต่อ API ไม่ได้ ตรวจสอบว่า API ทำงานอยู่ที่พอร์ต 5080';
      if (error.status === 401) return 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบอีเมลและรหัสผ่าน';
      if (error.status === 409) return 'เวลานี้มีคิวนัดซ้อนกัน กรุณาเลือกเวลา ห้อง หรือหมอนวดอื่น';
      if (error.status === 429) return 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
      return `คำขอไม่สำเร็จ (HTTP ${error.status})`;
    }
    return error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
  }
}

/** True once `count` meets a limit; a null limit is unlimited (mirrors PlanLimits.Reached in the API). */
export function planLimitReached(count: number, max: number | null): boolean {
  return max !== null && count >= max;
}

/**
 * Thai label for when the plan ends. An end at exactly Bangkok midnight means "through the end of the previous
 * day" (how the platform admin saves an inclusive end date), so it reads as that day rather than "00:00" the next.
 */
export function subscriptionEndLabel(endsAt: Date): string {
  const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', hourCycle: 'h23', timeZone: 'Asia/Bangkok' }).format(endsAt);
  if (time === '00:00:00' && endsAt.getMilliseconds() === 0) {
    const lastDay = new Date(endsAt.getTime() - 1);
    return `สิ้นวันที่ ${new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(lastDay)}`;
  }
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(endsAt);
}
