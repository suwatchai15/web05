import { ChangeDetectorRef, Component } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MassageApi } from '../../core/massage-api';
import { WorkspaceStore } from '../../core/workspace.store';

@Component({
  imports: [FormsModule],
  selector: 'app-signup-page',
  styleUrl: './signup.page.scss',
  templateUrl: './signup.page.html',
})
export class SignupPage {
  protected form = {
    businessName: '',
    ownerName: '',
    email: '',
    phoneNumber: '',
    password: '',
    confirmPassword: '',
  };
  protected busy = false;
  protected errorMessage = '';

  constructor(
    private readonly api: MassageApi,
    private readonly store: WorkspaceStore,
    private readonly router: Router,
    private readonly changeDetector: ChangeDetectorRef,
  ) {}

  protected async submit(): Promise<void> {
    this.errorMessage = '';
    if (this.form.password !== this.form.confirmPassword) {
      this.errorMessage = 'รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน';
      return;
    }

    this.busy = true;
    try {
      await this.api.trialSignup({
        businessName: this.form.businessName.trim(),
        ownerName: this.form.ownerName.trim(),
        email: this.form.email.trim(),
        phoneNumber: this.form.phoneNumber.trim(),
        password: this.form.password,
      });
      await this.store.restoreSession();
      if (this.store.isAuthenticated) {
        await this.router.navigateByUrl('/');
      } else {
        this.errorMessage = this.store.errorMessage || 'สร้างบัญชีสำเร็จ แต่เข้าสู่ระบบไม่สำเร็จ กรุณาลองเข้าสู่ระบบอีกครั้ง';
      }
    } catch (error) {
      this.errorMessage = error instanceof HttpErrorResponse && error.status === 400
        ? ''
        : this.errorText(error);
    } finally {
      this.busy = false;
      this.changeDetector.markForCheck();
    }
  }

  private errorText(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const message = typeof error.error?.error === 'string' ? error.error.error : '';
      if (message) return message;
      if (error.status === 0) return 'เชื่อมต่อระบบไม่ได้ กรุณาลองใหม่อีกครั้ง';
      if (error.status === 429) return 'สมัครบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่';
      return `สมัครไม่สำเร็จ (HTTP ${error.status})`;
    }
    return error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
  }
}
