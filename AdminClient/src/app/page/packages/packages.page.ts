import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { ActivatedRoute } from '@angular/router';
import { ModalComponent } from '../../shared/modal/modal.component';
import { AdminStore } from '../../services/admin-store';
import { bangkokDate, bangkokEndDate, bangkokEndOfDay, bangkokMidnight, todayInput } from '../../bangkok-date';
import { PlatformApi } from '../../services/platform-api';
import { PlatformPlan, Tenant } from '../../models/platform.models';

const emptyPlanForm = () => ({
  code: '', name: '', description: '', price: 0, billingCycleMonths: 1,
  maxBranches: null as number | null, maxUsers: null as number | null, maxBillsPerDay: null as number | null,
  isActive: true,
});

function limitValue(value: number | string | null): number | null {
  return value === null || value === '' ? null : Number(value);
}

/** Plan catalog plus per-tenant subscription assignment; serves both the Packages and the Service Pricing menu. */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-packages-page',
  imports: [DecimalPipe, FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent],
  templateUrl: './packages.page.html',
  styles: `
    :host { display: contents; }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; }
    .form-hint { margin: 4px 0 -4px; color: #7c8982; font-size: 13px; }
  `,
  styleUrl: '../../admin.scss',
})
export class PackagesPage implements OnInit {
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);
  protected readonly title: string = inject(ActivatedRoute).snapshot.data['title'] ?? 'Packages';

  protected planForm = emptyPlanForm();
  protected planModalOpen = false;
  protected editingPlanId = '';
  protected subscriptionModalOpen = false;
  protected subscriptionTenantName = '';
  protected subscriptionTenantId = '';
  /** Tenant whose subscription the form currently holds; saving is blocked until it matches the selection. */
  protected subscriptionLoadedFor = '';
  /** The loaded subscription's dates as shown in the form, with the exact instants they came from. */
  private loadedSubscriptionDates: { startsAt: string; endsAt: string; startsAtInstant: string; endsAtInstant: string | null } | null = null;
  protected subscriptionForm = this.emptySubscriptionForm();

  ngOnInit(): void {
    // Re-read on entry so the list reflects changes made since the page was last open.
    void this.store.run(async () => {
      await Promise.all([this.store.loadCatalog(), this.store.reloadPlans()]);
      if (!this.subscriptionForm.planId) this.subscriptionForm = this.emptySubscriptionForm();
    });
  }

  protected openPlanCreate(): void {
    this.resetPlanForm();
    this.planModalOpen = true;
  }

  protected closePlanModal(): void {
    this.planModalOpen = false;
    this.resetPlanForm();
  }

  protected editPlan(plan: PlatformPlan): void {
    this.planModalOpen = true;
    this.editingPlanId = plan.id;
    this.planForm = {
      code: plan.code,
      name: plan.name,
      description: plan.description ?? '',
      price: plan.price,
      billingCycleMonths: plan.billingCycleMonths,
      maxBranches: plan.maxBranches,
      maxUsers: plan.maxUsers,
      maxBillsPerDay: plan.maxBillsPerDay,
      isActive: plan.isActive,
    };
  }

  protected resetPlanForm(): void {
    this.editingPlanId = '';
    this.planForm = emptyPlanForm();
  }

  protected async savePlan(): Promise<void> {
    const saved = await this.store.run(async () => {
      const value = {
        ...this.planForm,
        code: this.planForm.code.trim().toUpperCase(),
        name: this.planForm.name.trim(),
        // An emptied number box is null (unlimited) or, from some browsers, '' — never send 0 for "no limit".
        maxBranches: limitValue(this.planForm.maxBranches),
        maxUsers: limitValue(this.planForm.maxUsers),
        maxBillsPerDay: limitValue(this.planForm.maxBillsPerDay),
      };
      if (this.editingPlanId) await this.api.updatePlan(this.editingPlanId, value);
      else await this.api.createPlan(value);
      await this.store.reloadPlans();
    });
    if (saved) this.closePlanModal();
  }

  protected async openSubscription(tenant: Tenant): Promise<void> {
    this.subscriptionTenantId = tenant.id;
    this.subscriptionTenantName = tenant.name;
    this.subscriptionModalOpen = true;
    await this.selectSubscriptionTenant();
  }

  protected closeSubscriptionModal(): void {
    this.subscriptionModalOpen = false;
  }

  protected async selectSubscriptionTenant(): Promise<void> {
    // Never leave the previous tenant's plan in the form: saving it would assign it to this tenant.
    this.subscriptionLoadedFor = '';
    this.loadedSubscriptionDates = null;
    this.subscriptionForm = this.emptySubscriptionForm();
    const tenantId = this.subscriptionTenantId;
    if (!tenantId) return;
    await this.store.run(async () => {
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
    const saved = await this.store.run(async () => {
      await this.api.assignSubscription(this.subscriptionTenantId, {
        planId: this.subscriptionForm.planId,
        // An untouched date keeps its exact instant: a trial ending at 13:23 must not be cut back to midnight.
        startsAt: this.subscriptionForm.startsAt === loaded?.startsAt ? loaded.startsAtInstant : bangkokMidnight(this.subscriptionForm.startsAt),
        endsAt: !this.subscriptionForm.endsAt ? null
          : this.subscriptionForm.endsAt === loaded?.endsAt && loaded.endsAtInstant ? loaded.endsAtInstant
            : bangkokEndOfDay(this.subscriptionForm.endsAt),
        status: this.subscriptionForm.status,
      });
      // The tenant table shows each shop's plan, so refresh it with the new assignment.
      await this.store.reloadTenants();
    });
    if (saved) this.closeSubscriptionModal();
  }

  protected limitLabel(limit: number | null): string {
    return limit === null ? 'ไม่จำกัด' : limit.toLocaleString('th-TH');
  }

  protected cycleLabel(months: number): string {
    return months >= 12 && months % 12 === 0 ? `${months / 12} ปี` : `${months} เดือน`;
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
