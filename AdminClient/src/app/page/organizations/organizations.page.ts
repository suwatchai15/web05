import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ModalComponent } from '../../shared/modal/modal.component';
import { TenantEditModalComponent } from '../../shared/tenant-edit-modal/tenant-edit-modal.component';
import { AdminStore } from '../../services/admin-store';
import { bangkokEndOfDay, bangkokMidnight, todayInput } from '../../bangkok-date';
import { PlatformApi } from '../../services/platform-api';
import { Tenant } from '../../models/platform.models';

@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-organizations-page',
  imports: [FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent, RouterLink, TenantEditModalComponent],
  templateUrl: './organizations.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class OrganizationsPage implements OnInit {
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);
  private readonly router = inject(Router);

  protected tenantSearch = '';
  protected tenantFilter: 'all' | 'active' | 'suspended' = 'all';
  protected tenantForm = this.emptyTenantForm();
  /** Dashboard's "create shop" links here with ?new=1 to open the form straight away. */
  protected modalOpen = inject(ActivatedRoute).snapshot.queryParamMap.has('new');

  ngOnInit(): void {
    // Drop ?new=1 once it has opened the form, so a refresh doesn't open it again.
    if (this.modalOpen) {
      void this.router.navigate([], { queryParams: { new: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    void this.store.run(async () => {
      await this.store.loadCatalog();
      if (!this.tenantForm.planId) this.tenantForm.planId = this.defaultPlanId();
    });
  }

  protected get filteredTenants(): Tenant[] {
    const query = this.tenantSearch.trim().toLocaleLowerCase();
    return this.store.tenants.filter((tenant) => {
      const matchesStatus =
        this.tenantFilter === 'all' ||
        (this.tenantFilter === 'active' && tenant.isActive) ||
        (this.tenantFilter === 'suspended' && !tenant.isActive);
      const matchesSearch =
        !query ||
        tenant.name.toLocaleLowerCase().includes(query) ||
        tenant.slug.toLocaleLowerCase().includes(query);
      return matchesStatus && matchesSearch;
    });
  }

  protected openCreate(): void {
    this.tenantForm = this.emptyTenantForm();
    this.modalOpen = true;
  }

  protected closeModal(): void {
    this.modalOpen = false;
  }

  protected async createTenant(): Promise<void> {
    if (!this.tenantForm.planId) {
      this.store.errorMessage = 'กรุณาเลือกแพ็กเกจของร้าน';
      return;
    }
    let createdId = '';
    const created = await this.store.run(async () => {
      const tenant = await this.api.createTenant({
        name: this.tenantForm.name,
        slug: this.tenantForm.slug.trim().toLowerCase(),
        ownerEmail: this.tenantForm.ownerEmail.trim().toLowerCase(),
        ownerPassword: this.tenantForm.ownerPassword,
        planId: this.tenantForm.planId,
        startsAt: bangkokMidnight(this.tenantForm.startsAt),
        endsAt: this.tenantForm.endsAt ? bangkokEndOfDay(this.tenantForm.endsAt) : null,
      });
      createdId = tenant?.id ?? '';
      this.tenantForm = this.emptyTenantForm();
      await this.store.reloadTenants();
    });
    if (!created) return;
    this.closeModal();
    // Next steps (users, settings) happen on the shop's own page.
    if (createdId) void this.router.navigate(['/organizations', createdId]);
  }

  /** A suspended shop's database tabs are closed, so its link opens the subscription tab instead. */
  protected shopLink(tenant: Tenant): string[] {
    return tenant.isActive ? ['/organizations', tenant.id] : ['/organizations', tenant.id, 'subscription'];
  }

  /** Shop being renamed in the shared edit modal. */
  protected editingTenant: Tenant | null = null;

  private defaultPlanId(): string {
    return this.store.activePlans[0]?.id ?? '';
  }

  private emptyTenantForm() {
    return {
      name: '', slug: '', ownerEmail: '', ownerPassword: '',
      planId: this.defaultPlanId(),
      startsAt: todayInput(),
      endsAt: '',
    };
  }
}
