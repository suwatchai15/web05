import { EnvironmentProviders, Provider } from '@angular/core';
import { ActivatedRouteSnapshot, BaseRouteReuseStrategy, RouteReuseStrategy, provideRouter } from '@angular/router';
import { routes } from './app.routes';

/**
 * Angular reuses a component when only its route params change, so `/organizations/a/users` →
 * `/organizations/b/users` would keep showing shop a (pages read the shop id once). Recreating the
 * route, and with it every child tab, whenever its params change keeps each page tied to one shop.
 */
export class ParamAwareReuseStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return future.routeConfig === current.routeConfig && sameParams(future.params, current.params);
  }
}

function sameParams(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** Router setup shared by the app and its tests. */
export function provideAdminRouter(): (Provider | EnvironmentProviders)[] {
  return [provideRouter(routes), { provide: RouteReuseStrategy, useClass: ParamAwareReuseStrategy }];
}
