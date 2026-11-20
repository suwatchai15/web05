# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository overview

Multi-tenant SaaS for massage shops (multiple shops, multiple branches per shop). The repository README is in Thai; UI strings throughout the clients are Thai.

| Folder | What it is |
| --- | --- |
| `WebApi/MassagePlatform.WebApi` | ASP.NET Core Web API on .NET 10, EF Core + PostgreSQL (Npgsql), JWT auth |
| `WebApi/MassagePlatform.WebApi.Tests` | xUnit tests |
| `WebApi/GeneratePlatformPasswordHash` | Console tool that hashes the platform admin password for local config |
| `WebClient/` | Angular 22 shop front-of-house app (POS, booking, rooms, staff, customers, branches, users) |
| `AdminClient/` | Angular 22 platform-admin app (creates tenants and owner accounts) |
| `Massage Shop POS System/` | Separate Figma Make prototype (React 19 + Vite + Tailwind v4, pnpm). Has its own `CLAUDE.md`/`AGENTS.md`; not wired to the API |

`MassagePlatform.slnx` at the root contains the .NET projects.

## Commands

API (needs PostgreSQL running and the `massage_platform` catalog database created, e.g. `createdb -h localhost -U postgres massage_platform`):

```powershell
dotnet run --project WebApi\MassagePlatform.WebApi --urls "http://localhost:5080"
dotnet run --project WebApi\GeneratePlatformPasswordHash      # produce Platform:AdminPasswordHash
dotnet test MassagePlatform.slnx
dotnet test MassagePlatform.slnx --filter "FullyQualifiedName~StaffScheduleRulesTests"   # single test class
```

Angular clients (run from `WebClient/` or `AdminClient/`; dev server on 4200 proxies `/api` to `http://localhost:5080` via `proxy.conf.json`, keeping the `Host` header). Open a shop at `http://<slug>.localhost:4200/`; plain `http://localhost:4200/` is the main domain (shop-code form and signup):

```powershell
npm install
npm start
npm run build
npm test -- --watch=false                      # Vitest via @angular/build:unit-test
npm test -- --watch=false --include src/app/massage-api.spec.ts   # single spec file
```

EF Core migrations — the design-time factories in `Data/DesignTimeDbContextFactories.cs` read connection strings from environment variables, not appsettings:

```powershell
$env:ConnectionStrings__Platform = "..."; dotnet ef migrations add <Name> --project WebApi\MassagePlatform.WebApi --context PlatformDbContext --output-dir Data/Migrations/Platform
$env:TenantDatabase__AdminConnectionString = "..."; dotnet ef migrations add <Name> --project WebApi\MassagePlatform.WebApi --context TenantDbContext --output-dir Data/Migrations/Tenant
```

## Configuration

`Program.cs` fails fast unless these are set: `ConnectionStrings:Platform`, `TenantDatabase:AdminConnectionString`, `Jwt:SigningKey` (≥ 32 UTF-8 bytes), `Jwt:Issuer`, `Jwt:Audience`, `Platform:AdminUsername`, `Platform:AdminPasswordHash`, `Tenancy:BaseDomain` (defaults to `localhost` in `appsettings.json`; set the real domain in production). Put local values only in `WebApi/MassagePlatform.WebApi/appsettings.Development.json` (git-ignored). Do not ask the user to paste connection strings, keys or hashes into chat. If porting config from the user's `web02` project: `ConnectionStrings:Catalog` → `ConnectionStrings:Platform` (but use the separate `massage_platform` DB, never `restaurantos_catalog`), `Tenancy:AdminConnection` → `TenantDatabase:AdminConnectionString`, and generate a new JWT signing key rather than reusing web02's dev key.

## Architecture

### Database-per-tenant

- **Platform catalog** (`PlatformDbContext`): tenants (slug → database name), platform credentials. Migrations in `Data/Migrations/Platform`.
- **Tenant databases** (`TenantDbContext`): one PostgreSQL database per shop holding branches, services, staff, rooms, customers, appointments, staff schedules, sales, users. Migrations in `Data/Migrations/Tenant`.
- `TenantProvisioner` creates a new tenant database and migrates it when the platform admin creates a shop.
- On startup, `Program.cs` migrates the catalog **and every active tenant database**, so a new tenant migration is applied to all shops at next API start.

### Request pipeline / tenant resolution

`UseAuthentication` → `TenantResolutionMiddleware` → `UseAuthorization`. Each shop is served at `<slug>.<Tenancy:BaseDomain>`. For every route except `/api/platform`, `/api/health`, `/openapi`, `/api/signup` and `/api/site`, the middleware takes the shop slug from the request host (`Tenancy/TenantHost.cs`; `X-Forwarded-Host` is honored only from known proxies), looks up the active tenant in the catalog, rejects the request if the JWT's `tenant_id` claim doesn't match, then sets the scoped `TenantScope`. `TenantDbContext` is built from `TenantScope.DatabaseName`; resolving it before tenant resolution throws. Tenant controllers use `[Authorize(Roles = "Owner,Manager,Staff")]`; platform endpoints use the `PlatformAdmin` role.

**Plans and renewals.** A plan (`PlatformPlan`) has a price per billing cycle (`BillingCycleMonths`) and optional limits — `MaxBranches`, `MaxUsers` (active users), `MaxBillsPerDay` (sales per Bangkok calendar day, all branches) — that `Services/PlanLimits.cs` enforces when a branch, user or sale is created (null = unlimited; the built-in TRIAL plan has none and is never offered for renewal). Shops see their plan and ask to renew at `api/subscription` (settings page); a request (`RenewalRequest`, one pending per shop) never extends anything by itself. The platform admin confirms it at `api/platform/renewals/{id}/confirm` after checking the payment, which switches the plan and extends `EndsAt` (`Services/RenewalPeriods.cs`: added to the current end, or from today if expired). An expired shop is blocked by the middleware like any other request, so renewals happen before expiry or through the admin. A request can carry a payment slip (JPG/PNG/WebP/PDF ≤ 5 MB, type checked from the file's first bytes), stored as a file named by the request id under `Storage:RenewalSlipsPath` (default `App_Data/renewal-slips`, git-ignored; keep it on persistent storage in production) by `Services/RenewalSlipStore.cs`.

Business rules enforced server-side (not just in the UI): no double-booking of a room or therapist, and appointments must fall entirely within the therapist's working hours (weekly shifts + per-date exceptions, see `Services/StaffScheduleRules.cs`) in the branch's time zone.

### WebClient

- **Shell + routed pages.** `app.ts`/`app.html` is the shell: tenant login, sidebar/topbar, branch picker dialog, and a `<router-outlet>` rendered only once `store.workspaceLoaded`. Each menu is a lazily loaded page in `pages/<name>/<name>.page.ts|html`; `app.routes.ts` tags each route with `data.section`, which the shell copies into `store.activeSection` on `ResolveEnd` (before the page activates). Adding a menu = `Section` type in `workspace.store.ts` + shell `sections` list + route + page.
- **`core/workspace.store.ts` (`WorkspaceStore`)** holds everything shared across pages: session/user/role, reference data (branches, services, staff, rooms, customers), `selectedBranchId`, the global `selectedDate`, the selected-date `appointments`, `busy`/`errorMessage`, and lookup helpers (`customerName()` etc.). Wrap async work in `store.run(...)` — it drives `busy`, maps HTTP errors to Thai messages, and triggers change detection. Pages own their section-specific state and reload it when `store.branchChanged` emits.
- **Zoneless change detection.** There is no zone.js; the shell registers its `ChangeDetectorRef` via `store.connectView`, and `store.run` calls it when async work settles. Mutate page state inside `run` (or synchronously in an event handler) or it won't render.
- **`core/pos-session.ts` (`PosSession`)** keeps the POS cart across navigation and carries a booking from the Booking page to POS for payment (`startCheckout`).
- **Shop from the host name.** On startup the shell calls `GET /api/site` (`store.site`) to learn whether it is on a shop subdomain, an unknown shop, or the main domain, and shows the shop login, a not-found page, or a shop-code form that redirects to `<slug>.<baseDomain>`. Signup runs on the main domain; since session storage is per host, it redirects to the new shop with `#handoff=<code>`, a single-use 5-minute code (`HandoffCodes` table, hash only) that the shop app exchanges at `POST /api/auth/handoff`. Helpers are in `core/shop-host.ts`.
- `core/massage-api.ts` (`MassageApi`) is the API client: promise-based (`firstValueFrom`), stores the access token in `sessionStorage` (`massage.accessToken`) and attaches `Authorization` on every call; the API derives the shop from the host, so there is no tenant header. The selected branch is persisted as `massage.branchId`. Models are in `core/models.ts`.
- **Styles.** `src/styles.scss` is global. `src/app/workspace.scss` is included by the shell and by every page/shared component via `styleUrl`, so its rules stay view-encapsulated (the specificity it relies on to override `styles.scss`). Pages use `:host { display: contents; }` so the host element doesn't affect layout. New components that render workspace markup must include `workspace.scss` too.

### AdminClient

Layouts + routed pages, talking to `/api/platform` through `services/platform-api.ts` (models in `models/`). `app.ts`/`app.html` is only the toast and a `<router-outlet>` for a layout: `layout/login` (`/login`, `guestGuard`) and `layout/main` (sidebar, topbar, error banner and the page outlet, `authGuard` in `guards/auth.guard.ts`, which redirects to `/login?returnUrl=…`; an expired session in `store.run` does the same). The sidebar has three menus (`viewPaths` in `app.routes.ts`): Dashboard, Organizations and Packages (plan catalog CRUD). Everything managed per shop lives under `organizations/:tenantId` (`page/organization-detail`), whose tabs (`organizationTabs`) are child routes: users (plus the fixed role table), subscription, memberships, commission-rules; tabs read the shop id with `routeTenantId()`, and tabs with `needsShopDatabase` show a notice for suspended shops because the API only opens active shops' databases. `route-reuse.ts` (`provideAdminRouter`, used by the app and tests) recreates a route when its params change, so moving between shops never shows the previous shop. Old menu URLs (`/users`, `/memberships`, `/service-pricing`, …) redirect. Pages are lazily loaded from `src/app/page/<name>/<name>.page.ts|html`; add/edit forms use `shared/modal`, and renaming a shop uses `shared/tenant-edit-modal`. `services/admin-store.ts` (`AdminStore`) holds the session, tenant/plan catalog and busy/error state; wrap async work in `store.run(...)`, which re-renders the zoneless shell when it settles. Bangkok date helpers are in `bangkok-date.ts`; `ToastService` is in `services/`, its HTTP interceptor in `interceptors/`. Angular 22 defaults components to OnPush, and `store.run` only re-renders from the root, so every layout/page must declare `changeDetection: ChangeDetectionStrategy.Eager` (as WebClient pages do) or async results such as login errors never render. Styles shared by the shell and pages live in `admin.scss` (pages include it via `styleUrl` with `:host { display: contents; }`); `app.scss` holds only the shell's `:host`.

## Repo hygiene

Root and per-app `*.stdout.log` / `*.stderr.log` files and `tmp-api-build/` (compiled DLLs) have been committed by accident in recent commits; don't add more, and don't treat them as source.
