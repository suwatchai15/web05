import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { bangkokEndDate } from '../../bangkok-date';
import { PlanOverLimit, PlatformRenewal, RenewalLimitCheck, RenewalPaymentMethod, RenewalStatus } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { ModalComponent } from '../../shared/modal/modal.component';
import { RouterLink } from '@angular/router';

type StatusFilter = RenewalStatus | 'all';

/**
 * Renewal requests shops send from their settings page. Confirming one, after checking the payment, is the only
 * way a renewal extends a shop's subscription (and switches its plan); rejecting keeps the subscription as is.
 */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-renewals-page',
  imports: [DecimalPipe, FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent, RouterLink],
  templateUrl: './renewals.page.html',
  styles: `
    :host { display: contents; }
    .renewal-facts { display: grid; gap: 8px; margin: 0 0 16px; }
    .renewal-facts div { display: flex; justify-content: space-between; gap: 12px; }
    .renewal-facts dt { color: #7c8982; }
    .renewal-facts dd { margin: 0; font-weight: 700; text-align: right; }
    .slip-view { display: grid; gap: 12px; justify-items: center; }
    .slip-view img { max-width: 100%; max-height: 70vh; border-radius: 10px; border: 1px solid #e2e7e1; }
    .slip-view iframe { width: 100%; height: 70vh; border: 1px solid #e2e7e1; border-radius: 10px; }
    .slip-link { margin-top: 4px; padding: 0; border: 0; background: none; color: #23513f; font: inherit; font-size: 13px; font-weight: 600; text-decoration: underline; cursor: pointer; }
    .filter-field { display: grid; gap: 6px; width: min(100%, 260px); margin-bottom: 8px; }
  `,
  styleUrl: '../../admin.scss',
})
export class RenewalsPage implements OnInit, OnDestroy {
  protected readonly store = inject(AdminStore);
  private readonly api = inject(PlatformApi);

  protected readonly statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'Pending', label: 'รอยืนยัน' },
    { value: 'all', label: 'ทั้งหมด' },
    { value: 'Confirmed', label: 'ยืนยันแล้ว' },
    { value: 'Rejected', label: 'ปฏิเสธแล้ว' },
  ];
  protected statusFilter: StatusFilter = 'Pending';
  protected renewals: PlatformRenewal[] = [];
  protected confirmTarget: PlatformRenewal | null = null;
  /** Usage check for `confirmTarget`'s plan; null while it loads. */
  protected limitCheck: RenewalLimitCheck | null = null;
  protected rejectTarget: PlatformRenewal | null = null;
  protected rejectReason = '';
  /** Slip shown in the viewer: an object URL of the downloaded file. */
  protected slip: { title: string; url: string; safeUrl: SafeResourceUrl; isPdf: boolean } | null = null;
  private readonly sanitizer = inject(DomSanitizer);

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    const status = this.statusFilter;
    await this.store.run(async () => {
      const [renewals] = await Promise.all([
        this.api.renewals(status === 'all' ? undefined : status),
        this.store.reloadPendingRenewals(),
      ]);
      if (this.statusFilter === status) this.renewals = renewals;
    });
  }

  /** Opens the confirm dialog and checks whether the shop already uses more than the requested plan allows. */
  protected openConfirm(item: PlatformRenewal): void {
    this.confirmTarget = item;
    this.limitCheck = null;
    void this.store.run(async () => {
      let check: RenewalLimitCheck;
      try {
        check = await this.api.renewalLimitCheck(item.renewal.id);
      } catch {
        // Only a warning: failing to check must not stop the admin from confirming a payment.
        check = { checked: false, overLimits: [] };
      }
      if (this.confirmTarget === item) this.limitCheck = check;
    });
  }

  protected overLimitLabel(over: PlanOverLimit): string {
    return `${over.limit === 'Branches' ? 'สาขา' : 'ผู้ใช้'} ${over.used} จาก ${over.max}`;
  }

  protected overLimitsLabel(overLimits: PlanOverLimit[]): string {
    return overLimits.map((over) => this.overLimitLabel(over)).join(', ');
  }

  protected async confirm(): Promise<void> {
    const target = this.confirmTarget;
    if (!target) return;
    const done = await this.store.run(async () => {
      await this.api.confirmRenewal(target.renewal.id);
      // The tenant list shows each shop's plan and end date, which confirming just changed.
      await Promise.all([this.reloadList(), this.store.reloadTenants(), this.store.reloadPendingRenewals()]);
    });
    if (done) this.confirmTarget = null;
  }

  protected openReject(target: PlatformRenewal): void {
    this.rejectTarget = target;
    this.rejectReason = '';
  }

  protected async reject(): Promise<void> {
    const target = this.rejectTarget;
    if (!target) return;
    const done = await this.store.run(async () => {
      await this.api.rejectRenewal(target.renewal.id, this.rejectReason.trim() || null);
      await Promise.all([this.reloadList(), this.store.reloadPendingRenewals()]);
    });
    if (done) this.rejectTarget = null;
  }

  /** Downloads the slip with the admin token (a plain link can't carry it) and shows it in a dialog. */
  protected async openSlip(item: PlatformRenewal): Promise<void> {
    await this.store.run(async () => {
      const blob = await this.api.renewalSlip(item.renewal.id);
      this.closeSlip();
      const url = URL.createObjectURL(blob);
      this.slip = {
        title: `สลิป · ${item.tenantName}`,
        url,
        // Object URLs of our own download; bypassing is needed for the PDF frame.
        safeUrl: this.sanitizer.bypassSecurityTrustResourceUrl(url),
        isPdf: blob.type === 'application/pdf',
      };
    });
  }

  protected closeSlip(): void {
    if (this.slip) URL.revokeObjectURL(this.slip.url);
    this.slip = null;
  }

  ngOnDestroy(): void {
    this.closeSlip();
  }

  protected get pendingCount(): number {
    return this.renewals.filter((item) => item.renewal.status === 'Pending').length;
  }

  protected statusLabel(status: RenewalStatus): string {
    return status === 'Pending' ? 'รอยืนยัน' : status === 'Confirmed' ? 'ยืนยันแล้ว' : 'ปฏิเสธแล้ว';
  }

  protected methodLabel(method: RenewalPaymentMethod): string {
    return method === 'QrPromptPay' ? 'QR พร้อมเพย์' : 'โอนผ่านธนาคาร';
  }

  protected cycleLabel(months: number): string {
    return months >= 12 && months % 12 === 0 ? `${months / 12} ปี` : `${months} เดือน`;
  }

  protected dateTimeLabel(instant: string): string {
    return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(instant));
  }

  /** Last day of use for an end instant (ends are inclusive: midnight belongs to the previous day). */
  protected endLabel(instant: string | null): string {
    if (!instant) return 'ไม่มีวันหมดอายุ';
    const [year, month, day] = bangkokEndDate(instant).split('-').map(Number);
    return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day)));
  }

  private async reloadList(): Promise<void> {
    this.renewals = await this.api.renewals(this.statusFilter === 'all' ? undefined : this.statusFilter);
  }
}
