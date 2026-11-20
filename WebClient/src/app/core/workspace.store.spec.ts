import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { MassageApi } from './massage-api';
import { WorkspaceStore } from './workspace.store';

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

  it('clears the shop session when the trial expires', async () => {
    api['logout'] = vi.fn();
    store.isAuthenticated = true;
    store.email = 'owner@example.test';
    const error = new HttpErrorResponse({
      status: 403,
      error: { code: 'subscription_inactive', error: 'ช่วงทดลองหมดอายุ' },
    });

    await store.run(async () => {
      throw error;
    });

    expect(api['logout']).toHaveBeenCalled();
    expect(store.isAuthenticated).toBe(false);
    expect(store.errorMessage).toContain('ช่วงทดลองหมดอายุ');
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
});
