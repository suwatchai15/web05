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
  /** Set once the shop exists; the owner must see its shop code, which the login form asks for. */
  protected created: { businessName: string; tenantSlug: string; ownerEmail: string; trialEndsAt: string | null } | null = null;
  protected copied = false;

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
      const result = await this.api.trialSignup({
        businessName: this.form.businessName.trim(),
        ownerName: this.form.ownerName.trim(),
        email: this.form.email.trim(),
        phoneNumber: this.form.phoneNumber.trim(),
        password: this.form.password,
      });
      this.created = {
        businessName: result.businessName,
        tenantSlug: result.tenantSlug,
        ownerEmail: result.ownerEmail,
        trialEndsAt: result.trialEndsAt,
      };
      this.form.password = '';
      this.form.confirmPassword = '';
    } catch (error) {
      this.errorMessage = error instanceof HttpErrorResponse && error.status === 400
        ? ''
        : this.errorText(error);
    } finally {
      this.busy = false;
      this.changeDetector.markForCheck();
    }
  }

  /** Opens the new shop with the token signup returned; the shop code stays on screen if that fails. */
  protected async enterShop(): Promise<void> {
    if (!this.created) return;
    this.errorMessage = '';
    this.busy = true;
    try {
      await this.store.restoreSession();
      if (this.store.isAuthenticated) {
        await this.router.navigateByUrl('/');
      } else {
        this.errorMessage = `สร้างร้านสำเร็จแล้ว แต่เข้าสู่ระบบอัตโนมัติไม่สำเร็จ กรุณาเข้าสู่ระบบด้วยรหัสร้าน ${this.created.tenantSlug} และอีเมล ${this.created.ownerEmail} (ไม่ต้องสมัครใหม่)`;
      }
    } finally {
      this.busy = false;
      this.changeDetector.markForCheck();
    }
  }

  protected async copyShopCode(): Promise<void> {
    if (!this.created) return;
    try {
      await navigator.clipboard.writeText(this.created.tenantSlug);
      this.copied = true;
    } catch {
      this.copied = false;
    }
    this.changeDetector.markForCheck();
  }

  protected trialEndLabel(value: string | null): string {
    if (!value) return '';
    return new Intl.DateTimeFormat('th-TH', { dateStyle: 'long', timeZone: 'Asia/Bangkok' }).format(new Date(value));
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
