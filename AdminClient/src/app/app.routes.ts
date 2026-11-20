import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './guards/auth.guard';

export type AdminView =
  | 'dashboard'
  | 'organizations'
  | 'users'
  | 'roles'
  | 'permissions'
  | 'servicePricing'
  | 'packages'
  | 'memberships'
  | 'commissionRules'
  | 'renewals';

/** URL path of each admin view. */
export const viewPaths: Record<AdminView, string> = {
  dashboard: 'dashboard',
  organizations: 'organizations',
  users: 'users',
  roles: 'roles',
  permissions: 'permissions',
  servicePricing: 'service-pricing',
  packages: 'packages',
  memberships: 'memberships',
  commissionRules: 'commission-rules',
  renewals: 'renewals',
};

export function viewFromUrl(url: string): AdminView | null {
  const path = url.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  const match = (Object.keys(viewPaths) as AdminView[]).find((view) => viewPaths[view] === path);
  return match ?? null;
}

const rolesPage = () => import('./page/roles/roles.page').then((m) => m.RolesPage);
const packagesPage = () => import('./page/packages/packages.page').then((m) => m.PackagesPage);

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
        path: viewPaths.users,
        loadComponent: () => import('./page/users/users.page').then((m) => m.UsersPage),
      },
      { path: viewPaths.roles, loadComponent: rolesPage, data: { title: 'Roles' } },
      { path: viewPaths.permissions, loadComponent: rolesPage, data: { title: 'Permissions' } },
      { path: viewPaths.servicePricing, loadComponent: packagesPage, data: { title: 'Subscriptions' } },
      { path: viewPaths.packages, loadComponent: packagesPage, data: { title: 'Packages' } },
      {
        path: viewPaths.memberships,
        loadComponent: () => import('./page/memberships/memberships.page').then((m) => m.MembershipsPage),
      },
      {
        path: viewPaths.renewals,
        loadComponent: () => import('./page/renewals/renewals.page').then((m) => m.RenewalsPage),
      },
      {
        path: viewPaths.commissionRules,
        loadComponent: () =>
          import('./page/commission-rules/commission-rules.page').then((m) => m.CommissionRulesPage),
      },
    ],
  },
  { path: '**', redirectTo: viewPaths.dashboard },
];
