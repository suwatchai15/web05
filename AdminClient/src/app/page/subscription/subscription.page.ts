import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { bangkokDate, bangkokEndDate, bangkokEndOfDay, bangkokMidnight, hasEnded, todayInput } from '../../bangkok-date';
import { PlatformPlan, PlatformRenewal, TenantSubscription, TenantUsage } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { ModalComponent } from '../../shared/modal/modal.component';
import { RouterLink } from '@angular/router';
import { cycleLabel } from '../packages/packages.page';
import { routeTenantId } from '../organization-detail/route-tenant-id';

/** Organization tab: the shop's current subscription, changed manually in a modal (no billing yet). */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-subscription-page',
  imports: [DecimalPipe, FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent, RouterLink],
  templateUrl: './subscription.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class SubscriptionPage implements OnInit {
  protected readonly cycleLabel = cycleLabel;
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);

  protected readonly subscriptionTenantId = routeTenantId();
  /** The shop's subscription as last loaded or saved; null when it has none. */
  protected current: TenantSubscription | null = null;
  /** Tenant whose subscription the form currently holds; saving is blocked until it matches. */
  protected subscriptionLoadedFor = '';
  /** The loaded subscription's dates as shown in the form, with the exact instants they came from. */
  private loadedSubscriptionDates: { startsAt: string; endsAt: string; startsAtInstant: string; endsAtInstant: string | null } | null = null;
  protected subscriptionForm = this.emptySubscriptionForm();
  protected modalOpen = false;
  /** The shop's renewal request awaiting the admin, if any: editing dates now and confirming it later adds time twice. */
  protected pendingRenewal: PlatformRenewal | null = null;
  /** What the shop uses now; null for a suspended shop, whose database the API won't open. */
  protected usage: TenantUsage | null = null;

  ngOnInit(): void {
    void this.store.run(() => this.store.loadCatalog());
    void this.selectSubscriptionTenant();
    void this.loadShopContext();
  }

  /** Limits of the plan picked in the form that the shop's current usage already exceeds. */
  protected get limitWarnings(): string[] {
    const plan = this.store.plans.find((item) => item.id === this.subscriptionForm.planId);
    const usage = this.usage;
    if (!plan || !usage) return [];
    const warnings: string[] = [];
    if (plan.maxBranches !== null && usage.branches > plan.maxBranches)
      warnings.push(`เปิดสาขาอยู่ ${usage.branches} สาขา เกินเพดาน ${plan.maxBranches} สาขา — เพิ่มสาขาใหม่ไม่ได้จนกว่าจะปิดบางสาขา`);
    if (plan.maxUsers !== null && usage.users > plan.maxUsers)
      warnings.push(`มีผู้ใช้ที่เปิดอยู่ ${usage.users} บัญชี เกินเพดาน ${plan.maxUsers} บัญชี — เพิ่มผู้ใช้ใหม่ไม่ได้จนกว่าจะปิดบางบัญชี`);
    if (plan.maxBillsPerDay !== null && usage.billsToday >= plan.maxBillsPerDay)
      warnings.push(`วันนี้เปิดบิลไปแล้ว ${usage.billsToday} บิล ถึงเพดาน ${plan.maxBillsPerDay} บิลต่อวัน — วันนี้จะเปิดบิลเพิ่มไม่ได้`);
    return warnings;
  }

  /** Pending renewal and usage are context for the form, not needed to edit it, so failures stay quiet. */
  private async loadShopContext(): Promise<void> {
    const tenantId = this.subscriptionTenantId;
    if (!tenantId) return;
    await this.store.run(async () => {
      const [renewals, usage] = await Promise.allSettled([
        (async () => this.api.renewals('Pending', tenantId))(),
        (async () => this.api.tenantUsage(tenantId))(),
      ]);
      this.pendingRenewal = renewals.status === 'fulfilled' ? (renewals.value[0] ?? null) : null;
      this.usage = usage.status === 'fulfilled' ? usage.value : null;
    });
  }

  /**
   * Plans the form offers: every active plan, plus the shop's current plan even if it was deactivated,
   * so its dates or status can still be changed without moving the shop to another plan.
   */
  protected get planOptions(): PlatformPlan[] {
    const currentId = this.current?.planId;
    return this.store.plans.filter((plan) => plan.isActive || plan.id === currentId);
  }

  protected hasEnded(subscription: TenantSubscription): boolean {
    return hasEnded(subscription.endsAt);
  }

  protected startDate(subscription: TenantSubscription): string {
    return bangkokDate(subscription.startsAt);
  }

  protected endDate(subscription: TenantSubscription): string {
    return subscription.endsAt ? bangkokEndDate(subscription.endsAt) : 'ไม่มีวันหมดอายุ';
  }

  protected openModal(): void {
    this.applySubscription(this.current);
    this.modalOpen = true;
  }

  protected closeModal(): void {
    this.modalOpen = false;
  }

  protected async selectSubscriptionTenant(): Promise<void> {
    // Never leave another tenant's plan in the form: saving it would assign it to this tenant.
    this.subscriptionLoadedFor = '';
    this.applySubscription(null);
    const tenantId = this.subscriptionTenantId;
    if (!tenantId) return;
    await this.store.run(async () => {
      try {
        const subscription = await this.api.subscription(tenantId);
        this.subscriptionLoadedFor = tenantId;
        this.applySubscription(subscription);
      } catch (error) {
        if (!(error instanceof HttpErrorResponse) || error.status !== 404) throw error;
        this.subscriptionLoadedFor = tenantId;
      }
    });
  }

  protected async saveSubscription(): Promise<void> {
    if (!this.subscriptionTenantId || this.subscriptionLoadedFor !== this.subscriptionTenantId) return;
    const loaded = this.loadedSubscriptionDates;
    const saved = await this.store.run(async () => {
      const updated = await this.api.assignSubscription(this.subscriptionTenantId, {
        planId: this.subscriptionForm.planId,
        // An untouched date keeps its exact instant: a trial ending at 13:23 must not be cut back to midnight.
        startsAt: this.subscriptionForm.startsAt === loaded?.startsAt ? loaded.startsAtInstant : bangkokMidnight(this.subscriptionForm.startsAt),
        endsAt: !this.subscriptionForm.endsAt ? null
          : this.subscriptionForm.endsAt === loaded?.endsAt && loaded.endsAtInstant ? loaded.endsAtInstant
            : bangkokEndOfDay(this.subscriptionForm.endsAt),
        status: this.subscriptionForm.status,
      });
      if (updated) this.applySubscription(updated);
      // The organization header and list show each shop's plan, so refresh them too.
      await this.store.reloadTenants();
    });
    if (saved) this.closeModal();
  }

  /** Shows `subscription` in the summary and the form, remembering its exact instants. */
  private applySubscription(subscription: TenantSubscription | null): void {
    if (!subscription) {
      this.current = null;
      this.loadedSubscriptionDates = null;
      this.subscriptionForm = this.emptySubscriptionForm();
      return;
    }
    this.current = subscription;
    this.subscriptionForm = {
      planId: subscription.planId,
      startsAt: bangkokDate(subscription.startsAt),
      endsAt: subscription.endsAt ? bangkokEndDate(subscription.endsAt) : '',
      status: subscription.status,
    };
    this.loadedSubscriptionDates = {
      startsAt: this.subscriptionForm.startsAt,
      endsAt: this.subscriptionForm.endsAt,
      startsAtInstant: subscription.startsAt,
      endsAtInstant: subscription.endsAt,
    };
  }

  private emptySubscriptionForm() {
    return {
      planId: this.store.activePlans[0]?.id ?? '',
      startsAt: todayInput(),
      endsAt: '',
      status: 'Active' as 'Active' | 'Cancelled',
    };
  }
}
