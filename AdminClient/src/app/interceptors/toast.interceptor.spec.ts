import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { toastInterceptor } from './toast.interceptor';
import { ToastService } from '../services/toast.service';

describe('toastInterceptor', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let toast: ToastService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([toastInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    toast = TestBed.inject(ToastService);
  });

  afterEach(() => {
    http.verify();
    toast.dismiss();
  });

  it('shows a success toast for a saved change but not for login', () => {
    client.put('/api/platform/plans/plan-1', {}).subscribe();
    http.expectOne('/api/platform/plans/plan-1').flush({ id: 'plan-1' });
    expect(toast.notice()).toEqual({ type: 'success', message: 'บันทึกสำเร็จ' });

    toast.dismiss();
    client.post('/api/platform/auth/login', {}).subscribe();
    http.expectOne('/api/platform/auth/login').flush({ accessToken: 'token' });
    expect(toast.notice()).toBeNull();
  });

  it('shows the server validation details for HTTP 400', () => {
    let responseStatus = 0;
    client.post('/api/platform/plans', {}).subscribe({
      error: (error: { status: number }) => responseStatus = error.status,
    });
    http.expectOne('/api/platform/plans').flush(
      { errors: { Name: ['กรุณาระบุชื่อแพ็กเกจ'] } },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(responseStatus).toBe(400);
    expect(toast.notice()).toEqual({ type: 'error', message: 'กรุณาระบุชื่อแพ็กเกจ' });
  });
});
