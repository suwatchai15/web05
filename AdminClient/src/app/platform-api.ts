import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  /** Null when the shop has never been given a subscription. */
  planName?: string | null;
  subscriptionStatus?: 'Active' | 'Cancelled' | null;
  subscriptionStartsAt?: string | null;
  subscriptionEndsAt?: string | null;
}

export interface PlatformPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  monthlyPrice: number;
  isActive: boolean;
}

export interface TenantSubscription {
  tenantId: string;
  planId: string;
  planCode: string;
  planName: string;
  monthlyPrice: number;
  startsAt: string;
  endsAt: string | null;
  status: 'Active' | 'Cancelled';
}

export interface PlatformTenantUser {
  id: string;
  email: string;
  role: 'Owner' | 'Manager' | 'Staff';
  isActive: boolean;
  fullName: string | null;
  phoneNumber: string | null;
}

export interface PlatformMembershipTier {
  id: string;
  name: string;
  pointsPer100Baht: number;
  bahtPerPoint: number;
  isActive: boolean;
}

export interface CommissionOption {
  id: string;
  name: string;
  /** Set on staff options: the branch the staff member works at. */
  branchId?: string | null;
}

export interface PlatformCommissionOptions {
  branches: CommissionOption[];
  services: CommissionOption[];
  staff: CommissionOption[];
}

export interface PlatformCommissionRule {
  id: string;
  name: string;
  branchId: string | null;
  serviceId: string | null;
  staffId: string | null;
  calculationType: 'Percent' | 'Fixed';
  value: number;
  priority: number;
  isActive: boolean;
}

@Injectable({ providedIn: 'root' })
export class PlatformApi {
  private readonly tokenKey = 'massage.platformAccessToken';

  constructor(private readonly http: HttpClient) {}

  get hasSession(): boolean {
    return !!sessionStorage.getItem(this.tokenKey);
  }

  async login(username: string, password: string): Promise<void> {
    const response = await firstValueFrom(
      this.http.post<{ accessToken: string }>('/api/platform/auth/login', { username, password }),
    );
    sessionStorage.setItem(this.tokenKey, response.accessToken);
  }

  logout(): void {
    sessionStorage.removeItem(this.tokenKey);
  }

  tenants(): Promise<Tenant[]> {
    return firstValueFrom(this.http.get<Tenant[]>('/api/platform/tenants', this.options()));
  }

  setTenantActive(tenantId: string, isActive: boolean): Promise<Tenant> {
    return firstValueFrom(
      this.http.patch<Tenant>(`/api/platform/tenants/${tenantId}/active`, { isActive }, this.options()),
    );
  }

  createTenant(value: {
    name: string;
    slug: string;
    ownerEmail: string;
    ownerPassword: string;
    planId: string;
    startsAt: string;
    endsAt: string | null;
  }): Promise<Tenant> {
    return firstValueFrom(this.http.post<Tenant>('/api/platform/tenants', value, this.options()));
  }

  plans(): Promise<PlatformPlan[]> {
    return firstValueFrom(this.http.get<PlatformPlan[]>('/api/platform/plans', this.options()));
  }

  createPlan(value: Omit<PlatformPlan, 'id'>): Promise<PlatformPlan> {
    return firstValueFrom(this.http.post<PlatformPlan>('/api/platform/plans', value, this.options()));
  }

  updatePlan(id: string, value: Omit<PlatformPlan, 'id'>): Promise<PlatformPlan> {
    return firstValueFrom(this.http.put<PlatformPlan>(`/api/platform/plans/${id}`, value, this.options()));
  }

  subscription(tenantId: string): Promise<TenantSubscription> {
    return firstValueFrom(
      this.http.get<TenantSubscription>(`/api/platform/tenants/${tenantId}/subscription`, this.options()),
    );
  }

  assignSubscription(
    tenantId: string,
    value: { planId: string; startsAt: string; endsAt: string | null; status: 'Active' | 'Cancelled' },
  ): Promise<TenantSubscription> {
    return firstValueFrom(
      this.http.put<TenantSubscription>(`/api/platform/tenants/${tenantId}/subscription`, value, this.options()),
    );
  }

  tenantUsers(tenantId: string): Promise<PlatformTenantUser[]> {
    return firstValueFrom(
      this.http.get<PlatformTenantUser[]>(`/api/platform/tenants/${tenantId}/users`, this.options()),
    );
  }

  createTenantUser(tenantId: string, value: { email: string; password: string; role: 'Manager' | 'Staff' }): Promise<PlatformTenantUser> {
    return firstValueFrom(
      this.http.post<PlatformTenantUser>(`/api/platform/tenants/${tenantId}/users`, value, this.options()),
    );
  }

  updateTenantUser(
    tenantId: string,
    userId: string,
    value: { email: string; role: PlatformTenantUser['role']; password?: string },
  ): Promise<PlatformTenantUser> {
    return firstValueFrom(
      this.http.put<PlatformTenantUser>(`/api/platform/tenants/${tenantId}/users/${userId}`, value, this.options()),
    );
  }

  setTenantUserActive(tenantId: string, userId: string, isActive: boolean): Promise<void> {
    return firstValueFrom(
      this.http.patch<void>(`/api/platform/tenants/${tenantId}/users/${userId}/active`, { isActive }, this.options()),
    );
  }

  membershipTiers(tenantId: string): Promise<PlatformMembershipTier[]> {
    return firstValueFrom(
      this.http.get<PlatformMembershipTier[]>(`/api/platform/tenants/${tenantId}/membership-tiers`, this.options()),
    );
  }

  createMembershipTier(
    tenantId: string,
    value: Omit<PlatformMembershipTier, 'id'>,
  ): Promise<PlatformMembershipTier> {
    return firstValueFrom(
      this.http.post<PlatformMembershipTier>(`/api/platform/tenants/${tenantId}/membership-tiers`, value, this.options()),
    );
  }

  updateMembershipTier(
    tenantId: string,
    tierId: string,
    value: Omit<PlatformMembershipTier, 'id'>,
  ): Promise<PlatformMembershipTier> {
    return firstValueFrom(
      this.http.put<PlatformMembershipTier>(
        `/api/platform/tenants/${tenantId}/membership-tiers/${tierId}`, value, this.options(),
      ),
    );
  }

  commissionOptions(tenantId: string): Promise<PlatformCommissionOptions> {
    return firstValueFrom(
      this.http.get<PlatformCommissionOptions>(`/api/platform/tenants/${tenantId}/commission-options`, this.options()),
    );
  }

  commissionRules(tenantId: string): Promise<PlatformCommissionRule[]> {
    return firstValueFrom(
      this.http.get<PlatformCommissionRule[]>(`/api/platform/tenants/${tenantId}/commission-rules`, this.options()),
    );
  }

  createCommissionRule(
    tenantId: string,
    value: Omit<PlatformCommissionRule, 'id'>,
  ): Promise<PlatformCommissionRule> {
    return firstValueFrom(
      this.http.post<PlatformCommissionRule>(`/api/platform/tenants/${tenantId}/commission-rules`, value, this.options()),
    );
  }

  updateCommissionRule(
    tenantId: string,
    ruleId: string,
    value: Omit<PlatformCommissionRule, 'id'>,
  ): Promise<PlatformCommissionRule> {
    return firstValueFrom(
      this.http.put<PlatformCommissionRule>(
        `/api/platform/tenants/${tenantId}/commission-rules/${ruleId}`, value, this.options(),
      ),
    );
  }

  deleteCommissionRule(tenantId: string, ruleId: string): Promise<void> {
    return firstValueFrom(
      this.http.delete<void>(`/api/platform/tenants/${tenantId}/commission-rules/${ruleId}`, this.options()),
    );
  }

  private options(): { headers: HttpHeaders } {
    const token = sessionStorage.getItem(this.tokenKey);
    if (!token) throw new Error('กรุณาเข้าสู่ระบบผู้ดูแลแพลตฟอร์มก่อน');
    return { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) };
  }
}
