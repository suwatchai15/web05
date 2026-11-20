import { ChangeDetectionStrategy, Component, OnInit, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Tenant } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { ModalComponent } from '../modal/modal.component';

/**
 * Renames a shop. Only the name is editable: the slug is the shop's subdomain and the source of its
 * database name. Emits `closed` on cancel and after a successful save (the tenant list is reloaded first).
 */
@Component({
  selector: 'app-tenant-edit-modal',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FormsModule, RouterLink, ModalComponent],
  templateUrl: './tenant-edit-modal.component.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class TenantEditModalComponent implements OnInit {
  readonly tenant = input.required<Tenant>();
  readonly closed = output<void>();

  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);
  protected name = '';

  ngOnInit(): void {
    this.name = this.tenant().name;
  }

  protected async save(): Promise<void> {
    const tenant = this.tenant();
    const saved = await this.store.run(async () => {
      await this.api.updateTenant(tenant.id, { name: this.name.trim() });
      await this.store.reloadTenants();
    });
    if (saved) this.closed.emit();
  }
}
