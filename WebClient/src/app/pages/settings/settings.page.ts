import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';
import { ICON_PATHS, IconName } from '../../core/icons';
import { MassageApi } from '../../core/massage-api';
import {
  CommissionRule,
  CommissionRuleRequest,
  MembershipTier,
  MembershipTierRequest,
  TenantTaxSettings,
} from '../../core/models';
import { shopUrl } from '../../core/shop-host';
import { subscriptionEndLabel, WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

export type SettingsTab = 'vat' | 'seller' | 'membership' | 'commission' | 'subscription';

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
  { id: 'membership', label: 'สมาชิกและแต้ม', icon: 'sparkles' },
  { id: 'commission', label: 'ค่าคอมมิชชัน', icon: 'users' },
  { id: 'subscription', label: 'แพ็กเกจและการใช้งาน', icon: 'calendar-days' },
];

const TABS: readonly SettingsTab[] = ['vat', 'seller', 'membership', 'commission', 'subscription'];

const emptyTierForm = (): MembershipTierRequest => ({ name: '', pointsPer100Baht: 1, bahtPerPoint: 1, isActive: true });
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
export class SettingsPage implements OnInit {
  protected readonly nav = NAV;
  protected readonly iconPaths = ICON_PATHS;
  /** Narrow screens: every tab in one dropdown, children prefixed with their group. */
  protected readonly navFlat = NAV.flatMap((item) =>
    item.children?.length
      ? item.children.map((child) => ({ id: child.id, label: `${item.label} › ${child.label}` }))
      : [{ id: item.id as SettingsTab, label: item.label }],
  );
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

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
  ) {}

  ngOnInit(): void {
    const tab = this.route.snapshot.queryParamMap.get('tab') as SettingsTab | null;
    if (tab && TABS.includes(tab)) this.active = tab;
    this.openGroupOf(this.active);
    void this.store.run(async () => {
      [this.settings, this.tiers, this.rules] = await Promise.all([
        this.api.taxSettings(),
        this.api.membershipTiers(),
        this.api.commissionRules(),
      ]);
    });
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

  // ── Plan ───────────────────────────────────────────────────────────────────

  protected get subscriptionEnd(): string {
    return this.store.subscriptionEndsAt ? subscriptionEndLabel(new Date(this.store.subscriptionEndsAt)) : '';
  }

  protected get shopAddress(): string {
    const site = this.store.site;
    return site?.tenantSlug ? shopUrl(site.baseDomain, site.tenantSlug) : '';
  }
}
