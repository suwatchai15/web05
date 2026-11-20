import { inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

/**
 * The shop a tab belongs to, from the parent `organizations/:tenantId` route. Call it in a field
 * initializer of a tab component. Moving to another shop leaves the tabs (the list is a separate
 * route), so a fresh tab is created for each shop and the snapshot is enough.
 */
export function routeTenantId(): string {
  return inject(ActivatedRoute).parent?.snapshot.paramMap.get('tenantId') ?? '';
}
