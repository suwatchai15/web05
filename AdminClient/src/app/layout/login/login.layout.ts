import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AdminStore } from '../../services/admin-store';
import { viewPaths } from '../../app.routes';

/** Platform admin sign-in; after login, returns to the page the guard sent the admin away from. */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-login-layout',
  imports: [FormsModule],
  templateUrl: './login.layout.html',
  styles: ':host { display: contents; }',
  styleUrl: '../../admin.scss',
})
export class LoginLayout {
  protected readonly store = inject(AdminStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected loginForm = { username: '', password: '' };

  protected async login(): Promise<void> {
    await this.store.login(this.loginForm.username, this.loginForm.password);
    if (!this.store.isAuthenticated) return;
    await this.router.navigateByUrl(safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl')));
  }
}

/** Only follow an in-app path, so a crafted link can't send the admin to another site after login. */
function safeReturnUrl(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/login')
    ? value
    : `/${viewPaths.dashboard}`;
}
