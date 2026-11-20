/** Which site the app was opened on, as resolved by the API from the host name (`GET /api/site`). */
export interface SiteInfo {
  /** Shops live at `<slug>.<baseDomain>`; the bare base domain is the public site with no shop. */
  baseDomain: string;
  /** Shop slug from the host name, or null on the base domain. */
  tenantSlug: string | null;
  /** Null when there is no slug or no active shop has it. */
  shopName: string | null;
}

/** Same rule as the API's shop slugs: lowercase letters, digits and inner hyphens, 1-63 characters. */
export const shopSlugPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

type PageLocation = Pick<Location, 'protocol' | 'port'>;

/** Address of a shop's app, keeping the current scheme and port (e.g. `http://baan-sabai.localhost:4200/`). */
export function shopUrl(baseDomain: string, slug: string, page: PageLocation = location): string {
  return `${page.protocol}//${slug}.${baseDomain}${page.port ? `:${page.port}` : ''}/`;
}

/** Address of the public site on the bare base domain, where shops sign up. */
export function mainSiteUrl(baseDomain: string, page: PageLocation = location): string {
  return `${page.protocol}//${baseDomain}${page.port ? `:${page.port}` : ''}/`;
}

/**
 * Takes the `#handoff=<code>` that signup appends when sending the owner to their new shop, and removes it from
 * the address bar and history so the code isn't left behind (it is single-use and short-lived anyway).
 */
export function takeHandoffCode(win: Pick<Window, 'location' | 'history'> = window): string | null {
  const code = new URLSearchParams(win.location.hash.replace(/^#/, '')).get('handoff');
  if (!code) return null;
  win.history.replaceState(win.history.state, '', `${win.location.pathname}${win.location.search}`);
  return code;
}
