import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { toastInterceptor } from './interceptors/toast.interceptor';
import { provideAdminRouter } from './route-reuse';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([toastInterceptor])),
    ...provideAdminRouter(),
  ]
};
