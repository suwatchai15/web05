import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectorRef, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { bangkokEndDate, hasEnded } from '../bangkok-date';
import { PlatformApi } from './platform-api';
import { PlatformPlan, Tenant } from '../models/platform.models';

/**
 * State shared by the shell and every page: the admin session, the tenant and plan catalog,
 * and the busy/error state that `run` drives.
 */
@Injectable({ providedIn: 'root' })
export class AdminStore {
  private readonly api = inject(PlatformApi);
  private readonly router = inject(Router);
  private pending = 0;
  private catalog: Promise<void> | null = null;
  private view: ChangeDetectorRef | null = null;

  isAuthenticated = this.api.hasSession;
  errorMessage = '';
  tenants: Tenant[] = [];
  plans: PlatformPlan[] = [];
  /** Renewal requests waiting for the admin; shown on the sidebar and dashboard. */
  pendingRenewals = 0;
  /** True once tenants and plans have arrived, so pages can tell "not loaded yet" from "not found". */
  catalogLoaded = false;

  get busy(): boolean {
    return this.pending > 0;
  }

  get activePlans(): PlatformPlan[] {
    return this.plans.filter((plan) => plan.isActive);
  }

  get activeTenants(): Tenant[] {
    return this.tenants.filter((tenant) => tenant.isActive);
  }

  get activeTenantCount(): number {
    return this.activeTenants.length;
  }

  get suspendedTenantCount(): number {
    return this.tenants.length - this.activeTenantCount;
  }

  get todayLabel(): string {
    return new Intl.DateTimeFormat('th-TH', {
      day: 'numeric',
      month: 'long',
      weekday: 'long',
      year: 'numeric',
    }).format(new Date());
  }

  /** There is no zone.js: the shell registers its view so `run` can re-render it when async work settles. */
  connectView(view: ChangeDetectorRef): void {
    this.view = view;
  }

  async login(username: string, password: string): Promise<void> {
    await this.run(async () => {
      await this.api.login(username, password);
      this.isAuthenticated = true;
      await this.loadCatalog();
    });
  }

  /** Loads tenants and plans once per session; pages that need them await the same request. */
  loadCatalog(): Promise<void> {
    this.catalog ??= Promise.all([this.api.tenants(), this.api.plans()]).then(
      ([tenants, plans]) => {
        this.tenants = tenants;
        this.plans = plans;
        this.catalogLoaded = true;
      },
      (error: unknown) => {
        this.catalog = null;
        throw error;
      },
    );
    return this.catalog;
  }

  async reloadTenants(): Promise<void> {
    this.tenants = await this.api.tenants();
  }

  async reloadPlans(): Promise<void> {
    this.plans = await this.api.plans();
  }

  async reloadPendingRenewals(): Promise<void> {
    this.pendingRenewals = (await this.api.renewals('Pending')).length;
  }

  /** Suspends or re-enables a shop after the admin confirms; a suspended shop can't sign in or be managed. */
  async toggleTenantActive(tenant: Tenant): Promise<void> {
    const action = tenant.isActive ? 'ระงับ' : 'เปิดใช้งาน';
    if (!confirm(`${action}ร้าน “${tenant.name}”?`)) return;
    await this.run(async () => {
      await this.api.setTenantActive(tenant.id, !tenant.isActive);
      await this.reloadTenants();
    });
  }

  logout(): void {
    this.api.logout();
    this.isAuthenticated = false;
    this.catalog = null;
    this.catalogLoaded = false;
    this.pendingRenewals = 0;
    this.tenants = [];
    this.plans = [];
    this.errorMessage = '';
  }

  /** Plan summary for tenant tables; a shop without a subscription has no limits, so it is flagged. */
  tenantPlanLabel(tenant: Tenant): string {
    if (!tenant.planName) return 'ไม่มีแพ็กเกจ';
    if (tenant.subscriptionStatus === 'Cancelled') return `${tenant.planName} · ยกเลิกแล้ว`;
    if (hasEnded(tenant.subscriptionEndsAt)) return `${tenant.planName} · หมดอายุ ${bangkokEndDate(tenant.subscriptionEndsAt!)}`;
    return tenant.subscriptionEndsAt
      ? `${tenant.planName} · ถึง ${bangkokEndDate(tenant.subscriptionEndsAt)}`
      : `${tenant.planName} · ไม่มีวันหมดอายุ`;
  }

  /** Resolves true when the action succeeded, so a modal can close only after a successful save. */
  async run(action: () => Promise<void>): Promise<boolean> {
    this.pending++;
    this.errorMessage = '';
    try {
      await action();
      return true;
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401 && this.isAuthenticated) {
        // The admin token expired (or was rejected) mid-session: send the admin back to the login form.
        const returnUrl = this.router.url;
        this.logout();
        this.errorMessage = 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
        void this.router.navigate(['/login'], { queryParams: { returnUrl } });
      } else if (error instanceof HttpErrorResponse && error.status === 400) {
        // The toast interceptor already shows validation errors.
        this.errorMessage = '';
      } else {
        this.errorMessage = errorText(error);
      }
      return false;
    } finally {
      this.pending--;
      this.view?.markForCheck();
    }
  }
}

function errorText(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const message = typeof error.error?.error === 'string' ? error.error.error : '';
    if (message) return message;
    if (error.status === 0) return 'เชื่อมต่อ API ไม่ได้ ตรวจสอบว่า API ทำงานอยู่ที่พอร์ต 5080';
    if (error.status === 401) return 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบชื่อผู้ใช้และรหัสผ่าน';
    if (error.status === 409) return 'มีรหัสร้านนี้ในระบบแล้ว กรุณาใช้รหัสร้านอื่น';
    if (error.status === 429) return 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
    return `คำขอไม่สำเร็จ (HTTP ${error.status})`;
  }
  return error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
}
