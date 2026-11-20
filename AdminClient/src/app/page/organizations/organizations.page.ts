import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ModalComponent } from '../../shared/modal/modal.component';
import { AdminStore } from '../../services/admin-store';
import { bangkokEndOfDay, bangkokMidnight, todayInput } from '../../bangkok-date';
import { PlatformApi } from '../../services/platform-api';
import { Tenant } from '../../models/platform.models';

@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-organizations-page',
  imports: [FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent, RouterLink],
  templateUrl: './organizations.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class OrganizationsPage implements OnInit {
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);

  protected tenantSearch = '';
  protected tenantFilter: 'all' | 'active' | 'suspended' = 'all';
  protected tenantForm = this.emptyTenantForm();
  /** Dashboard's "create shop" links here with ?new=1 to open the form straight away. */
  protected modalOpen = inject(ActivatedRoute).snapshot.queryParamMap.has('new');

  ngOnInit(): void {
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
    const created = await this.store.run(async () => {
      await this.api.createTenant({
        name: this.tenantForm.name,
        slug: this.tenantForm.slug.trim().toLowerCase(),
        ownerEmail: this.tenantForm.ownerEmail.trim().toLowerCase(),
        ownerPassword: this.tenantForm.ownerPassword,
        planId: this.tenantForm.planId,
        startsAt: bangkokMidnight(this.tenantForm.startsAt),
        endsAt: this.tenantForm.endsAt ? bangkokEndOfDay(this.tenantForm.endsAt) : null,
      });
      this.tenantForm = this.emptyTenantForm();
      await this.store.reloadTenants();
    });
    if (created) this.closeModal();
  }

  /** Only the name is editable: the slug is the shop's subdomain and the source of its database name. */
  protected editingTenant: Tenant | null = null;
  protected editForm = { name: '' };

  protected editTenant(tenant: Tenant): void {
    this.editingTenant = tenant;
    this.editForm = { name: tenant.name };
  }

  protected closeEdit(): void {
    this.editingTenant = null;
  }

  protected async saveTenant(): Promise<void> {
    const tenant = this.editingTenant;
    if (!tenant) return;
    const saved = await this.store.run(async () => {
      await this.api.updateTenant(tenant.id, { name: this.editForm.name.trim() });
      await this.store.reloadTenants();
    });
    if (saved) this.closeEdit();
  }

  protected async toggleTenantActive(tenant: Tenant): Promise<void> {
    const action = tenant.isActive ? 'ระงับ' : 'เปิดใช้งาน';
    if (!confirm(`${action}ร้าน “${tenant.name}”?`)) return;
    await this.store.run(async () => {
      await this.api.setTenantActive(tenant.id, !tenant.isActive);
      await this.store.reloadTenants();
    });
  }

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
