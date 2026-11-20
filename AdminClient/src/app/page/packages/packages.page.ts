import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { PlatformPlan } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { ToastService } from '../../services/toast.service';
import { ModalComponent } from '../../shared/modal/modal.component';

function limitValue(value: number | string | null): number | null {
  return value === null || value === '' ? null : Number(value);
}

export function cycleLabel(months: number): string {
  return months >= 12 && months % 12 === 0 ? `${months / 12} ปี` : `${months} เดือน`;
}

/** Platform plan catalog: create, edit and delete plans. Assigning a plan to a shop is an organization tab. */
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
  /** The system trial plan is seeded and used by signup: it can't be edited or deleted. */
  protected readonly trialCode = 'TRIAL';
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);
  private readonly toast = inject(ToastService);

  protected planForm = this.emptyPlanForm();
  protected planModalOpen = false;
  protected editingPlanId = '';

  ngOnInit(): void {
    // Re-read on entry so plans and the per-plan shop counts reflect changes made elsewhere.
    void this.store.run(async () => {
      await this.store.loadCatalog();
      await Promise.all([this.store.reloadPlans(), this.store.reloadTenants()]);
    });
  }

  /** Shops whose subscription (active or cancelled) points at this plan; such plans can't be deleted. */
  protected shopCount(plan: PlatformPlan): number {
    return this.store.tenants.filter((tenant) => tenant.planId === plan.id).length;
  }

  protected openPlanCreate(): void {
    this.editingPlanId = '';
    this.planForm = this.emptyPlanForm();
    this.planModalOpen = true;
  }

  protected editPlan(plan: PlatformPlan): void {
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
    this.planModalOpen = true;
  }

  protected closePlanModal(): void {
    this.planModalOpen = false;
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

  /** The API refuses plans a shop still uses and says how many; deactivating is the alternative. */
  protected async deletePlan(plan: PlatformPlan): Promise<void> {
    if (!confirm(`ลบแพ็กเกจ “${plan.name}” (${plan.code})?`)) return;
    const deleted = await this.store.run(async () => {
      await this.api.deletePlan(plan.id);
      await this.store.reloadPlans();
    });
    // The delete button may sit far below the page banner, so show the refusal where the admin is looking.
    // (An expired session keeps its message for the login page.)
    if (!deleted && this.store.isAuthenticated && this.store.errorMessage) {
      this.toast.show('error', this.store.errorMessage);
      this.store.errorMessage = '';
    }
  }

  protected limitLabel(limit: number | null): string {
    return limit === null ? 'ไม่จำกัด' : limit.toLocaleString('th-TH');
  }

  protected cycleLabel(months: number): string {
    return cycleLabel(months);
  }

  private emptyPlanForm() {
    return {
      code: '', name: '', description: '', price: 0, billingCycleMonths: 1,
      maxBranches: null as number | null, maxUsers: null as number | null, maxBillsPerDay: null as number | null,
      isActive: true,
    };
  }
}
