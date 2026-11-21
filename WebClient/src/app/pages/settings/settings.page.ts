import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';
import { ICON_PATHS, IconName } from '../../core/icons';
import { MassageApi } from '../../core/massage-api';
import {
  Branch,
  CommissionRule,
  CommissionRuleRequest,
  MassageService,
  StaffMember,
  MembershipTier,
  MembershipTierRequest,
  Reward,
  RewardKind,
  RewardRequest,
  RenewalPaymentMethod,
  RenewalRequestInfo,
  RenewalStatus,
  SubscriptionOverview,
  SubscriptionPlan,
  TenantTaxSettings,
} from '../../core/models';
import { daysLeft, renewalEnd } from '../../core/renewal-dates';
import { subscriptionEndLabel, WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

export type SettingsTab = 'vat' | 'seller' | 'membership' | 'rewards' | 'commission' | 'plan' | 'renew';

interface NavItem {
  id: string;
  label: string;
  icon: IconName;
  /** A group opens its children; a leaf is a tab. */
  children?: { id: SettingsTab; label: string }[];
}

/** Settings menu, same shape as web02's: groups with children, and single-tab entries. */
const NAV: NavItem[] = [
  {
    id: 'tax',
    label: 'ภาษีและเอกสาร',
    icon: 'wallet',
    children: [
      { id: 'vat', label: 'ภาษีมูลค่าเพิ่ม (VAT)' },
      { id: 'seller', label: 'ข้อมูลผู้ขายบนเอกสาร' },
    ],
  },
  {
    id: 'loyalty',
    label: 'สมาชิกและแต้ม',
    icon: 'sparkles',
    children: [
      { id: 'membership', label: 'ระดับสมาชิก' },
      { id: 'rewards', label: 'ของรางวัล' },
    ],
  },
  { id: 'commission', label: 'ค่าคอมมิชชัน', icon: 'users' },
  {
    id: 'package',
    label: 'แพ็กเกจ',
    icon: 'calendar-days',
    children: [
      { id: 'plan', label: 'แพ็กเกจปัจจุบัน' },
      { id: 'renew', label: 'จ่ายเพื่อต่ออายุ' },
    ],
  },
];

function flatten(nav: readonly NavItem[]): { id: SettingsTab; label: string }[] {
  return nav.flatMap((item) =>
    item.children?.length
      ? item.children.map((child) => ({ id: child.id, label: `${item.label} › ${child.label}` }))
      : [{ id: item.id as SettingsTab, label: item.label }],
  );
}

// Built once: the dropdown's items must keep their identity between change-detection passes.
const NAV_FLAT = flatten(NAV);
const LOCKED_NAV = NAV.filter((item) => item.id === 'package');
const LOCKED_NAV_FLAT = flatten(LOCKED_NAV);

const TABS: readonly SettingsTab[] = ['vat', 'seller', 'membership', 'rewards', 'commission', 'plan', 'renew'];
/** Warn on the plan tab when this few days are left. */
const EXPIRY_WARNING_DAYS = 30;
const MAX_RENEWAL_CYCLES = 24;
const MAX_SLIP_BYTES = 5 * 1024 * 1024;
const SLIP_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

const PAYMENT_METHODS: { id: RenewalPaymentMethod; label: string; hint: string }[] = [
  { id: 'QrPromptPay', label: 'QR พร้อมเพย์', hint: 'สแกนจ่ายแล้วกรอกเลขอ้างอิงจากสลิป' },
  { id: 'BankTransfer', label: 'โอนผ่านธนาคาร', hint: 'โอนแล้วกรอกเลขอ้างอิงการโอน' },
];

const emptyTierForm = (): MembershipTierRequest => ({ name: '', pointsPer100Baht: 1, bahtPerPoint: 1, isActive: true });
const emptyRewardForm = (): RewardRequest => ({
  name: '', description: '', kind: 'Discount', pointCost: 100, discountAmount: 50,
  serviceId: null, maxRedemptions: 0, minimumTierId: null, isActive: true,
});
const emptyRuleForm = (): CommissionRuleRequest => ({
  name: '', branchId: null, serviceId: null, staffId: null,
  calculationType: 'Percent', value: 10, priority: 0, isActive: true,
});

/** Shop settings: one page with a side menu (a dropdown on narrow screens) and a panel per tab. */
@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe, FormsModule, NgSelectModule, ...DATA_TABLE],
  selector: 'app-settings-page',
  styles: ':host { display: contents; }',
  styleUrls: ['../../workspace.scss', './settings.page.scss'],
  templateUrl: './settings.page.html',
})
export class SettingsPage implements OnInit, OnDestroy {
  protected readonly iconPaths = ICON_PATHS;

  /** A lapsed shop sees only the package group: the API refuses every other setting until it renews. */
  protected get nav(): readonly NavItem[] {
    return this.store.subscriptionLocked ? LOCKED_NAV : NAV;
  }

  /** Narrow screens: every tab in one dropdown, children prefixed with their group. */
  protected get navFlat(): { id: SettingsTab; label: string }[] {
    return this.store.subscriptionLocked ? LOCKED_NAV_FLAT : NAV_FLAT;
  }
  protected active: SettingsTab = 'vat';
  private readonly openGroups = new Set<string>(['tax']);

  protected settings: TenantTaxSettings = {
    vatEnabled: false, vatRate: 7, sellerName: '', sellerTaxId: '',
    sellerAddress: '', sellerPhone: '', sellerBranchCode: '00000',
  };

  protected tiers: MembershipTier[] = [];
  protected readonly tierView = new TableView<MembershipTier>({
    name: (tier) => tier.name,
    earn: (tier) => tier.pointsPer100Baht,
    redeem: (tier) => tier.bahtPerPoint,
    status: (tier) => tier.isActive ? 0 : 1,
  });
  protected tierForm: MembershipTierRequest | null = null;
  protected editingTierId = '';

  protected rewards: Reward[] = [];
  protected readonly rewardKinds: { value: RewardKind; label: string }[] = [
    { value: 'FreeService', label: 'บริการฟรี' },
    { value: 'Discount', label: 'ส่วนลดเป็นเงิน' },
  ];
  protected rewardForm: RewardRequest | null = null;
  protected editingReward: Reward | null = null;
  protected rewardDeleteTarget: Reward | null = null;

  protected rules: CommissionRule[] = [];
  protected readonly ruleView = new TableView<CommissionRule>({
    name: (rule) => rule.name,
    scope: (rule) => this.ruleScope(rule),
    amount: (rule) => rule.value,
    priority: (rule) => rule.priority,
    status: (rule) => rule.isActive ? 0 : 1,
  }, { sortKey: 'priority', sortDir: 'desc' });
  protected ruleForm: CommissionRuleRequest | null = null;
  protected editingRuleId = '';
  protected ruleDeleteTarget: CommissionRule | null = null;

  /** Result of "check again" while the shop is still locked. */
  protected recheckNote = '';

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
  ) {
    // E4: lapsing while on, say, the VAT tab must switch to the renewal tab (ngOnInit won't run again).
    store.locked.pipe(takeUntilDestroyed()).subscribe(() => this.enterLockedMode());
  }

  ngOnInit(): void {
    const requested = this.route.snapshot.queryParamMap.get('tab');
    // Links from before the plan tab was split in two still land on it.
    const tab = (requested === 'subscription' ? 'plan' : requested) as SettingsTab | null;
    if (tab && TABS.includes(tab)) this.active = tab;
    if (this.store.subscriptionLocked) {
      if (this.active !== 'plan') this.active = 'renew';
      this.openGroupOf(this.active);
      void this.loadLockedSubscription();
      return;
    }
    this.openGroupOf(this.active);
    void this.store.run(async () => {
      [this.settings, this.tiers, this.rewards, this.rules, this.subscription] = await Promise.all([
        this.api.taxSettings(),
        this.api.membershipTiers(),
        this.api.rewards({ includeInactive: true }),
        this.api.commissionRules(),
        this.api.subscription(),
      ]);
      this.store.syncSubscription(this.subscription.endsAt, this.subscription.isTrial);
      this.resetRenewalForm();
    });
  }

  /** The admin confirmed the renewal: check, and go back to the shop once it is active again. */
  protected async recheckSubscription(): Promise<void> {
    this.recheckNote = '';
    await this.store.recheckSubscription();
    if (!this.store.subscriptionLocked) {
      void this.router.navigateByUrl('/');
      return;
    }
    await this.loadLockedSubscription();
    const latest = this.subscription?.renewals[0];
    this.recheckNote = latest?.status === 'Pending'
      ? 'คำขอต่ออายุยังรอผู้ดูแลยืนยัน'
      : latest?.status === 'Rejected'
        ? `คำขอต่ออายุถูกปฏิเสธ${latest.rejectionReason ? `: ${latest.rejectionReason}` : ''} กรุณาส่งคำขอใหม่`
        : 'ยังไม่มีคำขอต่ออายุ กรุณาส่งคำขอที่แท็บ “จ่ายเพื่อต่ออายุ”';
  }

  /** Locked (lapsed) shop: only the plan and its renewals can be read. */
  private async loadLockedSubscription(): Promise<void> {
    await this.store.run(async () => {
      this.subscription = await this.api.subscription();
      this.resetRenewalForm();
    });
  }

  /**
   * The plan lapsed while this page was open (the shell then routes to ?tab=renew, which reuses this page):
   * switch to the renewal tab and stop showing settings the API now refuses.
   */
  private enterLockedMode(): void {
    this.active = 'renew';
    this.openGroupOf(this.active);
    this.tierForm = null;
    this.ruleForm = null;
    this.rewardForm = null;
    void this.loadLockedSubscription();
  }

  // ── Menu ──────────────────────────────────────────────────────────────────

  protected isOpen(item: NavItem): boolean {
    return this.openGroups.has(item.id);
  }

  protected isChildActive(item: NavItem): boolean {
    return !!item.children?.some((child) => child.id === this.active);
  }

  protected onNavClick(item: NavItem): void {
    if (!item.children) {
      this.select(item.id as SettingsTab);
    } else if (this.openGroups.has(item.id)) {
      this.openGroups.delete(item.id);
    } else {
      this.openGroups.add(item.id);
      if (!this.isChildActive(item)) this.select(item.children[0].id);
    }
  }

  /** Shows a tab and keeps it in the URL (`?tab=`) so reloads and links land on it. */
  protected select(tab: SettingsTab): void {
    this.active = tab;
    this.openGroupOf(tab);
    this.store.errorMessage = '';
    void this.router.navigate([], { queryParams: { tab }, replaceUrl: true });
  }

  private openGroupOf(tab: SettingsTab): void {
    const group = NAV.find((item) => item.children?.some((child) => child.id === tab));
    if (group) this.openGroups.add(group.id);
  }

  // ── VAT and seller details (one settings record, saved from either tab) ─────

  protected async saveTaxSettings(): Promise<void> {
    await this.store.run(async () => {
      this.settings = await this.api.updateTaxSettings(this.settings);
    });
  }

  // Commission rule filters: only what is in use can be picked (the API refuses closed branches and switched-off
  // services and therapists), plus the one a rule being edited already has, so its current value still shows.
  protected get ruleBranchOptions(): Branch[] {
    return this.store.branches.filter((branch) => branch.isActive || branch.id === this.ruleForm?.branchId);
  }

  protected get ruleServiceOptions(): MassageService[] {
    return this.store.services.filter((service) => service.isActive || service.id === this.ruleForm?.serviceId);
  }

  protected get ruleStaffOptions(): StaffMember[] {
    return this.store.staff.filter((member) => member.isActive || member.id === this.ruleForm?.staffId);
  }

  protected get vatRateInvalid(): boolean {
    return this.settings.vatEnabled && (this.settings.vatRate < 0.01 || this.settings.vatRate > 100);
  }

  protected get sampleTax(): number {
    return Math.round((1_000 * this.settings.vatRate / 100 + Number.EPSILON) * 100) / 100;
  }

  // ── Membership tiers (no delete in the API: a tier is switched off instead) ──

  protected openTierCreate(): void {
    this.editingTierId = '';
    this.tierForm = emptyTierForm();
  }

  protected editTier(tier: MembershipTier): void {
    this.editingTierId = tier.id;
    this.tierForm = { name: tier.name, pointsPer100Baht: tier.pointsPer100Baht, bahtPerPoint: tier.bahtPerPoint, isActive: tier.isActive };
  }

  protected closeTierForm(): void {
    this.tierForm = null;
  }

  protected async saveTier(): Promise<void> {
    const form = this.tierForm;
    if (!form) return;
    const request = { ...form, name: form.name.trim() };
    const error = await this.store.run(async () => {
      if (this.editingTierId) {
        const saved = await this.api.updateMembershipTier(this.editingTierId, request);
        this.tiers = this.tiers.map((tier) => tier.id === saved.id ? saved : tier);
      } else {
        this.tiers = [...this.tiers, await this.api.createMembershipTier(request)];
      }
    });
    if (!error) this.tierForm = null;
  }

  // ── Rewards (redeemed at POS; one that was ever redeemed is switched off instead of deleted) ──

  /** Services a free-service reward may give: on sale now, plus the one already chosen even if it was switched off. */
  protected get rewardServices() {
    const chosen = this.rewardForm?.serviceId;
    return this.store.services.filter((service) => service.isActive || service.id === chosen);
  }

  protected rewardValueLabel(reward: Reward): string {
    return reward.kind === 'FreeService'
      ? `${reward.serviceName ?? 'ไม่พบบริการ'} ฟรี (มูลค่า ฿${reward.value.toLocaleString('th-TH')})`
      : `ลด ฿${reward.discountAmount.toLocaleString('th-TH')}`;
  }

  protected openRewardCreate(): void {
    this.store.errorMessage = '';
    this.editingReward = null;
    this.rewardForm = emptyRewardForm();
  }

  protected editReward(reward: Reward): void {
    this.store.errorMessage = '';
    this.editingReward = reward;
    this.rewardForm = {
      name: reward.name, description: reward.description, kind: reward.kind, pointCost: reward.pointCost,
      discountAmount: reward.kind === 'Discount' ? reward.discountAmount : 50, serviceId: reward.serviceId,
      maxRedemptions: reward.maxRedemptions, minimumTierId: reward.minimumTierId, isActive: reward.isActive,
    };
  }

  protected closeRewardForm(): void {
    if (this.store.busy) return;
    this.rewardForm = null;
    this.editingReward = null;
    this.store.errorMessage = '';
  }

  protected get rewardFormInvalid(): boolean {
    const form = this.rewardForm;
    if (!form) return true;
    return !form.name.trim() || !(form.pointCost >= 1) || !(form.maxRedemptions >= 0) ||
      (form.kind === 'Discount' ? !((form.discountAmount ?? 0) > 0) : !form.serviceId);
  }

  protected async saveReward(): Promise<void> {
    const form = this.rewardForm;
    if (!form || this.rewardFormInvalid) return;
    // Send only the chosen kind's value; the API clears the other one anyway.
    const request: RewardRequest = {
      ...form,
      name: form.name.trim(),
      description: form.description.trim(),
      discountAmount: form.kind === 'Discount' ? form.discountAmount : null,
      serviceId: form.kind === 'FreeService' ? form.serviceId : null,
    };
    const editing = this.editingReward;
    const error = await this.store.run(async () => {
      if (editing) await this.api.updateReward(editing.id, request);
      else await this.api.createReward(request);
      this.rewards = await this.api.rewards({ includeInactive: true });
    });
    if (!error) {
      this.rewardForm = null;
      this.editingReward = null;
    }
  }

  protected openRewardDelete(reward: Reward): void {
    this.store.errorMessage = '';
    this.rewardDeleteTarget = reward;
  }

  protected cancelRewardDelete(): void {
    if (!this.store.busy) this.rewardDeleteTarget = null;
  }

  protected async confirmRewardDelete(): Promise<void> {
    const reward = this.rewardDeleteTarget;
    if (!reward) return;
    const error = await this.store.run(async () => {
      await this.api.deleteReward(reward.id);
      this.rewards = this.rewards.filter((item) => item.id !== reward.id);
    });
    if (!error) this.rewardDeleteTarget = null;
  }

  // ── Commission rules ───────────────────────────────────────────────────────

  protected openRuleCreate(): void {
    this.editingRuleId = '';
    this.ruleForm = emptyRuleForm();
  }

  protected editRule(rule: CommissionRule): void {
    this.editingRuleId = rule.id;
    const { id: _id, ...form } = rule;
    this.ruleForm = form;
  }

  protected closeRuleForm(): void {
    this.ruleForm = null;
  }

  protected async saveRule(): Promise<void> {
    const form = this.ruleForm;
    if (!form) return;
    const request = { ...form, name: form.name.trim() };
    const error = await this.store.run(async () => {
      if (this.editingRuleId) {
        const saved = await this.api.updateCommissionRule(this.editingRuleId, request);
        this.rules = this.rules.map((rule) => rule.id === saved.id ? saved : rule);
      } else {
        this.rules = [...this.rules, await this.api.createCommissionRule(request)];
      }
    });
    if (!error) this.ruleForm = null;
  }

  protected async confirmDeleteRule(): Promise<void> {
    const target = this.ruleDeleteTarget;
    if (!target) return;
    const error = await this.store.run(async () => {
      await this.api.deleteCommissionRule(target.id);
      this.rules = this.rules.filter((rule) => rule.id !== target.id);
    });
    if (!error) this.ruleDeleteTarget = null;
  }

  /** Who a rule applies to, e.g. "สาขาสยาม · นวดไทย · หมอนวดทุกคน". */
  protected ruleScope(rule: Pick<CommissionRule, 'branchId' | 'serviceId' | 'staffId'>): string {
    return [
      rule.branchId ? this.store.branchName(rule.branchId) : 'ทุกสาขา',
      rule.serviceId ? this.store.serviceName(rule.serviceId) : 'ทุกบริการ',
      rule.staffId ? this.store.staffName(rule.staffId) : 'หมอนวดทุกคน',
    ].join(' · ');
  }

  protected ruleAmount(rule: Pick<CommissionRule, 'calculationType' | 'value'>): string {
    return rule.calculationType === 'Percent'
      ? `${rule.value}% ของยอดรายการ`
      : `฿${rule.value.toLocaleString('th-TH', { maximumFractionDigits: 2 })} ต่อครั้งที่ให้บริการ`;
  }

  protected get ruleValueInvalid(): boolean {
    const form = this.ruleForm;
    return !form || form.value < 0 || (form.calculationType === 'Percent' && form.value > 100);
  }

  // ── Plan and renewal ───────────────────────────────────────────────────────

  protected subscription: SubscriptionOverview | null = null;
  protected readonly paymentMethods = PAYMENT_METHODS;
  protected readonly maxCycles = MAX_RENEWAL_CYCLES;
  protected renewPlanId = '';
  protected renewCycles = 1;
  protected renewMethod: RenewalPaymentMethod = 'QrPromptPay';
  protected renewReference = '';
  /** Slip chosen in the form; uploaded right after the request is created. */
  protected slipFile: File | null = null;
  /** Object URL for the chosen image, to preview it before sending. */
  protected slipPreview = '';
  protected slipError = '';
  protected readonly slipAccept = SLIP_TYPES.join(',');
  protected readonly renewalView = new TableView<RenewalRequestInfo>({
    createdAt: (renewal) => renewal.createdAt,
    plan: (renewal) => renewal.planName,
    amount: (renewal) => renewal.amount,
    status: (renewal) => renewal.status,
  });

  protected get endsAt(): Date | null {
    return this.subscription?.endsAt ? new Date(this.subscription.endsAt) : null;
  }

  protected get subscriptionEnd(): string {
    return this.endsAt ? subscriptionEndLabel(this.endsAt) : '';
  }

  protected get daysRemaining(): number | null {
    return this.endsAt ? daysLeft(this.endsAt) : null;
  }

  protected get expiringSoon(): boolean {
    const days = this.daysRemaining;
    return days !== null && days <= EXPIRY_WARNING_DAYS;
  }

  protected get pendingRenewal(): RenewalRequestInfo | null {
    return this.subscription?.renewals.find((renewal) => renewal.status === 'Pending') ?? null;
  }

  protected get renewPlan(): SubscriptionPlan | null {
    return this.subscription?.plans.find((plan) => plan.id === this.renewPlanId) ?? null;
  }

  /** True when this renewal also moves the shop to another plan (or off the trial). */
  protected get renewChangesPlan(): boolean {
    const plan = this.renewPlan;
    return !!plan && !plan.isCurrent;
  }

  /**
   * What the shop already uses beyond the chosen plan's limits (e.g. "สาขา 3 จาก 1"). Renewing is still allowed:
   * existing branches and users keep working, but nothing new can be added until usage is back within the plan.
   */
  protected get renewOverLimits(): string[] {
    const plan = this.renewPlan;
    const usage = this.subscription?.usage;
    if (!plan || !usage) return [];
    const over: string[] = [];
    if (plan.maxBranches !== null && usage.branches > plan.maxBranches) over.push(`สาขา ${usage.branches} จาก ${plan.maxBranches}`);
    if (plan.maxUsers !== null && usage.users > plan.maxUsers) over.push(`ผู้ใช้ ${usage.users} จาก ${plan.maxUsers}`);
    return over;
  }

  protected get renewMonths(): number {
    return (this.renewPlan?.billingCycleMonths ?? 0) * this.renewCycles;
  }

  protected get renewTotal(): number {
    return (this.renewPlan?.price ?? 0) * this.renewCycles;
  }

  /** Estimated end if the admin confirmed now; the API computes the real one at confirmation. */
  protected get renewNewEnd(): string {
    return this.renewPlan ? subscriptionEndLabel(renewalEnd(this.endsAt, this.renewMonths)) : '';
  }

  protected setCycles(value: number | string): void {
    const cycles = Math.trunc(Number(value));
    this.renewCycles = Number.isFinite(cycles) ? Math.min(Math.max(cycles, 1), MAX_RENEWAL_CYCLES) : 1;
  }

  protected async requestRenewal(): Promise<void> {
    const plan = this.renewPlan;
    if (!plan) return;
    const slip = this.slipFile;
    await this.store.run(async () => {
      const renewal = await this.api.requestRenewal({
        planId: plan.id,
        cycles: this.renewCycles,
        paymentMethod: this.renewMethod,
        paymentReference: this.renewReference.trim() || null,
      });
      try {
        // The request stands even if the slip upload fails; it can be attached again from the pending card.
        if (slip) await this.api.uploadRenewalSlip(renewal.id, slip);
      } finally {
        this.subscription = await this.api.subscription();
        this.store.syncSubscription(this.subscription.endsAt, this.subscription.isTrial);
        this.resetRenewalForm();
      }
    });
  }

  /** Keeps a chosen slip for the form after checking its type and size in the browser (the API checks again). */
  protected chooseSlip(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    this.clearSlip();
    if (!file) return;
    const error = slipError(file);
    if (error) {
      this.slipError = error;
      return;
    }
    this.slipFile = file;
    if (file.type.startsWith('image/')) this.slipPreview = URL.createObjectURL(file);
  }

  protected clearSlip(): void {
    if (this.slipPreview) URL.revokeObjectURL(this.slipPreview);
    this.slipFile = null;
    this.slipPreview = '';
    this.slipError = '';
  }

  /** Attaches or replaces the slip of the pending request. */
  protected async uploadPendingSlip(renewal: RenewalRequestInfo, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (!file) return;
    const error = slipError(file);
    this.slipError = error;
    if (error) return;
    await this.store.run(async () => {
      await this.api.uploadRenewalSlip(renewal.id, file);
      this.subscription = await this.api.subscription();
      this.store.syncSubscription(this.subscription.endsAt, this.subscription.isTrial);
    });
  }

  /** Opens the attached slip in a new tab (fetched with the session token, so a plain link can't be used). */
  protected async openSlip(renewal: RenewalRequestInfo): Promise<void> {
    // Open the tab before awaiting, or the browser treats it as an unrequested popup.
    const tab = window.open('', '_blank');
    const error = await this.store.run(async () => {
      const blob = await readableErrors(() => this.api.renewalSlip(renewal.id));
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
    // Don't leave an empty tab behind when the slip couldn't be fetched; the reason is on the page.
    if (error) tab?.close();
  }

  ngOnDestroy(): void {
    this.clearSlip();
  }

  protected async cancelRenewal(renewal: RenewalRequestInfo): Promise<void> {
    const slipNote = renewal.hasSlip ? ' สลิปที่แนบไว้จะถูกลบด้วย' : '';
    if (!confirm(`ยกเลิกคำขอต่ออายุ ${renewal.planName}?${slipNote}`)) return;
    await this.store.run(async () => {
      await this.api.cancelRenewal(renewal.id);
      this.subscription = await this.api.subscription();
      this.store.syncSubscription(this.subscription.endsAt, this.subscription.isTrial);
    });
  }

  /** Pre-selects the current plan, or the first one offered when the shop is on the trial. */
  private resetRenewalForm(): void {
    const plans = this.subscription?.plans ?? [];
    this.renewPlanId = (plans.find((plan) => plan.isCurrent) ?? plans[0])?.id ?? '';
    this.renewCycles = 1;
    this.renewMethod = 'QrPromptPay';
    this.renewReference = '';
    this.clearSlip();
  }

  protected limitLabel(limit: number | null): string {
    return limit === null ? 'ไม่จำกัด' : limit.toLocaleString('th-TH');
  }

  protected cycleLabel(months: number): string {
    return months >= 12 && months % 12 === 0 ? `${months / 12} ปี` : `${months} เดือน`;
  }

  protected methodLabel(method: RenewalPaymentMethod): string {
    return PAYMENT_METHODS.find((item) => item.id === method)?.label ?? method;
  }

  protected renewalStatusLabel(status: RenewalStatus): string {
    return status === 'Pending' ? 'รอผู้ดูแลยืนยัน' : status === 'Confirmed' ? 'ยืนยันแล้ว' : 'ถูกปฏิเสธ';
  }

  protected dateLabel(value: string | null): string {
    return value
      ? new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(value))
      : '';
  }

  protected endLabel(value: string | null): string {
    return value ? subscriptionEndLabel(new Date(value)) : '';
  }

  protected get shopHost(): string {
    const site = this.store.site;
    return site?.tenantSlug ? `${site.tenantSlug}.${site.baseDomain}` : '';
  }
}

function slipError(file: File): string {
  if (!SLIP_TYPES.includes(file.type)) return 'รองรับเฉพาะไฟล์รูป JPG, PNG, WebP หรือ PDF';
  if (file.size > MAX_SLIP_BYTES) return 'ไฟล์สลิปต้องมีขนาดไม่เกิน 5 MB';
  return '';
}

/** Runs a blob request; on failure, re-reads the error body (a Blob) as JSON so its Thai `error` message shows. */
async function readableErrors<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof HttpErrorResponse && error.error instanceof Blob) {
      const text = await error.error.text();
      let body: unknown = text;
      try { body = JSON.parse(text); } catch { /* not JSON: keep the text */ }
      throw new HttpErrorResponse({ status: error.status, statusText: error.statusText, url: error.url ?? undefined, error: body });
    }
    throw error;
  }
}
