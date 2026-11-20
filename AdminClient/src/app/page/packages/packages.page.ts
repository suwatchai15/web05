import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { PlatformPlan } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { ModalComponent } from '../../shared/modal/modal.component';

/** Platform plan catalog: create, edit and delete plans. Assigning a plan to a shop is an organization tab. */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-packages-page',
  imports: [DecimalPipe, FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent],
  templateUrl: './packages.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class PackagesPage implements OnInit {
  /** The system trial plan is seeded and used by signup: it can't be edited or deleted. */
  protected readonly trialCode = 'TRIAL';
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);

  protected planForm = this.emptyPlanForm();
  protected planModalOpen = false;
  protected editingPlanId = '';

  ngOnInit(): void {
    // Re-read on entry so the list reflects changes made since the page was last open.
    void this.store.run(async () => {
      await Promise.all([this.store.loadCatalog(), this.store.reloadPlans()]);
    });
  }

  /** Shops whose current plan has this name (the tenant list carries plan names, not ids). */
  protected shopCount(plan: PlatformPlan): number {
    return this.store.tenants.filter((tenant) => tenant.planName === plan.name).length;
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
      monthlyPrice: plan.monthlyPrice,
      isActive: plan.isActive,
    };
    this.planModalOpen = true;
  }

  protected closePlanModal(): void {
    this.planModalOpen = false;
  }

  protected async savePlan(): Promise<void> {
    const saved = await this.store.run(async () => {
      const value = { ...this.planForm, code: this.planForm.code.trim().toUpperCase(), name: this.planForm.name.trim() };
      if (this.editingPlanId) await this.api.updatePlan(this.editingPlanId, value);
      else await this.api.createPlan(value);
      await this.store.reloadPlans();
    });
    if (saved) this.closePlanModal();
  }

  /** The API refuses plans a shop still uses and says how many; deactivating is the alternative. */
  protected async deletePlan(plan: PlatformPlan): Promise<void> {
    if (!confirm(`ลบแพ็กเกจ “${plan.name}” (${plan.code})?`)) return;
    await this.store.run(async () => {
      await this.api.deletePlan(plan.id);
      await this.store.reloadPlans();
    });
  }

  private emptyPlanForm() {
    return { code: '', name: '', description: '', monthlyPrice: 0, isActive: true };
  }
}
