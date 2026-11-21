import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  Appointment,
  Branch,
  CurrentUser,
  Customer,
  CustomerMembership,
  CustomerPoints,
  CustomerSale,
  CustomerStats,
  CustomerType,
  DemoDataSeedResult,
  DemoDataStatus,
  FinancialDocument,
  FinancialDocumentStatus,
  FinancialDocumentType,
  MassageService,
  CommissionRule,
  CreateRenewalRequest,
  RenewalRequestInfo,
  PlanLimitsStatus,
  SubscriptionOverview,
  CommissionRuleRequest,
  MembershipTier,
  MembershipTierRequest,
  Reward,
  RewardRequest,
  Room,
  Sale,
  StaffMember,
  StaffSchedule,
  StaffScheduleException,
  TenantUser,
  TenantTaxSettings,
  WorkShift,
} from './models';
import { SiteInfo } from './shop-host';

@Injectable({ providedIn: 'root' })
export class MassageApi {
  // The API picks the shop from the host name (<slug>.<base domain>), and session storage is per host,
  // so a stored token always belongs to the shop this page was opened on.
  private readonly tokenKey = 'massage.accessToken';

  constructor(private readonly http: HttpClient) {}

  get hasSession(): boolean {
    return !!sessionStorage.getItem(this.tokenKey);
  }

  /** Which shop (if any) this host name belongs to. Needs no session. */
  site(): Promise<SiteInfo> {
    return firstValueFrom(this.http.get<SiteInfo>('/api/site'));
  }

  async login(email: string, password: string): Promise<void> {
    const response = await firstValueFrom(
      this.http.post<{ accessToken: string }>('/api/auth/login', { email, password }),
    );
    sessionStorage.setItem(this.tokenKey, response.accessToken);
  }

  /**
   * Changes the signed-in user's own password. The API signs out their other devices and returns a
   * fresh token for this one, so the session continues.
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const response = await firstValueFrom(
      this.http.post<{ accessToken: string }>('/api/auth/change-password', { currentPassword, newPassword }, this.options()),
    );
    sessionStorage.setItem(this.tokenKey, response.accessToken);
  }

  /** Exchanges the single-use code from signup (on the main domain) for a session on this shop's host. */
  async redeemHandoff(code: string): Promise<void> {
    const response = await firstValueFrom(
      this.http.post<{ accessToken: string }>('/api/auth/handoff', { code }),
    );
    sessionStorage.setItem(this.tokenKey, response.accessToken);
  }

  async trialSignup(value: {
    businessName: string;
    ownerName: string;
    email: string;
    phoneNumber: string;
    password: string;
  }): Promise<TrialSignupResult> {
    // The new shop is on another host, so the session is carried there by `handoffCode`, not stored here.
    return firstValueFrom(this.http.post<TrialSignupResult>('/api/signup', value));
  }

  logout(): void {
    sessionStorage.removeItem(this.tokenKey);
  }

  currentUser(): Promise<CurrentUser> {
    return firstValueFrom(this.http.get<CurrentUser>('/api/auth/me', this.options()));
  }

  users(): Promise<TenantUser[]> {
    return firstValueFrom(this.http.get<TenantUser[]>('/api/users', this.options()));
  }

  createUser(value: { email: string; password: string; role: 'Manager' | 'Staff' }): Promise<TenantUser> {
    return firstValueFrom(this.http.post<TenantUser>('/api/users', value, this.options()));
  }

  /** `accessToken` is set when users edited their own credentials; it replaces the token the edit revoked. */
  updateUser(id: string, value: { email: string; role: 'Owner' | 'Manager' | 'Staff'; password?: string }): Promise<TenantUser & { accessToken?: string | null }> {
    return firstValueFrom(this.http.put<TenantUser & { accessToken?: string | null }>(`/api/users/${id}`, value, this.options()));
  }

  replaceAccessToken(accessToken: string): void {
    sessionStorage.setItem(this.tokenKey, accessToken);
  }

  deleteUser(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/users/${id}`, this.options()));
  }

  setUserActive(id: string, isActive: boolean): Promise<void> {
    return firstValueFrom(this.http.patch<void>(`/api/users/${id}/active`, { isActive }, this.options()));
  }

  membershipTiers(): Promise<MembershipTier[]> {
    return firstValueFrom(this.http.get<MembershipTier[]>('/api/memberships/tiers', this.options()));
  }

  createMembershipTier(value: MembershipTierRequest): Promise<MembershipTier> {
    return firstValueFrom(this.http.post<MembershipTier>('/api/memberships/tiers', value, this.options()));
  }

  updateMembershipTier(id: string, value: MembershipTierRequest): Promise<MembershipTier> {
    return firstValueFrom(this.http.put<MembershipTier>(`/api/memberships/tiers/${id}`, value, this.options()));
  }

  /** Rewards; `customerId` adds why that customer can't redeem each one, `includeInactive` lists switched-off ones. */
  rewards(options: { includeInactive?: boolean; customerId?: string } = {}): Promise<Reward[]> {
    const params: Record<string, string> = {};
    if (options.includeInactive) params['includeInactive'] = 'true';
    if (options.customerId) params['customerId'] = options.customerId;
    return firstValueFrom(this.http.get<Reward[]>('/api/rewards', { ...this.options(), params }));
  }

  createReward(value: RewardRequest): Promise<Reward> {
    return firstValueFrom(this.http.post<Reward>('/api/rewards', value, this.options()));
  }

  updateReward(id: string, value: RewardRequest): Promise<Reward> {
    return firstValueFrom(this.http.put<Reward>(`/api/rewards/${id}`, value, this.options()));
  }

  deleteReward(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/rewards/${id}`, this.options()));
  }

  planLimits(): Promise<PlanLimitsStatus> {
    return firstValueFrom(this.http.get<PlanLimitsStatus>('/api/plan-limits', this.options()));
  }

  subscription(): Promise<SubscriptionOverview> {
    return firstValueFrom(this.http.get<SubscriptionOverview>('/api/subscription', this.options()));
  }

  /** Asks the platform admin to renew; the plan is extended only once they confirm the payment. */
  requestRenewal(value: CreateRenewalRequest): Promise<RenewalRequestInfo> {
    return firstValueFrom(this.http.post<RenewalRequestInfo>('/api/subscription/renewals', value, this.options()));
  }

  cancelRenewal(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/subscription/renewals/${id}`, this.options()));
  }

  /** Attaches or replaces the payment slip (JPG, PNG, WebP or PDF, up to 5 MB) of a pending request. */
  uploadRenewalSlip(id: string, file: File): Promise<RenewalRequestInfo> {
    const form = new FormData();
    form.append('file', file, file.name);
    return firstValueFrom(this.http.post<RenewalRequestInfo>(`/api/subscription/renewals/${id}/slip`, form, this.options()));
  }

  renewalSlip(id: string): Promise<Blob> {
    return firstValueFrom(this.http.get(`/api/subscription/renewals/${id}/slip`, { ...this.options(), responseType: 'blob' }));
  }

  commissionRules(): Promise<CommissionRule[]> {
    return firstValueFrom(this.http.get<CommissionRule[]>('/api/commission-rules', this.options()));
  }

  createCommissionRule(value: CommissionRuleRequest): Promise<CommissionRule> {
    return firstValueFrom(this.http.post<CommissionRule>('/api/commission-rules', value, this.options()));
  }

  updateCommissionRule(id: string, value: CommissionRuleRequest): Promise<CommissionRule> {
    return firstValueFrom(this.http.put<CommissionRule>(`/api/commission-rules/${id}`, value, this.options()));
  }

  deleteCommissionRule(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/commission-rules/${id}`, this.options()));
  }

  taxSettings(): Promise<TenantTaxSettings> {
    return firstValueFrom(this.http.get<TenantTaxSettings>('/api/tax-settings', this.options()));
  }

  updateTaxSettings(value: TenantTaxSettings): Promise<TenantTaxSettings> {
    return firstValueFrom(this.http.put<TenantTaxSettings>('/api/tax-settings', value, this.options()));
  }

  customerMemberships(): Promise<CustomerMembership[]> {
    return firstValueFrom(this.http.get<CustomerMembership[]>('/api/memberships', this.options()));
  }

  assignCustomerMembership(customerId: string, tierId: string): Promise<CustomerMembership> {
    return firstValueFrom(
      this.http.put<CustomerMembership>(`/api/memberships/customers/${customerId}`, { tierId }, this.options()),
    );
  }

  customerMembership(customerId: string): Promise<CustomerMembership> {
    return firstValueFrom(
      this.http.get<CustomerMembership>(`/api/memberships/customers/${customerId}`, this.options()),
    );
  }

  customerPoints(customerId: string): Promise<CustomerPoints> {
    return firstValueFrom(
      this.http.get<CustomerPoints>(`/api/memberships/customers/${customerId}/points`, this.options()),
    );
  }

  customerStats(): Promise<CustomerStats[]> {
    return firstValueFrom(this.http.get<CustomerStats[]>('/api/customers/stats', this.options()));
  }

  customerSales(customerId: string): Promise<CustomerSale[]> {
    return firstValueFrom(this.http.get<CustomerSale[]>(`/api/customers/${customerId}/sales`, this.options()));
  }

  branches(): Promise<Branch[]> { return firstValueFrom(this.http.get<Branch[]>('/api/branches', this.options())); }
  services(): Promise<MassageService[]> { return firstValueFrom(this.http.get<MassageService[]>('/api/services', this.options())); }
  staff(): Promise<StaffMember[]> { return firstValueFrom(this.http.get<StaffMember[]>('/api/staff', this.options())); }
  rooms(): Promise<Room[]> { return firstValueFrom(this.http.get<Room[]>('/api/rooms', this.options())); }
  customers(search?: string): Promise<Customer[]> {
    return firstValueFrom(this.http.get<Customer[]>('/api/customers', {
      ...this.options(),
      ...(search ? { params: { search } } : {}),
    }));
  }
  appointments(from: string, to: string, branchId?: string): Promise<Appointment[]> {
    return firstValueFrom(this.http.get<Appointment[]>('/api/appointments', {
      ...this.options(),
      params: { from, to, ...(branchId ? { branchId } : {}) },
    }));
  }
  /** Voids a paid sale: cancels its documents, reverses its points and frees its appointment. */
  voidSale(id: string, reason: string): Promise<Sale> {
    return firstValueFrom(this.http.post<Sale>(`/api/sales/${id}/void`, { reason }, this.options()));
  }

  sales(from: string, to: string, branchId?: string): Promise<Sale[]> {
    return firstValueFrom(this.http.get<Sale[]>('/api/sales', {
      ...this.options(),
      params: { from, to, ...(branchId ? { branchId } : {}) },
    }));
  }

  financialDocuments(
    from: string,
    to: string,
    filters: {
      branchId?: string;
      type?: FinancialDocumentType;
      status?: FinancialDocumentStatus;
      search?: string;
    } = {},
  ): Promise<FinancialDocument[]> {
    return firstValueFrom(this.http.get<FinancialDocument[]>('/api/finance/documents', {
      ...this.options(),
      params: {
        from,
        to,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
        ...(filters.type ? { type: filters.type } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.search ? { search: filters.search } : {}),
      },
    }));
  }

  issueFinancialDocument(
    saleId: string,
    value: {
      documentType: Extract<FinancialDocumentType, 'TaxInvoice' | 'ReceiptTaxInvoice'>;
      buyerType: 'Individual' | 'Juristic';
      buyerName: string;
      buyerTaxId: string;
      buyerAddress: string;
      buyerBranchCode: string;
    },
  ): Promise<FinancialDocument> {
    return firstValueFrom(
      this.http.post<FinancialDocument>(`/api/finance/sales/${saleId}/documents`, value, this.options()),
    );
  }

  cancelFinancialDocument(id: string, reason: string): Promise<FinancialDocument> {
    return firstValueFrom(
      this.http.post<FinancialDocument>(`/api/finance/documents/${id}/cancel`, { reason }, this.options()),
    );
  }

  reissueFinancialDocument(
    id: string,
    value: {
      reason: string;
      buyerType?: 'Individual' | 'Juristic';
      buyerName?: string;
      buyerTaxId?: string;
      buyerAddress?: string;
      buyerBranchCode?: string;
    },
  ): Promise<FinancialDocument> {
    return firstValueFrom(
      this.http.post<FinancialDocument>(`/api/finance/documents/${id}/reissue`, value, this.options()),
    );
  }

  createSale(value: {
    branchId: string;
    customerId: string | null;
    staffId: string | null;
    roomId: string | null;
    paymentMethod: Sale['paymentMethod'];
    items: { serviceId: string; quantity: number }[];
    appointmentId?: string;
    redeemPoints?: number;
    rewardId?: string;
  }): Promise<Sale> {
    return firstValueFrom(this.http.post<Sale>('/api/sales', value, this.options()));
  }

  demoDataStatus(): Promise<DemoDataStatus> {
    return firstValueFrom(this.http.get<DemoDataStatus>('/api/demo-data/status', this.options()));
  }

  seedDemoData(): Promise<DemoDataSeedResult> {
    return firstValueFrom(this.http.post<DemoDataSeedResult>('/api/demo-data', {}, this.options()));
  }

  createBranch(value: { name: string; address: string; timeZone: string }): Promise<Branch> {
    return firstValueFrom(this.http.post<Branch>('/api/branches', value, this.options()));
  }

  updateBranch(id: string, value: { name: string; address: string; timeZone: string }): Promise<Branch> {
    return firstValueFrom(this.http.put<Branch>(`/api/branches/${id}`, value, this.options()));
  }

  deleteBranch(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/branches/${id}`, this.options()));
  }

  /** Closes or reopens a branch; refused for the last active one, one with open bookings, or past the plan limit. */
  async setBranchActive(id: string, isActive: boolean): Promise<void> {
    await firstValueFrom(this.http.patch(`/api/branches/${id}/active`, { isActive }, this.options()));
  }

  createService(value: { name: string; durationMinutes: number; price: number }): Promise<MassageService> {
    return firstValueFrom(this.http.post<MassageService>('/api/services', value, this.options()));
  }

  updateService(id: string, value: { name: string; durationMinutes: number; price: number }): Promise<MassageService> {
    return firstValueFrom(this.http.put<MassageService>(`/api/services/${id}`, value, this.options()));
  }

  deleteService(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/services/${id}`, this.options()));
  }

  /** Retires or brings back a service; retiring is refused while open bookings use it. */
  async setServiceActive(id: string, isActive: boolean): Promise<void> {
    await firstValueFrom(this.http.patch(`/api/services/${id}/active`, { isActive }, this.options()));
  }

  createStaff(value: { branchId: string; name: string; email: string }): Promise<StaffMember> {
    return firstValueFrom(this.http.post<StaffMember>('/api/staff', value, this.options()));
  }

  updateStaff(id: string, value: { branchId: string; name: string; email: string }): Promise<StaffMember> {
    return firstValueFrom(this.http.put<StaffMember>(`/api/staff/${id}`, value, this.options()));
  }

  deactivateStaff(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/staff/${id}`, this.options()));
  }

  setStaffActive(id: string, isActive: boolean): Promise<void> {
    return firstValueFrom(this.http.patch<void>(`/api/staff/${id}/active`, { isActive }, this.options()));
  }

  createRoom(value: { branchId: string; name: string }): Promise<Room> {
    return firstValueFrom(this.http.post<Room>('/api/rooms', value, this.options()));
  }

  updateRoom(id: string, value: { branchId: string; name: string }): Promise<Room> {
    return firstValueFrom(this.http.put<Room>(`/api/rooms/${id}`, value, this.options()));
  }

  deactivateRoom(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/rooms/${id}`, this.options()));
  }

  createCustomer(value: { name: string; email: string; phone: string; notes: string; type: CustomerType }): Promise<Customer> {
    return firstValueFrom(this.http.post<Customer>('/api/customers', value, this.options()));
  }

  updateCustomer(id: string, value: { name: string; email: string; phone: string; notes: string; type: CustomerType }): Promise<Customer> {
    return firstValueFrom(this.http.put<Customer>(`/api/customers/${id}`, value, this.options()));
  }

  deleteCustomer(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/customers/${id}`, this.options()));
  }

  createAppointment(value: {
    branchId: string;
    serviceId: string;
    staffId: string;
    customerId: string;
    roomId: string;
    startsAt: string;
    notes: string;
  }): Promise<Appointment> {
    return firstValueFrom(this.http.post<Appointment>('/api/appointments', value, this.options()));
  }

  updateAppointment(id: string, value: {
    branchId: string;
    serviceId: string;
    staffId: string;
    customerId: string;
    roomId: string;
    startsAt: string;
    notes: string;
  }): Promise<Appointment> {
    return firstValueFrom(this.http.put<Appointment>(`/api/appointments/${id}`, value, this.options()));
  }

  setAppointmentStatus(id: string, status: Appointment['status']): Promise<Appointment> {
    return firstValueFrom(this.http.patch<Appointment>(`/api/appointments/${id}/status`, { status }, this.options()));
  }

  staffSchedule(staffId: string): Promise<StaffSchedule> {
    return firstValueFrom(this.http.get<StaffSchedule>(`/api/staff/${staffId}/schedule`, this.options()));
  }

  saveStaffSchedule(staffId: string, schedule: StaffSchedule): Promise<StaffSchedule> {
    return firstValueFrom(this.http.put<StaffSchedule>(`/api/staff/${staffId}/schedule`, schedule, this.options()));
  }

  staffScheduleExceptions(staffId: string): Promise<StaffScheduleException[]> {
    return firstValueFrom(this.http.get<StaffScheduleException[]>(`/api/staff/${staffId}/schedule/exceptions`, this.options()));
  }

  createStaffScheduleException(
    staffId: string,
    exception: { date: string; isDayOff: boolean; shifts: WorkShift[] },
  ): Promise<StaffScheduleException> {
    return firstValueFrom(this.http.post<StaffScheduleException>(`/api/staff/${staffId}/schedule/exceptions`, exception, this.options()));
  }

  deleteStaffScheduleException(staffId: string, exceptionId: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/staff/${staffId}/schedule/exceptions/${exceptionId}`, this.options()));
  }

  private options(): { headers: HttpHeaders } {
    const token = sessionStorage.getItem(this.tokenKey);
    if (!token) {
      throw new Error('กรุณาเข้าสู่ระบบร้านก่อนใช้งาน');
    }
    return {
      headers: new HttpHeaders({ Authorization: `Bearer ${token}` }),
    };
  }
}

export interface TrialSignupResult {
  businessName: string;
  tenantSlug: string;
  ownerEmail: string;
  /** Single-use, short-lived code to sign in on the new shop's subdomain. */
  handoffCode: string;
  trialEndsAt: string | null;
}
