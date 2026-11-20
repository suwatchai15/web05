import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';
import { MassageApi } from '../../core/massage-api';
import { TenantUser } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

type UserForm = { email: string; password: string; role: TenantUser['role'] };

const emptyUserForm = (): UserForm => ({ email: '', password: '', role: 'Staff' });

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FormsModule, NgSelectModule, ...DATA_TABLE],
  selector: 'app-users-page',
  styles: ':host { display: contents; }',
  styleUrl: '../../workspace.scss',
  templateUrl: './users.page.html',
})
export class UsersPage implements OnInit {
  /** Sort + paging for the user table. */
  protected readonly userView = new TableView<TenantUser>({
    name: (user) => user.fullName || user.email,
    role: (user) => ({ Owner: 0, Manager: 1, Staff: 2 } as Record<string, number>)[user.role] ?? 3,
    status: (user) => user.isActive ? 0 : 1,
  });
  protected users: TenantUser[] = [];
  protected userForm = emptyUserForm();
  protected editingUserId = '';
  protected userDialogOpen = false;
  protected userDeleteTarget: TenantUser | null = null;

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
  ) {}

  ngOnInit(): void {
    if (!this.store.canManage) return;
    void this.store.run(async () => {
      [this.users] = await Promise.all([this.api.users(), this.store.reloadPlanLimits()]);
    });
  }

  protected openUserCreate(): void {
    this.store.errorMessage = '';
    this.editingUserId = '';
    this.userForm = emptyUserForm();
    this.userDialogOpen = true;
  }

  protected editUser(user: TenantUser): void {
    this.store.errorMessage = '';
    this.editingUserId = user.id;
    this.userForm = { email: user.email, password: '', role: user.role };
    this.userDialogOpen = true;
  }

  protected closeUserDialog(): void {
    this.store.errorMessage = '';
    this.userDialogOpen = false;
    this.editingUserId = '';
    this.userForm = emptyUserForm();
  }

  /** Mirrors the API: Owners manage everyone, Managers only Staff and themselves. */
  protected canManageUser(user: TenantUser): boolean {
    return this.store.currentUserRole === 'Owner' || user.role === 'Staff' || user.id === this.store.currentUserId;
  }

  /** Only Owners can give someone the Manager role (a Manager editing themselves keeps theirs). */
  protected get canAssignManager(): boolean {
    return this.store.currentUserRole === 'Owner' || this.editingUserId === this.store.currentUserId;
  }

  protected async saveUser(): Promise<void> {
    await this.store.run(async () => {
      if (this.editingUserId) {
        const update = { email: this.userForm.email, role: this.userForm.role, ...(this.userForm.password ? { password: this.userForm.password } : {}) };
        const updated = await this.api.updateUser(this.editingUserId, update);
        // Editing your own email or password revokes your token; the API returns its replacement.
        if (updated.accessToken) {
          this.api.replaceAccessToken(updated.accessToken);
          await this.store.reloadCurrentUser();
        }
      } else {
        await this.api.createUser({ ...this.userForm, role: this.userForm.role as 'Manager' | 'Staff' });
      }
      [this.users] = await Promise.all([this.api.users(), this.store.reloadPlanLimits()]);
      this.closeUserDialog();
    });
  }

  protected async toggleUserActive(user: TenantUser): Promise<void> {
    await this.store.run(async () => {
      await this.api.setUserActive(user.id, !user.isActive);
      [this.users] = await Promise.all([this.api.users(), this.store.reloadPlanLimits()]);
    });
  }

  protected openUserDeleteConfirm(user: TenantUser): void {
    this.store.errorMessage = '';
    this.userDeleteTarget = user;
  }

  protected cancelUserDelete(): void {
    if (!this.store.busy) this.userDeleteTarget = null;
  }

  protected async confirmDeleteUser(): Promise<void> {
    const user = this.userDeleteTarget;
    if (!user || user.role === 'Owner' || user.id === this.store.currentUserId) return;
    const error = await this.store.run(async () => {
      await this.api.deleteUser(user.id);
      [this.users] = await Promise.all([this.api.users(), this.store.reloadPlanLimits()]);
    });
    if (error === null) this.userDeleteTarget = null;
  }
}
