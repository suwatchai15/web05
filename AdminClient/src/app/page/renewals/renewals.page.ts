import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgOptionComponent, NgSelectComponent } from '@ng-select/ng-select';
import { bangkokEndDate } from '../../bangkok-date';
import { PlatformRenewal, RenewalPaymentMethod, RenewalStatus } from '../../models/platform.models';
import { AdminStore } from '../../services/admin-store';
import { PlatformApi } from '../../services/platform-api';
import { ModalComponent } from '../../shared/modal/modal.component';

type StatusFilter = RenewalStatus | 'all';

/**
 * Renewal requests shops send from their settings page. Confirming one, after checking the payment, is the only
 * way a renewal extends a shop's subscription (and switches its plan); rejecting keeps the subscription as is.
 */
@Component({
  // Angular 22 defaults to OnPush; store.run re-renders from the root, which only reaches Eager views.
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-renewals-page',
  imports: [DecimalPipe, FormsModule, NgSelectComponent, NgOptionComponent, ModalComponent],
  templateUrl: './renewals.page.html',
  styles: `
    :host { display: contents; }
    .renewal-facts { display: grid; gap: 8px; margin: 0 0 16px; }
    .renewal-facts div { display: flex; justify-content: space-between; gap: 12px; }
    .renewal-facts dt { color: #7c8982; }
    .renewal-facts dd { margin: 0; font-weight: 700; text-align: right; }
    .filter-field { display: grid; gap: 6px; width: min(100%, 260px); margin-bottom: 8px; }
  `,
  styleUrl: '../../admin.scss',
})
export class RenewalsPage implements OnInit {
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
  protected rejectTarget: PlatformRenewal | null = null;
  protected rejectReason = '';

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    const status = this.statusFilter;
    await this.store.run(async () => {
      const renewals = await this.api.renewals(status === 'all' ? undefined : status);
      if (this.statusFilter === status) this.renewals = renewals;
    });
  }

  protected async confirm(): Promise<void> {
    const target = this.confirmTarget;
    if (!target) return;
    const done = await this.store.run(async () => {
      await this.api.confirmRenewal(target.renewal.id);
      // The tenant list shows each shop's plan and end date, which confirming just changed.
      await Promise.all([this.reloadList(), this.store.reloadTenants()]);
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
      await this.reloadList();
    });
    if (done) this.rejectTarget = null;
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
