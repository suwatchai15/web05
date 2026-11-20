import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminStore } from '../../services/admin-store';

@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-dashboard-page',
  imports: [RouterLink],
  templateUrl: './dashboard.page.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class DashboardPage {
  protected readonly store = inject(AdminStore);
}
