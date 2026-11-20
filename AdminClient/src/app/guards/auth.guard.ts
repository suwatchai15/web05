import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AdminStore } from '../services/admin-store';

/** Main layout: signed-out visitors go to the login page, which brings them back afterwards. */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AdminStore).isAuthenticated ||
  inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });

/** Login layout: an admin who is already signed in has nothing to do there. */
export const guestGuard: CanActivateFn = () =>
  !inject(AdminStore).isAuthenticated || inject(Router).createUrlTree(['/dashboard']);
