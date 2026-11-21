import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';

export interface ToastNotice {
  type: 'success' | 'error';
  message: string;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly notice = signal<ToastNotice | null>(null);
  private timeoutId: ReturnType<typeof setTimeout> | undefined;

  show(type: ToastNotice['type'], message: string): void {
    if (this.timeoutId) clearTimeout(this.timeoutId);
    this.notice.set({ type, message });
    this.timeoutId = setTimeout(() => this.dismiss(), 4000);
  }

  dismiss(): void {
    if (this.timeoutId) clearTimeout(this.timeoutId);
    this.timeoutId = undefined;
    this.notice.set(null);
  }
}

export const toastInterceptor: HttpInterceptorFn = (request, next) => {
  const toast = inject(ToastService);
  const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method);
  // Signing in, signing up and redeeming the signup handoff aren't "saves", so they get no success toast.
  const isLogin = /(?:^|\/)(?:auth\/(?:login|handoff)|signup)(?:$|[?#/])/.test(request.url);

  return next(request).pipe(
    tap((event) => {
      if (event instanceof HttpResponse && isWrite && !isLogin) toast.show('success', 'บันทึกสำเร็จ');
    }),
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 400) {
        toast.show('error', badRequestMessage(error));
      }
      return throwError(() => error);
    }),
  );
};

function badRequestMessage(error: HttpErrorResponse): string {
  const payload: unknown = error.error;
  if (typeof payload === 'string') return payload;
  if (typeof payload !== 'object' || payload === null) return 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบแล้วลองอีกครั้ง';

  const body = payload as Record<string, unknown>;
  for (const key of ['error', 'detail']) {
    if (typeof body[key] === 'string' && body[key]) return body[key];
  }
  const validationErrors = body['errors'];
  if (typeof validationErrors === 'object' && validationErrors !== null) {
    const messages = Object.values(validationErrors as Record<string, unknown>)
      .flatMap((value) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
    if (messages.length) return [...new Set(messages)].join(' ');
  }
  if (typeof body['title'] === 'string' && body['title']) return body['title'];
  return 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบแล้วลองอีกครั้ง';
}
