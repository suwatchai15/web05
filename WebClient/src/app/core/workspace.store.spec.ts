import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { MassageApi } from './massage-api';
import { PlanLimitsStatus } from './models';
import { planLimitReached, WorkspaceStore } from './workspace.store';

const limits = (value: Partial<PlanLimitsStatus> = {}): PlanLimitsStatus => ({
  planName: 'เล็ก', maxBranches: null, maxUsers: null, maxBillsPerDay: null, branches: 0, users: 0, billsToday: 0, ...value,
});

describe('WorkspaceStore', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let store: WorkspaceStore;

  beforeEach(() => {
    sessionStorage.clear();
    api = {
      branches: vi.fn().mockResolvedValue([{ id: 'branch', name: 'สาขา', address: null, timeZone: 'Asia/Bangkok', isActive: true }]),
      services: vi.fn().mockResolvedValue([]),
      staff: vi.fn().mockResolvedValue([]),
      rooms: vi.fn().mockResolvedValue([]),
      customers: vi.fn().mockResolvedValue([]),
      appointments: vi.fn().mockResolvedValue([]),
    };
    TestBed.configureTestingModule({ providers: [{ provide: MassageApi, useValue: api }] });
    store = TestBed.inject(WorkspaceStore);
    store.activeSection = 'appointments';
  });

  it('skips the first page-entry appointments fetch right after loading the workspace', async () => {
    await store.loadWorkspace();
    await store.loadAppointmentsOnEnter();
    expect(api['appointments']).toHaveBeenCalledTimes(1);
    await store.loadAppointmentsOnEnter();
    expect(api['appointments']).toHaveBeenCalledTimes(2);
  });

  it('refetches on page entry when the date changed after the workspace loaded', async () => {
    await store.loadWorkspace();
    store.selectedDate = '2026-01-01';
    await store.loadAppointmentsOnEnter();
    expect(api['appointments']).toHaveBeenCalledTimes(2);
  });

  it('reloads only the edited reference list', async () => {
    await store.reloadRooms();
    expect(api['rooms']).toHaveBeenCalledTimes(1);
    expect(api['branches']).not.toHaveBeenCalled();
    expect(api['appointments']).not.toHaveBeenCalled();
  });

  it('logs Staff out when the trial expires and tells them who can renew', async () => {
    api['logout'] = vi.fn();
    store.isAuthenticated = true;
    store.email = 'staff@example.test';
    store.currentUserRole = 'Staff';
    const error = new HttpErrorResponse({
      status: 403,
      error: { code: 'subscription_inactive', error: 'ช่วงทดลองหมดอายุ' },
    });

    await store.run(async () => {
      throw error;
    });

    expect(api['logout']).toHaveBeenCalled();
    expect(store.isAuthenticated).toBe(false);
    // Staff can't renew; the server's "contact the platform admin" was the wrong advice for them.
    expect(store.errorMessage).toContain('เจ้าของร้านหรือผู้จัดการ');
  });

  it('keeps an Owner signed in on the renewal page when the plan lapses mid-session', async () => {
    api['logout'] = vi.fn();
    store.isAuthenticated = true;
    store.currentUserRole = 'Owner';
    const locked = vi.fn();
    store.locked.subscribe(locked);
    await store.run(async () => {
      throw new HttpErrorResponse({ status: 403, error: { code: 'subscription_inactive', error: 'ช่วงทดลองหมดอายุ' } });
    });
    expect(api['logout']).not.toHaveBeenCalled();
    expect(store.subscriptionLocked).toBe(true);
    expect(store.canView('pos')).toBe(false);
    expect(store.canView('settings')).toBe(true);
    expect(locked).toHaveBeenCalled();
  });

  it('warns only during the last days before the trial ends', () => {
    const now = new Date('2026-11-19T03:00:00Z');
    store.isTrial = true;
    store.subscriptionEndsAt = '2026-11-21T03:00:00Z';
    expect(store.subscriptionWarning(now)).toContain('ช่วงทดลองใช้จะหมดในอีก 2 วัน');

    store.subscriptionEndsAt = '2026-11-19T08:00:00Z';
    expect(store.subscriptionWarning(now)).toContain('อีก 5 ชั่วโมง');

    store.subscriptionEndsAt = '2026-12-19T03:00:00Z';
    expect(store.subscriptionWarning(now)).toBe('');

    store.subscriptionEndsAt = null;
    expect(store.subscriptionWarning(now)).toBe('');
  });

  it('shows an end at Bangkok midnight as the end of the previous day', () => {
    const now = new Date('2026-11-19T03:00:00Z');
    store.isTrial = false;
    // 2026-11-21 00:00 Bangkok = access through 20 Nov.
    store.subscriptionEndsAt = '2026-11-20T17:00:00Z';
    const warning = store.subscriptionWarning(now);
    expect(warning).toContain('สิ้นวันที่ 20 พ.ย.');
    expect(warning).not.toContain('00:00');
  });

  it('keeps Staff out of manager-only sections', () => {
    store.currentUserRole = 'Staff';
    expect(store.canView('pos')).toBe(true);
    expect(store.canView('finance')).toBe(false);
    expect(store.canView('users')).toBe(false);

    store.currentUserRole = 'Manager';
    expect(store.canView('finance')).toBe(true);
  });

  it('spans every branch zone for "all branches" and keeps each item on its own branch day', () => {
    store.branches = [
      { id: 'bkk', name: 'กรุงเทพ', address: null, timeZone: 'Asia/Bangkok', isActive: true },
      { id: 'utc', name: 'UTC', address: null, timeZone: 'UTC', isActive: true },
    ] as WorkspaceStore['branches'];
    store.selectedBranchId = 'bkk';
    store.selectedDate = '2026-11-19';

    expect(store.selectedDayRange('utc')).toEqual({ from: '2026-11-19T00:00:00.000Z', to: '2026-11-20T00:00:00.000Z' });
    expect(store.selectedDayRange(undefined)).toEqual({ from: '2026-11-18T17:00:00.000Z', to: '2026-11-20T00:00:00.000Z' });
    // 18 Nov 20:00 UTC is still the 18th at the UTC branch but already the 19th in Bangkok.
    expect(store.isOnSelectedDate('2026-11-18T20:00:00Z', 'utc')).toBe(false);
    expect(store.isOnSelectedDate('2026-11-18T20:00:00Z', 'bkk')).toBe(true);
  });

  it('loads plan limits with the workspace and reports each limit once it is reached', async () => {
    api['planLimits'] = vi.fn().mockResolvedValue(limits({ maxBranches: 1, branches: 1, maxUsers: 3, users: 2, maxBillsPerDay: 5, billsToday: 5 }));

    await store.loadWorkspace();

    expect(api['planLimits']).toHaveBeenCalledTimes(1);
    expect(store.branchLimitMessage).toContain('สูงสุด 1 สาขา');
    expect(store.userLimitMessage).toBe('');
    expect(store.billLimitMessage).toContain('สูงสุด 5 บิลต่อวัน');
  });

  it('treats a null limit as unlimited', async () => {
    api['planLimits'] = vi.fn().mockResolvedValue(limits({ branches: 99, users: 99, billsToday: 999 }));
    await store.reloadPlanLimits();

    expect([store.branchLimitMessage, store.userLimitMessage, store.billLimitMessage]).toEqual(['', '', '']);
    expect(planLimitReached(3, null)).toBe(false);
    expect(planLimitReached(2, 3)).toBe(false);
    expect(planLimitReached(3, 3)).toBe(true);
  });

  it('never blocks anything or fails the workspace when plan limits cannot be loaded', async () => {
    api['planLimits'] = vi.fn().mockRejectedValue(new HttpErrorResponse({ status: 500 }));

    const error = await store.run(() => store.loadWorkspace());

    expect(error).toBeNull();
    expect(store.workspaceLoaded).toBe(true);
    expect(store.planLimits).toBeNull();
    expect(store.branchLimitMessage).toBe('');
  });

  it('drops plan limits on logout', async () => {
    api['logout'] = vi.fn();
    api['planLimits'] = vi.fn().mockResolvedValue(limits({ maxUsers: 1, users: 1 }));
    await store.reloadPlanLimits();

    store.logout();

    expect(store.planLimits).toBeNull();
  });

  describe('session end', () => {
    const expired = () => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' });

    beforeEach(() => {
      api['logout'] = vi.fn();
    });

    it('keeps "session expired" when a second request of the same expiry also fails', async () => {
      store.isAuthenticated = true;
      await Promise.all([
        store.run(async () => { throw expired(); }),
        store.run(async () => { throw expired(); }),
      ]);
      expect(store.isAuthenticated).toBe(false);
      expect(store.errorMessage).toContain('เซสชันหมดอายุ');
      expect(store.errorMessage).not.toContain('ตรวจสอบอีเมลและรหัสผ่าน');
    });

    it('starts the next user on today\'s overview and tells the shell to clear the login form', () => {
      const ended = vi.fn();
      store.sessionEnded.subscribe(ended);
      store.activeSection = 'users';
      store.selectedDate = '2026-01-01';
      store.logout();
      expect(store.activeSection).toBe('overview');
      expect(store.selectedDate).not.toBe('2026-01-01');
      expect(ended).toHaveBeenCalledTimes(1);
    });

    it('does not refill the workspace when it finishes loading after logout', async () => {
      let resolveBranches!: (value: unknown) => void;
      api['branches'] = vi.fn().mockReturnValue(new Promise((resolve) => { resolveBranches = resolve; }));
      const loading = store.loadWorkspace();
      store.logout();
      resolveBranches([{ id: 'branch', name: 'สาขา', address: null, timeZone: 'Asia/Bangkok', isActive: true }]);
      await loading;
      expect(store.branches).toEqual([]);
      expect(store.workspaceLoaded).toBe(false);
    });

    it('says "too many attempts" in Thai for HTTP 429', async () => {
      await store.run(async () => { throw new HttpErrorResponse({ status: 429 }); });
      expect(store.errorMessage).toBe('ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่');
    });
  });

  it('does not mark the workspace loaded when appointments arrive after logout', async () => {
    api['logout'] = vi.fn();
    api['planLimits'] = vi.fn().mockResolvedValue(null);
    let resolveAppointments!: (value: unknown) => void;
    api['appointments'] = vi.fn().mockReturnValue(new Promise((resolve) => { resolveAppointments = resolve; }));
    const loading = store.loadWorkspace();
    await vi.waitFor(() => expect(api['appointments']).toHaveBeenCalled());
    store.logout();
    resolveAppointments([{ id: 'late' }]);
    await loading;
    expect(store.workspaceLoaded).toBe(false);
    expect(store.appointments).toEqual([]);
  });
});
