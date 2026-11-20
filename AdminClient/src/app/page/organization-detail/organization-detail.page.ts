import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { organizationTabs } from '../../app.routes';
import { Tenant } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { TenantEditModalComponent } from '../../shared/tenant-edit-modal/tenant-edit-modal.component';

/**
 * One shop: header (name, slug, plan, status, rename, suspend) and tabs for everything managed per shop.
 * Tabs that read the shop's own database are replaced by a notice while the shop is suspended,
 * because the API only opens active shops' databases.
 */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-organization-detail-page',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, TenantEditModalComponent],
  templateUrl: './organization-detail.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class OrganizationDetailPage implements OnInit {
  protected readonly store = inject(AdminStore);
  private readonly route = inject(ActivatedRoute);
  protected readonly tabs = organizationTabs;
  protected readonly tenantId = this.route.snapshot.paramMap.get('tenantId') ?? '';
  protected activeTab = this.currentTab();
  protected editing = false;

  constructor() {
    const changeDetector = inject(ChangeDetectorRef);
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(() => {
        this.activeTab = this.currentTab();
        changeDetector.markForCheck();
      });
  }

  ngOnInit(): void {
    void this.store.run(() => this.store.loadCatalog());
  }

  protected get tenant(): Tenant | undefined {
    return this.store.tenants.find((tenant) => tenant.id === this.tenantId);
  }

  protected get tabNeedsActiveShop(): boolean {
    return this.tabs.find((tab) => tab.path === this.activeTab)?.needsShopDatabase ?? false;
  }

  private currentTab(): string {
    return this.route.firstChild?.snapshot?.url?.[0]?.path ?? '';
  }
}
