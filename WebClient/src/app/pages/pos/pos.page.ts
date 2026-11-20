import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';
import { dateTimeLabel, paymentMethodLabel, timeLabel } from '../../core/format';
import { MassageApi } from '../../core/massage-api';
import {
  CustomerMembership,
  MassageService,
  Room,
  Sale,
  StaffMember,
  TenantTaxSettings,
} from '../../core/models';
import { PosSession } from '../../core/pos-session';
import { WorkspaceStore } from '../../core/workspace.store';

type PosCategory = 'all' | 'thai' | 'aroma' | 'spa' | 'package';

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe, FormsModule, NgSelectModule],
  selector: 'app-pos-page',
  styles: ':host { display: contents; }',
  styleUrl: '../../workspace.scss',
  templateUrl: './pos.page.html',
})
export class PosPage implements OnInit {
  protected readonly timeLabel = (value: string) => timeLabel(value, this.store.timeZone);
  protected readonly saleDateLabel = (value: string) =>
    dateTimeLabel(value, this.store.timeZone, { day: '2-digit', month: '2-digit', year: 'numeric', calendar: 'gregory' });
  protected readonly paymentMethodLabel = paymentMethodLabel;
  protected readonly posCategories: { id: PosCategory; label: string }[] = [
    { id: 'all', label: 'ทั้งหมด' },
    { id: 'thai', label: 'นวดไทย' },
    { id: 'aroma', label: 'อโรมา' },
    { id: 'spa', label: 'สปา' },
    { id: 'package', label: 'แพ็กเกจ' },
  ];
  protected posCategory: PosCategory = 'all';
  protected posSearch = '';
  protected paymentDialogOpen = false;
  protected receiptDialogOpen = false;
  protected taxSettings: TenantTaxSettings = {
    vatEnabled: false, vatRate: 7, sellerName: '', sellerTaxId: '',
    sellerAddress: '', sellerPhone: '', sellerBranchCode: '00000',
  };
  protected customerMembership: CustomerMembership | null = null;
  /** Bound to a number input, so clearing the field yields null. */
  protected pointsToRedeem: number | null = 0;

  constructor(
    protected readonly store: WorkspaceStore,
    protected readonly pos: PosSession,
    private readonly api: MassageApi,
    private readonly destroyRef: DestroyRef,
  ) {}

  ngOnInit(): void {
    // Safety net: never offer to pay another branch's booking here (the store also clears it on branch change).
    if (this.pos.pendingAppointment && this.pos.pendingAppointment.branchId !== this.store.selectedBranchId) {
      this.pos.clearCart();
    }
    this.ensureStaffAndRoom();
    void this.store.run(async () => {
      // Re-read today's bill count on entry: the shell may have loaded it yesterday or before other devices sold.
      [this.taxSettings] = await Promise.all([this.api.taxSettings(), this.store.reloadPlanLimits()]);
    });
    if (this.pos.customerId) this.selectCustomer(this.pos.customerId);
    // The store has already dropped another branch's checkout and the old staff/room on branch change.
    this.store.branchChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.ensureStaffAndRoom());
  }

  protected get posServices(): MassageService[] {
    const query = this.posSearch.trim().toLocaleLowerCase();
    return this.store.services.filter((service) =>
      service.isActive &&
      (this.posCategory === 'all' || this.posServiceCategory(service) === this.posCategory) &&
      (!query || service.name.toLocaleLowerCase().includes(query)),
    );
  }

  protected get posStaff(): StaffMember[] {
    return this.store.activeStaffIn(this.store.selectedBranchId);
  }

  protected get posRooms(): Room[] {
    return this.store.activeRoomsIn(this.store.selectedBranchId);
  }

  protected get posItemCount(): number {
    return this.pos.cart.reduce((count, item) => count + item.quantity, 0);
  }

  protected get posSubtotal(): number {
    return this.pos.cart.reduce((total, item) => total + item.service.price * item.quantity, 0);
  }

  /** Discount the redeemed points are worth, unclamped — the server rejects it if it exceeds the subtotal. */
  private get requestedPointsDiscount(): number {
    const membership = this.customerMembership;
    const points = this.redeemPoints;
    if (!membership || points <= 0) return 0;
    return Math.trunc(points * membership.bahtPerPoint * 100) / 100;
  }

  protected get pointsDiscount(): number {
    return Math.min(this.posSubtotal, this.requestedPointsDiscount);
  }

  protected get posTotal(): number {
    return this.posTaxableAmount + this.posTaxAmount;
  }

  protected get posTaxableAmount(): number {
    return this.posSubtotal - this.pointsDiscount;
  }

  protected get posTaxAmount(): number {
    if (!this.taxSettings.vatEnabled) return 0;
    return Math.round((this.posTaxableAmount * this.taxSettings.vatRate / 100 + Number.EPSILON) * 100) / 100;
  }

  private get redeemPoints(): number {
    return this.pointsToRedeem ?? 0;
  }

  protected get canRedeemPoints(): boolean {
    const points = this.redeemPoints;
    return Number.isInteger(points) &&
      points >= 0 &&
      // A switched-off tier can't redeem; the server would reject the sale.
      (points === 0 || this.customerMembership?.tierIsActive !== false) &&
      points <= (this.customerMembership?.pointsBalance ?? 0) &&
      this.requestedPointsDiscount <= this.posSubtotal;
  }

  protected addPosService(service: MassageService): void {
    this.pos.lastSale = null;
    const item = this.pos.cart.find((cartItem) => cartItem.service.id === service.id);
    if (item) {
      item.quantity = Math.min(99, item.quantity + 1);
      return;
    }
    this.pos.cart = [...this.pos.cart, { service, quantity: 1 }];
  }

  protected changePosQuantity(serviceId: string, change: number): void {
    const item = this.pos.cart.find((cartItem) => cartItem.service.id === serviceId);
    if (!item) return;
    if (item.quantity + change <= 0) {
      this.removePosService(serviceId);
      return;
    }
    item.quantity += change;
  }

  protected removePosService(serviceId: string): void {
    this.pos.cart = this.pos.cart.filter((item) => item.service.id !== serviceId);
    // Without the booked service the bill no longer matches the appointment, so the server would reject the link.
    if (this.pos.pendingAppointment && (!this.pos.cart.length || this.pos.pendingAppointment.serviceId === serviceId)) {
      this.pos.pendingAppointment = null;
      this.ensureStaffAndRoom();
    }
  }

  /** Empties the cart; an appointment checkout also gives back its customer, therapist and room. */
  protected clearPosCart(): void {
    const hadAppointment = !!this.pos.pendingAppointment;
    this.pos.clearCart();
    if (!hadAppointment) return;
    this.selectCustomer('');
    this.ensureStaffAndRoom();
  }

  /** `null` comes from clearing the select, which means a walk-in ("ลูกค้าทั่วไป"). */
  protected selectCustomer(customerId: string | null): void {
    customerId = customerId ?? '';
    this.pos.customerId = customerId;
    this.customerMembership = null;
    this.pointsToRedeem = 0;
    if (!customerId) return;
    void this.store.run(async () => {
      try {
        const membership = await this.api.customerMembership(customerId);
        // Ignore a slow response for a customer the cashier has already switched away from.
        if (this.pos.customerId === customerId) this.customerMembership = membership;
      } catch (error) {
        if (this.pos.customerId !== customerId) return;
        if (error instanceof HttpErrorResponse && error.status === 404) return;
        throw error;
      }
    });
  }

  protected async submitPosSale(): Promise<void> {
    const branchId = this.store.selectedBranchId;
    if (!branchId || !this.pos.cart.length || this.store.busy) return;
    await this.store.run(async () => {
      const pending = this.pos.pendingAppointment;
      if (pending && pending.branchId !== branchId) {
        // Paying without the link would leave the booking unpaid and chargeable again.
        this.pos.clearCart();
        throw new Error('คิวนี้เป็นของสาขาอื่น กรุณาเปิดชำระจากหน้าจองคิวของสาขานั้น');
      }
      const paidAppointmentId = pending?.id ?? '';
      const saleCustomerId = this.pos.customerId;
      let sale: Sale;
      try {
        sale = await this.api.createSale({
          branchId,
          customerId: saleCustomerId || null,
          staffId: this.pos.staffId || null,
          roomId: this.pos.roomId || null,
          paymentMethod: this.pos.paymentMethod,
          items: this.pos.cart.map(({ service, quantity }) => ({ serviceId: service.id, quantity })),
          ...(paidAppointmentId ? { appointmentId: paidAppointmentId } : {}),
          redeemPoints: this.redeemPoints,
        });
      } finally {
        // Also after a refusal: another device may have used up today's bills since the count was loaded.
        await this.store.reloadPlanLimits();
      }
      this.pos.lastSale = sale;
      this.pos.cart = [];
      this.pos.pendingAppointment = null;
      // The next bill starts as a walk-in, so it can't earn points for this customer by mistake.
      this.pos.customerId = '';
      this.customerMembership = null;
      this.pointsToRedeem = 0;
      this.paymentDialogOpen = false;
      this.receiptDialogOpen = true;
      if (paidAppointmentId) {
        this.ensureStaffAndRoom();
        await this.store.reloadAppointments();
      }
    });
  }

  protected printReceipt(): void {
    window.print();
  }

  protected closeReceiptDialog(): void {
    this.receiptDialogOpen = false;
  }

  protected posServiceTone(service: MassageService): string {
    const tones: Record<PosCategory, string> = {
      all: 'sage',
      thai: 'sage',
      aroma: 'rose',
      spa: 'sand',
      package: 'amber',
    };
    return tones[this.posServiceCategory(service)];
  }

  private posServiceCategory(service: MassageService): PosCategory {
    const name = service.name.toLocaleLowerCase();
    if (/แพ็กเกจ|package|course/.test(name)) return 'package';
    if (/อโรม|aroma|น้ำมัน/.test(name)) return 'aroma';
    if (/สปา|ฝ่าเท้า|นวดเท้า|สครับ|ประคบ|spa|scrub|foot/.test(name)) return 'spa';
    return 'thai';
  }

  /** Defaults the therapist and room to the first active ones of the branch, as the original selectors did. */
  private ensureStaffAndRoom(): void {
    // A booking checkout must keep the appointment's own therapist and room, even if one was deactivated since.
    if (this.pos.pendingAppointment) return;
    if (!this.posStaff.some((member) => member.id === this.pos.staffId)) this.pos.staffId = this.posStaff[0]?.id ?? '';
    if (!this.posRooms.some((room) => room.id === this.pos.roomId)) this.pos.roomId = this.posRooms[0]?.id ?? '';
  }

}
