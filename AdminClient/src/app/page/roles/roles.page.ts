import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

/** Read-only matrix of the fixed tenant roles; serves both the Roles and the Permissions menu. */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-roles-page',
  templateUrl: './roles.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class RolesPage {
  protected readonly title: string = inject(ActivatedRoute).snapshot.data['title'] ?? 'Roles';
}
