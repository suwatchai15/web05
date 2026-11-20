import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { PlatformPlan } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { ToastService } from '../../services/toast.service';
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

  private emptyPlanForm() {
    return { code: '', name: '', description: '', monthlyPrice: 0, isActive: true };
  }
}
