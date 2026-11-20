import { Injectable, signal } from '@angular/core';
import { ToastNotice } from '../models/toast.models';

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
