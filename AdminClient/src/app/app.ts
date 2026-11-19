import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  PlatformApi,
  PlatformCommissionOptions,
  PlatformCommissionRule,
  PlatformMembershipTier,
  PlatformPlan,
  PlatformTenantUser,
  Tenant,
} from './platform-api';
import { ToastService } from './toast';

type AdminView =
  | 'dashboard'
  | 'organizations'
  | 'users'
  | 'roles'
  | 'permissions'
  | 'servicePricing'
  | 'packages'
  | 'memberships'
  | 'commissionRules';

const featureViews: Record<
  Exclude<AdminView, 'dashboard' | 'organizations'>,
  { group: string; title: string; description: string }
> = {
  users: {
    group: 'Users & Access',
    title: 'Users',
    description: 'จัดการบัญชี Owner, Manager และ Staff ภายในร้านสมาชิก',
  },
  roles: {
    group: 'Users & Access',
    title: 'Roles',
    description: 'ใช้บทบาทมาตรฐาน Owner, Manager และ Staff',
  },
  permissions: {
    group: 'Users & Access',
    title: 'Permissions',
    description: 'ดูขอบเขตสิทธิ์ที่ API บังคับใช้สำหรับแต่ละบทบาท',
  },
  servicePricing: {
    group: 'Pricing & Packages',
    title: 'Service Pricing',
    description: 'จัดการแพ็กเกจ subscription และกำหนดแผนให้ร้านสมาชิก',
  },
  packages: {
    group: 'Pricing & Packages',
    title: 'Packages',
    description: 'จัดการแค็ตตาล็อกแพ็กเกจ subscription ของแพลตฟอร์ม',
  },
  memberships: {
    group: 'Pricing & Packages',
    title: 'Memberships',
    description: 'จัดการระดับสมาชิกและสิทธิประโยชน์ของลูกค้า',
  },
  commissionRules: {
    group: 'Pricing & Packages',
    title: 'Commission Rules',
    description: 'กำหนดค่าคอมมิชชันตามร้าน สาขา บริการ และพนักงาน',
  },
};

@Component({
  imports: [DecimalPipe, FormsModule],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App implements OnInit {
  protected activeView: AdminView = 'dashboard';
  protected usersAccessExpanded = false;
  protected pricingExpanded = false;
  protected isAuthenticated = false;
  protected busy = false;
  protected errorMessage = '';
  protected tenants: Tenant[] = [];
  protected plans: PlatformPlan[] = [];
  protected tenantUsers: PlatformTenantUser[] = [];
  protected membershipTiers: PlatformMembershipTier[] = [];
  protected commissionOptions: PlatformCommissionOptions = { branches: [], services: [], staff: [] };
  protected commissionRules: PlatformCommissionRule[] = [];
  protected planForm = { code: '', name: '', description: '', monthlyPrice: 0, isActive: true };
  protected editingPlanId = '';
  protected selectedUserTenantId = '';
  protected editingTenantUserId = '';
  protected tenantUserForm = { email: '', password: '', role: 'Staff' as PlatformTenantUser['role'] };
  protected subscriptionTenantId = '';
  /** Tenant whose subscription the form currently holds; saving is blocked until it matches the selection. */
  protected subscriptionLoadedFor = '';
  /** The loaded subscription's dates as shown in the form, with the exact instants they came from. */
  private loadedSubscriptionDates: { startsAt: string; endsAt: string; startsAtInstant: string; endsAtInstant: string | null } | null = null;
  protected subscriptionForm = { planId: '', startsAt: this.todayInput(), endsAt: '', status: 'Active' as 'Active' | 'Cancelled' };
  protected selectedMembershipTenantId = '';
  protected editingMembershipTierId = '';
  protected membershipTierForm = { name: '', pointsPer100Baht: 1, bahtPerPoint: 1, isActive: true };
  protected selectedCommissionTenantId = '';
  protected editingCommissionRuleId = '';
  protected commissionRuleForm = {
    name: '',
    branchId: '',
    serviceId: '',
    staffId: '',
    calculationType: 'Percent' as 'Percent' | 'Fixed',
    value: 0,
    priority: 0,
    isActive: true,
  };
  protected tenantSearch = '';
  protected tenantFilter: 'all' | 'active' | 'suspended' = 'all';
  protected loginForm = { username: '', password: '' };
  protected tenantForm = this.emptyTenantForm();

  constructor(
    private readonly api: PlatformApi,
    protected readonly toast: ToastService,
  ) {}

  protected get activeFeature(): { group: string; title: string; description: string } | null {
    return this.activeView === 'dashboard' || this.activeView === 'organizations'
      ? null
      : featureViews[this.activeView];
  }

  protected selectView(view: AdminView): void {
    this.activeView = view;
    this.errorMessage = '';
    this.usersAccessExpanded = view === 'users' || view === 'roles' || view === 'permissions';
    this.pricingExpanded =
      view === 'servicePricing' ||
      view === 'packages' ||
      view === 'memberships' ||
      view === 'commissionRules';
    if (view === 'servicePricing' || view === 'packages') void this.loadPlans();
    // Re-read on entry so the list reflects changes made since the view was last open.
    if (view === 'users') void this.selectUserTenant();
    if (view === 'memberships') void this.selectMembershipTenant();
    if (view === 'commissionRules') void this.selectCommissionTenant();
  }

  protected get todayLabel(): string {
    return new Intl.DateTimeFormat('th-TH', {
      day: 'numeric',
      month: 'long',
      weekday: 'long',
      year: 'numeric',
    }).format(new Date());
  }

  protected get activeTenantCount(): number {
    return this.tenants.filter((tenant) => tenant.isActive).length;
  }

  protected get suspendedTenantCount(): number {
    return this.tenants.length - this.activeTenantCount;
  }

  protected get filteredTenants(): Tenant[] {
    const query = this.tenantSearch.trim().toLocaleLowerCase();
    return this.tenants.filter((tenant) => {
      const matchesStatus =
        this.tenantFilter === 'all' ||
        (this.tenantFilter === 'active' && tenant.isActive) ||
        (this.tenantFilter === 'suspended' && !tenant.isActive);
      const matchesSearch =
        !query ||
        tenant.name.toLocaleLowerCase().includes(query) ||
        tenant.slug.toLocaleLowerCase().includes(query);
      return matchesStatus && matchesSearch;
    });
  }

  async ngOnInit(): Promise<void> {
    if (this.api.hasSession) {
      this.isAuthenticated = true;
      await this.run(() => this.loadTenantsAndPlans());
    }
  }

  protected async login(): Promise<void> {
    await this.run(async () => {
      await this.api.login(this.loginForm.username, this.loginForm.password);
      this.isAuthenticated = true;
      await this.loadTenantsAndPlans();
    });
  }

  protected get activePlans(): PlatformPlan[] {
    return this.plans.filter((plan) => plan.isActive);
  }

  /** Plan summary for the tenant list; a shop without a subscription has no limits, so it is flagged. */
  protected tenantPlanLabel(tenant: Tenant): string {
    if (!tenant.planName) return 'ไม่มีแพ็กเกจ';
    if (tenant.subscriptionStatus === 'Cancelled') return `${tenant.planName} · ยกเลิกแล้ว`;
    return tenant.subscriptionEndsAt
      ? `${tenant.planName} · ถึง ${bangkokEndDate(tenant.subscriptionEndsAt)}`
      : `${tenant.planName} · ไม่มีวันหมดอายุ`;
  }

  protected async createTenant(): Promise<void> {
    if (!this.tenantForm.planId) {
      this.errorMessage = 'กรุณาเลือกแพ็กเกจของร้าน';
      return;
    }
    await this.run(async () => {
      await this.api.createTenant({
        name: this.tenantForm.name,
        slug: this.tenantForm.slug.trim().toLowerCase(),
        ownerEmail: this.tenantForm.ownerEmail.trim().toLowerCase(),
        ownerPassword: this.tenantForm.ownerPassword,
        planId: this.tenantForm.planId,
        startsAt: bangkokMidnight(this.tenantForm.startsAt),
        endsAt: this.tenantForm.endsAt ? bangkokEndOfDay(this.tenantForm.endsAt) : null,
      });
      this.tenantForm = this.emptyTenantForm();
      this.tenants = await this.api.tenants();
    });
  }

  private async loadTenantsAndPlans(): Promise<void> {
    [this.tenants, this.plans] = await Promise.all([this.api.tenants(), this.api.plans()]);
    if (!this.tenantForm.planId) this.tenantForm.planId = this.activePlans[0]?.id ?? '';
  }

  private emptyTenantForm() {
    return {
      name: '', slug: '', ownerEmail: '', ownerPassword: '',
      planId: this.plans?.find((plan) => plan.isActive)?.id ?? '',
      startsAt: this.todayInput(),
      endsAt: '',
    };
  }

  protected editPlan(plan: PlatformPlan): void {
    this.editingPlanId = plan.id;
    this.planForm = {
      code: plan.code,
      name: plan.name,
      description: plan.description ?? '',
      monthlyPrice: plan.monthlyPrice,
      isActive: plan.isActive,
    };
  }

  protected resetPlanForm(): void {
    this.editingPlanId = '';
    this.planForm = { code: '', name: '', description: '', monthlyPrice: 0, isActive: true };
  }

  protected async savePlan(): Promise<void> {
    await this.run(async () => {
      const value = { ...this.planForm, code: this.planForm.code.trim().toUpperCase(), name: this.planForm.name.trim() };
      if (this.editingPlanId) await this.api.updatePlan(this.editingPlanId, value);
      else await this.api.createPlan(value);
      this.resetPlanForm();
      this.plans = await this.api.plans();
    });
  }

  protected async selectUserTenant(): Promise<void> {
    this.tenantUsers = [];
    this.resetTenantUserForm();
    if (!this.selectedUserTenantId) return;
    const tenantId = this.selectedUserTenantId;
    await this.run(async () => {
      const users = await this.api.tenantUsers(tenantId);
      // Drop a late response for a tenant the admin has already switched away from.
      if (this.selectedUserTenantId === tenantId) this.tenantUsers = users;
    });
  }

  protected editTenantUser(user: PlatformTenantUser): void {
    this.editingTenantUserId = user.id;
    this.tenantUserForm = { email: user.email, password: '', role: user.role };
  }

  protected resetTenantUserForm(): void {
    this.editingTenantUserId = '';
    this.tenantUserForm = { email: '', password: '', role: 'Staff' };
  }

  protected async saveTenantUser(): Promise<void> {
    if (!this.selectedUserTenantId) return;
    await this.run(async () => {
      const email = this.tenantUserForm.email.trim().toLowerCase();
      if (this.editingTenantUserId) {
        await this.api.updateTenantUser(this.selectedUserTenantId, this.editingTenantUserId, {
          email,
          role: this.tenantUserForm.role,
          ...(this.tenantUserForm.password ? { password: this.tenantUserForm.password } : {}),
        });
      } else {
        await this.api.createTenantUser(this.selectedUserTenantId, {
          email,
          password: this.tenantUserForm.password,
          role: this.tenantUserForm.role === 'Manager' ? 'Manager' : 'Staff',
        });
      }
      this.tenantUsers = await this.api.tenantUsers(this.selectedUserTenantId);
      this.resetTenantUserForm();
    });
  }

  protected async toggleTenantUser(user: PlatformTenantUser): Promise<void> {
    await this.run(async () => {
      await this.api.setTenantUserActive(this.selectedUserTenantId, user.id, !user.isActive);
      this.tenantUsers = await this.api.tenantUsers(this.selectedUserTenantId);
    });
  }

  protected async selectMembershipTenant(): Promise<void> {
    this.membershipTiers = [];
    this.resetMembershipTierForm();
    if (!this.selectedMembershipTenantId) return;
    const tenantId = this.selectedMembershipTenantId;
    await this.run(async () => {
      const tiers = await this.api.membershipTiers(tenantId);
      if (this.selectedMembershipTenantId === tenantId) this.membershipTiers = tiers;
    });
  }

  protected editMembershipTier(tier: PlatformMembershipTier): void {
    this.editingMembershipTierId = tier.id;
    this.membershipTierForm = {
      name: tier.name,
      pointsPer100Baht: tier.pointsPer100Baht,
      bahtPerPoint: tier.bahtPerPoint,
      isActive: tier.isActive,
    };
  }

  protected resetMembershipTierForm(): void {
    this.editingMembershipTierId = '';
    this.membershipTierForm = { name: '', pointsPer100Baht: 1, bahtPerPoint: 1, isActive: true };
  }

  protected async saveMembershipTier(): Promise<void> {
    if (!this.selectedMembershipTenantId) return;
    await this.run(async () => {
      if (this.editingMembershipTierId) {
        await this.api.updateMembershipTier(
          this.selectedMembershipTenantId, this.editingMembershipTierId, this.membershipTierForm,
        );
      } else {
        await this.api.createMembershipTier(this.selectedMembershipTenantId, this.membershipTierForm);
      }
      this.membershipTiers = await this.api.membershipTiers(this.selectedMembershipTenantId);
      this.resetMembershipTierForm();
    });
  }

  protected async selectCommissionTenant(): Promise<void> {
    this.commissionRules = [];
    this.commissionOptions = { branches: [], services: [], staff: [] };
    this.resetCommissionRuleForm();
    if (!this.selectedCommissionTenantId) return;
    const tenantId = this.selectedCommissionTenantId;
    await this.run(async () => {
      const [options, rules] = await Promise.all([
        this.api.commissionOptions(tenantId),
        this.api.commissionRules(tenantId),
      ]);
      if (this.selectedCommissionTenantId !== tenantId) return;
      this.commissionOptions = options;
      this.commissionRules = rules;
    });
  }

  protected editCommissionRule(rule: PlatformCommissionRule): void {
    this.editingCommissionRuleId = rule.id;
    this.commissionRuleForm = {
      name: rule.name,
      branchId: rule.branchId ?? '',
      serviceId: rule.serviceId ?? '',
      staffId: rule.staffId ?? '',
      calculationType: rule.calculationType,
      value: rule.value,
      priority: rule.priority,
      isActive: rule.isActive,
    };
  }

  protected resetCommissionRuleForm(): void {
    this.editingCommissionRuleId = '';
    this.commissionRuleForm = {
      name: '', branchId: '', serviceId: '', staffId: '',
      calculationType: 'Percent', value: 0, priority: 0, isActive: true,
    };
  }

  protected async saveCommissionRule(): Promise<void> {
    if (!this.selectedCommissionTenantId) return;
    await this.run(async () => {
      const value = {
        ...this.commissionRuleForm,
        branchId: this.commissionRuleForm.branchId || null,
        serviceId: this.commissionRuleForm.serviceId || null,
        staffId: this.commissionRuleForm.staffId || null,
      };
      if (this.editingCommissionRuleId) {
        await this.api.updateCommissionRule(
          this.selectedCommissionTenantId, this.editingCommissionRuleId, value,
        );
      } else {
        await this.api.createCommissionRule(this.selectedCommissionTenantId, value);
      }
      this.commissionRules = await this.api.commissionRules(this.selectedCommissionTenantId);
      this.resetCommissionRuleForm();
    });
  }

  /** A staff filter must belong to the branch filter, so only offer that branch's staff once one is chosen. */
  protected get commissionStaffOptions(): { id: string; name: string; branchId?: string | null }[] {
    const branchId = this.commissionRuleForm.branchId;
    return branchId
      ? this.commissionOptions.staff.filter((option) => option.branchId === branchId)
      : this.commissionOptions.staff;
  }

  protected commissionBranchChanged(): void {
    if (this.commissionRuleForm.staffId && !this.commissionStaffOptions.some((option) => option.id === this.commissionRuleForm.staffId)) {
      this.commissionRuleForm.staffId = '';
    }
  }

  protected async deleteCommissionRule(rule: PlatformCommissionRule): Promise<void> {
    const tenantId = this.selectedCommissionTenantId;
    if (!tenantId || !confirm(`ลบกฎค่าคอมมิชชัน “${rule.name}”?`)) return;
    await this.run(async () => {
      await this.api.deleteCommissionRule(tenantId, rule.id);
      if (this.editingCommissionRuleId === rule.id) this.resetCommissionRuleForm();
      const rules = await this.api.commissionRules(tenantId);
      if (this.selectedCommissionTenantId === tenantId) this.commissionRules = rules;
    });
  }

  protected async toggleTenantActive(tenant: Tenant): Promise<void> {
    const action = tenant.isActive ? 'ระงับ' : 'เปิดใช้งาน';
    if (!confirm(`${action}ร้าน “${tenant.name}”?`)) return;
    await this.run(async () => {
      await this.api.setTenantActive(tenant.id, !tenant.isActive);
      this.tenants = await this.api.tenants();
    });
  }

  protected commissionScope(rule: PlatformCommissionRule): string {
    const optionName = (options: { id: string; name: string }[], id: string | null) =>
      id ? options.find((option) => option.id === id)?.name ?? 'รายการที่ปิดใช้งาน' : 'ทุกค่า';
    return [
      optionName(this.commissionOptions.branches, rule.branchId),
      optionName(this.commissionOptions.services, rule.serviceId),
      optionName(this.commissionOptions.staff, rule.staffId),
    ].join(' · ');
  }

  protected async selectSubscriptionTenant(): Promise<void> {
    // Never leave the previous tenant's plan in the form: saving it would assign it to this tenant.
    this.subscriptionLoadedFor = '';
    this.loadedSubscriptionDates = null;
    this.resetSubscriptionForm();
    const tenantId = this.subscriptionTenantId;
    if (!tenantId) return;
    await this.run(async () => {
      try {
        const subscription = await this.api.subscription(tenantId);
        if (this.subscriptionTenantId !== tenantId) return;
        this.subscriptionLoadedFor = tenantId;
        this.subscriptionForm = {
          planId: subscription.planId,
          startsAt: bangkokDate(subscription.startsAt),
          endsAt: subscription.endsAt ? bangkokEndDate(subscription.endsAt) : '',
          status: subscription.status,
        };
        this.loadedSubscriptionDates = { ...this.subscriptionForm, startsAtInstant: subscription.startsAt, endsAtInstant: subscription.endsAt };
      } catch (error) {
        if (!(error instanceof HttpErrorResponse) || error.status !== 404) throw error;
        if (this.subscriptionTenantId !== tenantId) return;
        this.subscriptionLoadedFor = tenantId;
      }
    });
  }

  protected async saveSubscription(): Promise<void> {
    if (!this.subscriptionTenantId || this.subscriptionLoadedFor !== this.subscriptionTenantId) return;
    const loaded = this.loadedSubscriptionDates;
    await this.run(async () => {
      await this.api.assignSubscription(this.subscriptionTenantId, {
        planId: this.subscriptionForm.planId,
        // An untouched date keeps its exact instant: a trial ending at 13:23 must not be cut back to midnight.
        startsAt: this.subscriptionForm.startsAt === loaded?.startsAt ? loaded.startsAtInstant : bangkokMidnight(this.subscriptionForm.startsAt),
        endsAt: !this.subscriptionForm.endsAt ? null
          : this.subscriptionForm.endsAt === loaded?.endsAt && loaded.endsAtInstant ? loaded.endsAtInstant
            : bangkokEndOfDay(this.subscriptionForm.endsAt),
        status: this.subscriptionForm.status,
      });
    });
  }

  protected logout(): void {
    this.api.logout();
    this.isAuthenticated = false;
    this.tenants = [];
    this.plans = [];
    this.tenantUsers = [];
    this.membershipTiers = [];
    this.commissionRules = [];
    this.commissionOptions = { branches: [], services: [], staff: [] };
    this.tenantSearch = '';
    this.tenantFilter = 'all';
    this.activeView = 'dashboard';
    this.errorMessage = '';
  }

  private async loadPlans(): Promise<void> {
    await this.run(async () => {
      this.plans = await this.api.plans();
      if (!this.subscriptionForm.planId) this.resetSubscriptionForm();
    });
  }

  private resetSubscriptionForm(): void {
    this.subscriptionForm = {
      planId: this.plans.find((plan) => plan.isActive)?.id ?? '',
      startsAt: this.todayInput(),
      endsAt: '',
      status: 'Active',
    };
  }

  private todayInput(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy = true;
    this.errorMessage = '';
    try {
      await action();
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401 && this.isAuthenticated) {
        // The admin token expired (or was rejected) mid-session: send the admin back to the login form.
        this.logout();
        this.errorMessage = 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
      } else if (error instanceof HttpErrorResponse && error.status === 400) {
        this.errorMessage = '';
      } else {
        this.errorMessage = this.errorText(error);
      }
    } finally {
      this.busy = false;
    }
  }

  private errorText(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const message = typeof error.error?.error === 'string' ? error.error.error : '';
      if (message) return message;
      if (error.status === 0) return 'เชื่อมต่อ API ไม่ได้ ตรวจสอบว่า API ทำงานอยู่ที่พอร์ต 5080';
      if (error.status === 401) return 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบชื่อผู้ใช้และรหัสผ่าน';
      if (error.status === 409) return 'มีรหัสร้านนี้ในระบบแล้ว กรุณาใช้รหัสร้านอื่น';
      return `คำขอไม่สำเร็จ (HTTP ${error.status})`;
    }
    return error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
  }
}

// Shops are in Thailand, so subscription dates mean local midnight in Asia/Bangkok (UTC+7, no DST),
// not UTC midnight, which would start plans 7 hours late.
const BANGKOK_OFFSET = '+07:00';

function bangkokMidnight(date: string): string {
  return new Date(`${date}T00:00:00${BANGKOK_OFFSET}`).toISOString();
}

function bangkokDate(instant: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(instant));
}

/** An end date is inclusive: the shop can use the whole day, so access ends at the following midnight. */
function bangkokEndOfDay(date: string): string {
  const end = new Date(`${date}T00:00:00${BANGKOK_OFFSET}`);
  end.setTime(end.getTime() + 24 * 60 * 60 * 1000);
  return end.toISOString();
}

/** The last day an end instant still allows use: midnight belongs to the previous day. */
function bangkokEndDate(instant: string): string {
  return bangkokDate(new Date(new Date(instant).getTime() - 1).toISOString());
}
