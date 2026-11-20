import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { ModalComponent } from '../../shared/modal/modal.component';
import { routeTenantId } from '../organization-detail/route-tenant-id';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { PlatformCommissionOptions, PlatformCommissionRule } from '../../models/platform.models';

@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-commission-rules-page',
  imports: [FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent],
  templateUrl: './commission-rules.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class CommissionRulesPage implements OnInit {
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);

  protected readonly selectedCommissionTenantId = routeTenantId();
  protected commissionOptions: PlatformCommissionOptions = { branches: [], services: [], staff: [] };
  protected commissionRules: PlatformCommissionRule[] = [];
  protected modalOpen = false;
  protected editingCommissionRuleId = '';
  protected commissionRuleForm = this.emptyRuleForm();

  ngOnInit(): void {
    void this.selectCommissionTenant();
  }

  protected async selectCommissionTenant(): Promise<void> {
    this.commissionRules = [];
    this.commissionOptions = { branches: [], services: [], staff: [] };
    this.closeModal();
    if (!this.selectedCommissionTenantId) return;
    const tenantId = this.selectedCommissionTenantId;
    await this.store.run(async () => {
      const [options, rules] = await Promise.all([
        this.api.commissionOptions(tenantId),
        this.api.commissionRules(tenantId),
      ]);
      if (this.selectedCommissionTenantId !== tenantId) return;
      this.commissionOptions = options;
      this.commissionRules = rules;
    });
  }

  protected openCreate(): void {
    this.resetCommissionRuleForm();
    this.modalOpen = true;
  }

  protected closeModal(): void {
    this.modalOpen = false;
    this.resetCommissionRuleForm();
  }

  protected editCommissionRule(rule: PlatformCommissionRule): void {
    this.modalOpen = true;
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
    this.commissionRuleForm = this.emptyRuleForm();
  }

  protected async saveCommissionRule(): Promise<void> {
    const tenantId = this.selectedCommissionTenantId;
    if (!tenantId) return;
    const saved = await this.store.run(async () => {
      const value = {
        ...this.commissionRuleForm,
        branchId: this.commissionRuleForm.branchId || null,
        serviceId: this.commissionRuleForm.serviceId || null,
        staffId: this.commissionRuleForm.staffId || null,
      };
      if (this.editingCommissionRuleId) {
        await this.api.updateCommissionRule(tenantId, this.editingCommissionRuleId, value);
      } else {
        await this.api.createCommissionRule(tenantId, value);
      }
      this.commissionRules = await this.api.commissionRules(tenantId);
    });
    if (saved) this.closeModal();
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
    await this.store.run(async () => {
      await this.api.deleteCommissionRule(tenantId, rule.id);
      if (this.editingCommissionRuleId === rule.id) this.resetCommissionRuleForm();
      const rules = await this.api.commissionRules(tenantId);
      if (this.selectedCommissionTenantId === tenantId) this.commissionRules = rules;
    });
  }

  /** Name of a filter option; an empty filter applies to every value, and a missing one was deactivated. */
  protected optionName(options: { id: string; name: string }[], id: string | null): string {
    return id ? options.find((option) => option.id === id)?.name ?? 'รายการที่ปิดใช้งาน' : 'ทุกค่า';
  }

  private emptyRuleForm() {
    return {
      name: '', branchId: '', serviceId: '', staffId: '',
      calculationType: 'Percent' as 'Percent' | 'Fixed', value: 0, priority: 0, isActive: true,
    };
  }
}
