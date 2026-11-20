import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { ModalComponent } from '../../shared/modal/modal.component';
import { routeTenantId } from '../organization-detail/route-tenant-id';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { PlatformTenantUser } from '../../models/platform.models';

@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-users-page',
  imports: [FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent],
  templateUrl: './users.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class UsersPage implements OnInit {
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);

  protected readonly selectedUserTenantId = routeTenantId();
  protected tenantUsers: PlatformTenantUser[] = [];
  protected modalOpen = false;
  protected editingTenantUserId = '';
  protected tenantUserForm = { email: '', password: '', role: 'Staff' as PlatformTenantUser['role'] };

  /** Active users against the shop's plan ceiling (null when the plan has no user limit). */
  protected get userLimit(): { active: number; max: number } | null {
    const planId = this.store.tenants.find((tenant) => tenant.id === this.selectedUserTenantId)?.planId;
    const max = this.store.plans.find((plan) => plan.id === planId)?.maxUsers;
    if (max === null || max === undefined) return null;
    return { active: this.tenantUsers.filter((user) => user.isActive).length, max };
  }

  ngOnInit(): void {
    void this.selectUserTenant();
  }

  protected async selectUserTenant(): Promise<void> {
    this.tenantUsers = [];
    this.closeModal();
    if (!this.selectedUserTenantId) return;
    const tenantId = this.selectedUserTenantId;
    await this.store.run(async () => {
      const users = await this.api.tenantUsers(tenantId);
      // Drop a late response for a tenant the admin has already switched away from.
      if (this.selectedUserTenantId === tenantId) this.tenantUsers = users;
    });
  }

  protected openCreate(): void {
    this.resetTenantUserForm();
    this.modalOpen = true;
  }

  protected editTenantUser(user: PlatformTenantUser): void {
    this.editingTenantUserId = user.id;
    this.tenantUserForm = { email: user.email, password: '', role: user.role };
    this.modalOpen = true;
  }

  protected closeModal(): void {
    this.modalOpen = false;
    this.resetTenantUserForm();
  }

  protected resetTenantUserForm(): void {
    this.editingTenantUserId = '';
    this.tenantUserForm = { email: '', password: '', role: 'Staff' };
  }

  protected async saveTenantUser(): Promise<void> {
    const tenantId = this.selectedUserTenantId;
    if (!tenantId) return;
    const saved = await this.store.run(async () => {
      const email = this.tenantUserForm.email.trim().toLowerCase();
      if (this.editingTenantUserId) {
        await this.api.updateTenantUser(tenantId, this.editingTenantUserId, {
          email,
          role: this.tenantUserForm.role,
          ...(this.tenantUserForm.password ? { password: this.tenantUserForm.password } : {}),
        });
      } else {
        await this.api.createTenantUser(tenantId, {
          email,
          password: this.tenantUserForm.password,
          role: this.tenantUserForm.role === 'Manager' ? 'Manager' : 'Staff',
        });
      }
      this.tenantUsers = await this.api.tenantUsers(tenantId);
    });
    if (saved) this.closeModal();
  }

  protected async toggleTenantUser(user: PlatformTenantUser): Promise<void> {
    const tenantId = this.selectedUserTenantId;
    await this.store.run(async () => {
      await this.api.setTenantUserActive(tenantId, user.id, !user.isActive);
      this.tenantUsers = await this.api.tenantUsers(tenantId);
    });
  }
}
