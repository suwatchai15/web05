import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AdminStore } from './services/admin-store';
import { ToastService } from './services/toast.service';

/** Root: toast plus the routed layout (`layout/login` or `layout/main`). */
@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrls: ['./app.scss', './admin.scss'],
  templateUrl: './app.html',
})
export class App {
  protected readonly toast = inject(ToastService);

  constructor() {
    // There is no zone.js: `store.run` re-renders the app through this view when async work settles.
    inject(AdminStore).connectView(inject(ChangeDetectorRef));
  }
}
