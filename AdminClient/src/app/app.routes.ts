import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './guards/auth.guard';

/** Sidebar menus. Shop-level work (users, subscription, memberships, commission) lives inside an organization. */
export type AdminView = 'dashboard' | 'organizations' | 'packages' | 'renewals';

export const viewPaths: Record<AdminView, string> = {
  dashboard: 'dashboard',
  organizations: 'organizations',
  packages: 'packages',
  renewals: 'renewals',
};

/** The sidebar menu a URL belongs to, from its first path segment (`/organizations/<id>/users` → organizations). */
export function viewFromUrl(url: string): AdminView | null {
  const first = url.split(/[?#]/)[0].replace(/^\/+/, '').split('/')[0];
  const match = (Object.keys(viewPaths) as AdminView[]).find((view) => viewPaths[view] === first);
  return match ?? null;
}

/** Tabs of one organization; `needsShopDatabase` tabs read the shop's own database, which a suspended shop can't open. */
export const organizationTabs = [
  { path: 'users', label: 'ผู้ใช้', needsShopDatabase: true },
  { path: 'subscription', label: 'แพ็กเกจ', needsShopDatabase: false },
  { path: 'memberships', label: 'ระดับสมาชิก', needsShopDatabase: true },
  { path: 'commission-rules', label: 'คอมมิชชัน', needsShopDatabase: true },
] as const;

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./layout/login/login.layout').then((m) => m.LoginLayout),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/main/main.layout').then((m) => m.MainLayout),
    children: [
      { path: '', pathMatch: 'full', redirectTo: viewPaths.dashboard },
      {
        path: viewPaths.dashboard,
        loadComponent: () => import('./page/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: viewPaths.organizations,
        loadComponent: () => import('./page/organizations/organizations.page').then((m) => m.OrganizationsPage),
      },
      {
        path: `${viewPaths.organizations}/:tenantId`,
        loadComponent: () =>
          import('./page/organization-detail/organization-detail.page').then((m) => m.OrganizationDetailPage),
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'users' },
          {
            path: 'users',
            loadComponent: () => import('./page/users/users.page').then((m) => m.UsersPage),
          },
          {
            path: 'subscription',
            loadComponent: () =>
              import('./page/subscription/subscription.page').then((m) => m.SubscriptionPage),
          },
          {
            path: 'memberships',
            loadComponent: () => import('./page/memberships/memberships.page').then((m) => m.MembershipsPage),
          },
          {
            path: 'commission-rules',
            loadComponent: () =>
              import('./page/commission-rules/commission-rules.page').then((m) => m.CommissionRulesPage),
          },
          { path: '**', redirectTo: 'users' },
        ],
      },
      {
        path: viewPaths.packages,
        loadComponent: () => import('./page/packages/packages.page').then((m) => m.PackagesPage),
      },
      {
        path: viewPaths.renewals,
        loadComponent: () => import('./page/renewals/renewals.page').then((m) => m.RenewalsPage),
      },
      // Old menu URLs: shop-level pages now live inside an organization, plan pricing under Packages.
      { path: 'service-pricing', redirectTo: viewPaths.packages },
      { path: 'users', redirectTo: viewPaths.organizations },
      { path: 'roles', redirectTo: viewPaths.organizations },
      { path: 'permissions', redirectTo: viewPaths.organizations },
      { path: 'memberships', redirectTo: viewPaths.organizations },
      { path: 'commission-rules', redirectTo: viewPaths.organizations },
    ],
  },
  { path: '**', redirectTo: viewPaths.dashboard },
];
