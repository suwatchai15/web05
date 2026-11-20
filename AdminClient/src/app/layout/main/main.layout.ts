import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AdminStore } from '../../services/admin-store';
import { AdminView, viewFromUrl, viewPaths } from '../../app.routes';

const usersAccessViews: AdminView[] = ['users', 'roles', 'permissions'];
const pricingViews: AdminView[] = ['servicePricing', 'packages', 'renewals', 'memberships', 'commissionRules'];

/** Signed-in layout: sidebar, topbar and error banner around the routed page. */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-main-layout',
  imports: [RouterOutlet],
  templateUrl: './main.layout.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class MainLayout implements OnInit {
  protected readonly store = inject(AdminStore);
  private readonly router = inject(Router);

  protected activeView: AdminView = 'dashboard';
  protected usersAccessExpanded = false;
  protected pricingExpanded = false;

  constructor() {
    const changeDetector = inject(ChangeDetectorRef);
    this.highlight(viewFromUrl(this.router.url) ?? 'dashboard');
    // The URL picks the page, so back/forward also moves the sidebar highlight.
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((event) => {
        const view = viewFromUrl(event.urlAfterRedirects) ?? 'dashboard';
        if (view === this.activeView) return;
        this.highlight(view);
        changeDetector.markForCheck();
      });
  }

  protected get usersAccessActive(): boolean {
    return usersAccessViews.includes(this.activeView);
  }

  protected get pricingActive(): boolean {
    return pricingViews.includes(this.activeView);
  }

  ngOnInit(): void {
    void this.store.run(() => this.store.loadCatalog());
  }

  protected selectView(view: AdminView): void {
    // Highlight right away; the page itself renders once navigation finishes.
    this.highlight(view);
    this.store.errorMessage = '';
    void this.router.navigate(['/', viewPaths[view]]);
  }

  protected logout(): void {
    this.store.logout();
    void this.router.navigate(['/login']);
  }

  private highlight(view: AdminView): void {
    this.activeView = view;
    this.usersAccessExpanded = usersAccessViews.includes(view);
    this.pricingExpanded = pricingViews.includes(view);
  }
}
