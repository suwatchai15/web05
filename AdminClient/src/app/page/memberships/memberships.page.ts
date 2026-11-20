import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { ModalComponent } from '../../shared/modal/modal.component';
import { routeTenantId } from '../organization-detail/route-tenant-id';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { PlatformMembershipTier } from '../../models/platform.models';

@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-memberships-page',
  imports: [FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent],
  templateUrl: './memberships.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class MembershipsPage implements OnInit {
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);

  protected readonly selectedMembershipTenantId = routeTenantId();
  protected membershipTiers: PlatformMembershipTier[] = [];
  protected modalOpen = false;
  protected editingMembershipTierId = '';
  protected membershipTierForm = { name: '', pointsPer100Baht: 1, bahtPerPoint: 1, isActive: true };

  ngOnInit(): void {
    void this.selectMembershipTenant();
  }

  protected async selectMembershipTenant(): Promise<void> {
    this.membershipTiers = [];
    this.closeModal();
    if (!this.selectedMembershipTenantId) return;
    const tenantId = this.selectedMembershipTenantId;
    await this.store.run(async () => {
      const tiers = await this.api.membershipTiers(tenantId);
      if (this.selectedMembershipTenantId === tenantId) this.membershipTiers = tiers;
    });
  }

  protected openCreate(): void {
    this.resetMembershipTierForm();
    this.modalOpen = true;
  }

  protected closeModal(): void {
    this.modalOpen = false;
    this.resetMembershipTierForm();
  }

  protected editMembershipTier(tier: PlatformMembershipTier): void {
    this.modalOpen = true;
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
    const tenantId = this.selectedMembershipTenantId;
    if (!tenantId) return;
    const saved = await this.store.run(async () => {
      if (this.editingMembershipTierId) {
        await this.api.updateMembershipTier(tenantId, this.editingMembershipTierId, this.membershipTierForm);
      } else {
        await this.api.createMembershipTier(tenantId, this.membershipTierForm);
      }
      this.membershipTiers = await this.api.membershipTiers(tenantId);
    });
    if (saved) this.closeModal();
  }
}
