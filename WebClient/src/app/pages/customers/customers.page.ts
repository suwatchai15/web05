import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';
import { MassageApi } from '../../core/massage-api';
import {
  Customer,
  CustomerMembership,
  CustomerPoints,
  CustomerSale,
  CustomerStats,
  CustomerType,
  MembershipTier,
} from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

/** `all`, `none` (not a member) or a tier id. */
type CustomerFilter = string;

/** Badge colour of a tier: named tiers get their metal colour, others a neutral one. */
export type TierTone = 'platinum' | 'gold' | 'silver' | 'bronze' | 'other';

export function tierTone(name: string): TierTone {
  const lower = name.toLowerCase();
  if (lower.includes('platinum') || lower.includes('แพลทินัม')) return 'platinum';
  if (lower.includes('gold') || lower.includes('ทอง')) return 'gold';
  if (lower.includes('silver') || lower.includes('เงิน')) return 'silver';
  if (lower.includes('bronze') || lower.includes('ทองแดง')) return 'bronze';
  return 'other';
}

const pointReasonLabels: Record<string, string> = {
  'Sale accrual': 'ได้แต้มจากการซื้อ',
  'Sale redemption': 'ใช้แต้มเป็นส่วนลด',
  'Sale void refund': 'คืนแต้มจากบิลที่ยกเลิก',
  'Sale void reversal': 'หักแต้มคืนจากบิลที่ยกเลิก',
  'Demo opening balance': 'แต้มเริ่มต้น (ข้อมูลตัวอย่าง)',
  'Reward redemption': 'แลกของรางวัล',
  'Reward void refund': 'คืนแต้มของรางวัลจากบิลที่ยกเลิก',
};

const emptyCustomerForm = (): { name: string; email: string; phone: string; notes: string; type: CustomerType } =>
  ({ name: '', email: '', phone: '', notes: '', type: 'ลูกค้าใหม่' });

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe, FormsModule, NgSelectModule, ...DATA_TABLE],
  selector: 'app-customers-page',
  styles: ':host { display: contents; }',
  styleUrls: ['../../workspace.scss', './customers.page.scss'],
  templateUrl: './customers.page.html',
})
export class CustomersPage implements OnInit {
  /** Sort + paging for the customer table. */
  protected readonly customerView = new TableView<Customer>({
    name: (customer) => customer.name,
    tier: (customer) => this.tierRank(this.membershipFor(customer.id)?.tierId),
    orders: (customer) => this.statsFor(customer.id)?.saleCount ?? 0,
    spent: (customer) => this.statsFor(customer.id)?.totalSpent ?? 0,
    points: (customer) => this.membershipFor(customer.id)?.pointsBalance ?? null,
    lastVisit: (customer) => this.statsFor(customer.id)?.lastSaleAt ?? null,
  });
  protected customerSearch = '';
  protected customerFilter: CustomerFilter = 'all';
  protected customerForm = emptyCustomerForm();
  protected editingCustomerId = '';
  protected customerCreateOpen = false;
  protected customerDeleteTarget: Customer | null = null;
  protected membershipTiers: MembershipTier[] = [];
  protected customerMemberships: CustomerMembership[] = [];
  private stats = new Map<string, CustomerStats>();
  private customerSearchResults: Customer[] = [];
  private customerSearchSequence = 0;

  /** The customer shown in the side panel, and its history (loaded when selected). */
  protected selectedCustomer: Customer | null = null;
  protected detailTab: 'sales' | 'points' = 'sales';
  protected detailSales: CustomerSale[] = [];
  protected detailPoints: CustomerPoints | null = null;
  protected detailLoading = false;
  protected membershipSelection = '';
  private detailSequence = 0;

  protected readonly tierTone = tierTone;

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
  ) {}

  ngOnInit(): void {
    void this.store.run(async () => {
      const [memberships, tiers, stats] = await Promise.all([
        this.api.customerMemberships(),
        this.api.membershipTiers(),
        this.api.customerStats(),
      ]);
      this.customerMemberships = memberships;
      this.membershipTiers = tiers;
      this.stats = new Map(stats.map((item) => [item.customerId, item]));
    });
  }

  /** Active tiers, highest earning rate first (the order of the cards and filter tabs). */
  protected get rankedTiers(): MembershipTier[] {
    return this.membershipTiers
      .filter((tier) => tier.isActive)
      .sort((a, b) => b.pointsPer100Baht - a.pointsPer100Baht || a.name.localeCompare(b.name, 'th'));
  }

  /**
   * Tiers for the summary cards and filter tabs: the active ones, then switched-off tiers that still have members
   * (they can neither earn nor redeem, so the shop should see and move them).
   */
  protected get summaryTiers(): MembershipTier[] {
    const retired = this.membershipTiers
      .filter((tier) => !tier.isActive && this.tierMemberCount(tier.id) > 0)
      .sort((a, b) => a.name.localeCompare(b.name, 'th'));
    return [...this.rankedTiers, ...retired];
  }

  protected tierLabel(tier: MembershipTier): string {
    return tier.isActive ? tier.name : `${tier.name} (ปิดใช้งาน)`;
  }

  /** Badge tone for a membership: grey when its tier is switched off. */
  protected membershipTone(membership: CustomerMembership): string {
    return membership.tierIsActive ? tierTone(membership.tierName) : 'none';
  }

  protected get filteredCustomers(): Customer[] {
    const results = this.customerSearch.trim() ? this.customerSearchResults : this.store.customers;
    if (this.customerFilter === 'all') return results;
    if (this.customerFilter === 'none') return results.filter((customer) => !this.membershipFor(customer.id));
    return results.filter((customer) => this.membershipFor(customer.id)?.tierId === this.customerFilter);
  }

  protected get totalSpent(): number {
    let total = 0;
    for (const item of this.stats.values()) total += item.totalSpent;
    return total;
  }

  protected get nonMemberCount(): number {
    return this.store.customers.filter((customer) => !this.membershipFor(customer.id)).length;
  }

  protected tierMemberCount(tierId: string): number {
    return this.customerMemberships.filter((membership) => membership.tierId === tierId).length;
  }

  protected setFilter(filter: CustomerFilter): void {
    this.customerFilter = filter;
    this.customerView.firstPage();
  }

  protected membershipFor(customerId: string): CustomerMembership | undefined {
    return this.customerMemberships.find((membership) => membership.customerId === customerId);
  }

  protected statsFor(customerId: string): CustomerStats | undefined {
    return this.stats.get(customerId);
  }

  protected averageSpent(customerId: string): number | null {
    const stats = this.statsFor(customerId);
    return stats?.saleCount ? stats.totalSpent / stats.saleCount : null;
  }

  protected customerInitial(name: string): string {
    return name.trim().replace(/^คุณ\s*/, '').slice(0, 1) || 'ล';
  }

  protected dateLabel(value: string | null | undefined): string {
    if (!value) return '-';
    return new Date(value).toLocaleDateString('th-TH', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: this.store.timeZone,
    });
  }

  protected dateTimeLabel(value: string): string {
    return new Date(value).toLocaleString('th-TH', {
      day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: this.store.timeZone,
    });
  }

  protected pointReasonLabel(reason: string): string {
    return pointReasonLabels[reason] ?? reason;
  }

  // --- Side panel -------------------------------------------------------------------------------------------------

  protected async selectCustomer(customer: Customer): Promise<void> {
    if (this.selectedCustomer?.id === customer.id) return;
    this.selectedCustomer = customer;
    this.membershipSelection = this.currentActiveTierId(customer.id);
    this.detailSales = [];
    this.detailPoints = null;
    await this.store.run(() => this.loadDetail(customer.id));
  }

  protected closeDetail(): void {
    this.selectedCustomer = null;
    this.detailSequence++;
  }

  protected async assignMembership(): Promise<void> {
    const customer = this.selectedCustomer;
    const tierId = this.membershipSelection;
    if (!customer || !tierId) return;
    await this.store.run(async () => {
      await this.api.assignCustomerMembership(customer.id, tierId);
      this.customerMemberships = await this.api.customerMemberships();
      await this.loadDetail(customer.id);
    });
  }

  /** Loads the selected customer's sales and points; a response for a customer no longer selected is dropped. */
  private async loadDetail(customerId: string): Promise<void> {
    const sequence = ++this.detailSequence;
    this.detailLoading = true;
    try {
      const [sales, points] = await Promise.all([
        this.api.customerSales(customerId),
        this.api.customerPoints(customerId),
      ]);
      if (sequence !== this.detailSequence) return;
      this.detailSales = sales;
      this.detailPoints = points;
    } finally {
      if (sequence === this.detailSequence) this.detailLoading = false;
    }
  }

  /** The customer's tier for the tier picker; empty when the tier is switched off (it isn't offered there). */
  private currentActiveTierId(customerId: string): string {
    const membership = this.membershipFor(customerId);
    return membership?.tierIsActive ? membership.tierId : '';
  }

  private tierRank(tierId: string | undefined): number {
    if (!tierId) return -1;
    const ranked = this.rankedTiers;
    const index = ranked.findIndex((tier) => tier.id === tierId);
    return index < 0 ? 0 : ranked.length - index;
  }

  // --- Add / edit / delete ----------------------------------------------------------------------------------------

  protected async searchCustomers(query: string): Promise<void> {
    this.customerSearch = query;
    this.customerView.firstPage();
    await this.store.run(() => this.refreshSearchResults());
  }

  protected openCustomerCreate(): void {
    this.store.errorMessage = '';
    this.editingCustomerId = '';
    this.customerForm = emptyCustomerForm();
    this.customerCreateOpen = true;
  }

  protected editCustomer(customer: Customer): void {
    this.store.errorMessage = '';
    this.editingCustomerId = customer.id;
    this.customerForm = {
      name: customer.name,
      email: customer.email ?? '',
      phone: customer.phone ?? '',
      notes: customer.notes ?? '',
      type: customer.type ?? 'ทั่วไป',
    };
    this.customerCreateOpen = true;
  }

  protected closeCustomerForm(): void {
    this.customerCreateOpen = false;
    this.editingCustomerId = '';
    this.customerForm = emptyCustomerForm();
    this.store.errorMessage = '';
  }

  protected async createCustomer(): Promise<void> {
    await this.store.run(async () => {
      if (this.editingCustomerId) await this.api.updateCustomer(this.editingCustomerId, this.customerForm);
      else await this.api.createCustomer(this.customerForm);
      this.customerForm = emptyCustomerForm();
      this.editingCustomerId = '';
      await this.store.reloadCustomers();
      await this.refreshSearchResults();
      this.customerMemberships = await this.api.customerMemberships();
      this.refreshSelectedCustomer();
      this.customerCreateOpen = false;
    });
  }

  protected openCustomerDeleteConfirm(customer: Customer): void {
    this.store.errorMessage = '';
    this.customerDeleteTarget = customer;
  }

  protected cancelCustomerDelete(): void {
    if (!this.store.busy) this.customerDeleteTarget = null;
  }

  protected async confirmDeleteCustomer(): Promise<void> {
    const customer = this.customerDeleteTarget;
    if (!customer) return;
    const error = await this.store.run(async () => {
      await this.api.deleteCustomer(customer.id);
      await this.store.reloadCustomers();
      await this.refreshSearchResults();
      this.customerMemberships = await this.api.customerMemberships();
      if (this.selectedCustomer?.id === customer.id) this.closeDetail();
    });
    if (error === null) this.customerDeleteTarget = null;
  }

  /** Points the side panel at the reloaded copy of the selected customer (after an edit). */
  private refreshSelectedCustomer(): void {
    if (!this.selectedCustomer) return;
    const id = this.selectedCustomer.id;
    this.selectedCustomer = this.store.customers.find((customer) => customer.id === id) ?? null;
  }

  /** Re-runs the current search; responses that arrive after a newer search are dropped. */
  private async refreshSearchResults(): Promise<void> {
    const sequence = ++this.customerSearchSequence;
    const query = this.customerSearch.trim();
    if (!query) {
      this.customerSearchResults = [];
      return;
    }
    const results = await this.api.customers(query);
    if (sequence === this.customerSearchSequence) this.customerSearchResults = results;
  }
}
