import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { toastInterceptor, ToastService } from './toast';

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
    client.post('/api/appointments', {}).subscribe();
    http.expectOne('/api/appointments').flush({ id: 'appointment' });
    expect(toast.notice()).toEqual({ type: 'success', message: 'บันทึกสำเร็จ' });

    toast.dismiss();
    client.post('/api/auth/login', {}).subscribe();
    http.expectOne('/api/auth/login').flush({ accessToken: 'token' });
    expect(toast.notice()).toBeNull();
  });

  it('shows the server validation details for HTTP 400', () => {
    let responseStatus = 0;
    client.post('/api/appointments', {}).subscribe({
      error: (error: { status: number }) => responseStatus = error.status,
    });
    http.expectOne('/api/appointments').flush(
      { errors: { StartsAt: ['เวลาอยู่นอกเวลาทำงาน'] } },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(responseStatus).toBe(400);
    expect(toast.notice()).toEqual({ type: 'error', message: 'เวลาอยู่นอกเวลาทำงาน' });
  });

  it('shows the plan-limit refusal from the API as an error toast', () => {
    client.post('/api/branches', {}).subscribe({ error: () => undefined });
    http.expectOne('/api/branches').flush(
      { error: 'แพ็กเกจ เล็ก เปิดได้สูงสุด 1 สาขา กรุณาต่ออายุเป็นแพ็กเกจที่ใหญ่ขึ้นที่หน้าตั้งค่า' },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(toast.notice()).toEqual({
      type: 'error',
      message: 'แพ็กเกจ เล็ก เปิดได้สูงสุด 1 สาขา กรุณาต่ออายุเป็นแพ็กเกจที่ใหญ่ขึ้นที่หน้าตั้งค่า',
    });
  });
});
