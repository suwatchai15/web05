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
  Reward,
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
  /** Modal for changing the bill's customer, therapist and room (shown as text on the page). */
  protected detailsDialogOpen = false;
  protected paymentDialogOpen = false;
  protected receiptDialogOpen = false;
  protected taxSettings: TenantTaxSettings = {
    vatEnabled: false, vatRate: 7, sellerName: '', sellerTaxId: '',
    sellerAddress: '', sellerPhone: '', sellerBranchCode: '00000',
  };
  protected customerMembership: CustomerMembership | null = null;
  /** Bound to a number input, so clearing the field yields null. */
  protected get pointsToRedeem(): number | null {
    return this.pos.pointsToRedeem;
  }

  protected set pointsToRedeem(value: number | null) {
    this.pos.pointsToRedeem = value;
  }
  /** The member's rewards, each saying why it can't be redeemed (if so); empty for non-members. */
  protected customerRewards: Reward[] = [];
  /** At most one reward per bill; '' = none. */
  protected get selectedRewardId(): string {
    return this.pos.rewardId;
  }

  protected set selectedRewardId(value: string) {
    this.pos.rewardId = value;
  }
  /** Set after a sale whose recorded total differs from what the till showed (a price changed meanwhile). */
  protected saleTotalNotice = '';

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
      // Services too, so the cart shows the prices the server will charge.
      [this.taxSettings] = await Promise.all([
        this.api.taxSettings(), this.store.reloadPlanLimits(), this.store.reloadServices(),
      ]);
    });
    // Back on POS with a member's cart: reload their points and rewards, keeping what was chosen for this cart.
    const customerId = this.pos.customerId;
    if (customerId) void this.store.run(() => this.loadMember(customerId));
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
    return toSatang(this.pos.cart.reduce((total, item) => total + this.unitPrice(item.service) * item.quantity, 0));
  }

  /**
   * A service's price as the server will charge it: the current one from the service list, not the copy the cart
   * took when the item was added (the cart outlives the page, and prices can change meanwhile).
   */
  protected unitPrice(service: MassageService): number {
    return this.store.services.find((item) => item.id === service.id)?.price ?? service.price;
  }

  protected get selectedReward(): Reward | null {
    return this.customerRewards.find((reward) => reward.id === this.selectedRewardId) ?? null;
  }

  /**
   * What the chosen reward takes off: a free service's price as sold in the cart (the server takes it at the
   * current price too), or the fixed discount.
   */
  protected get rewardDiscount(): number {
    const reward = this.selectedReward;
    if (!reward) return 0;
    if (reward.kind === 'Discount') return reward.discountAmount;
    const line = this.pos.cart.find((item) => item.service.id === reward.serviceId);
    return line ? this.unitPrice(line.service) : 0;
  }

  /** Why the chosen reward can't go on this bill, or '' when it can. */
  protected get rewardProblem(): string {
    const reward = this.selectedReward;
    if (!reward) return '';
    if (reward.unavailableReason) return reward.unavailableReason;
    if (reward.kind === 'FreeService' && !this.pos.cart.some((item) => item.service.id === reward.serviceId))
      return `ต้องมีบริการ "${reward.serviceName}" ในตะกร้า`;
    if (reward.pointCost + this.redeemPoints > (this.customerMembership?.pointsBalance ?? 0))
      return 'แต้มไม่พอสำหรับของรางวัลและแต้มที่ใช้เป็นส่วนลดรวมกัน';
    if (this.rewardDiscount > this.posSubtotal) return 'มูลค่าของรางวัลเกินยอดรวมของบิล';
    return '';
  }

  /** Whether the bill can be paid as it stands (points and reward both valid). */
  protected get canPay(): boolean {
    return this.canRedeemPoints && !this.rewardProblem;
  }

  /** Discount the redeemed points are worth, unclamped — the server rejects it if it exceeds the subtotal. */
  private get requestedPointsDiscount(): number {
    const membership = this.customerMembership;
    const points = this.redeemPoints;
    if (!membership || points <= 0) return 0;
    // Truncate to satang like the server (decimal.Round(…, 2, ToZero)), after removing binary float noise.
    return Math.trunc(Number((points * membership.bahtPerPoint * 100).toFixed(6))) / 100;
  }

  protected get pointsDiscount(): number {
    return Math.min(Math.max(this.posSubtotal - this.rewardDiscount, 0), this.requestedPointsDiscount);
  }

  protected get posTotal(): number {
    return this.posTaxableAmount + this.posTaxAmount;
  }

  protected get posTaxableAmount(): number {
    return Math.max(this.posSubtotal - this.rewardDiscount - this.pointsDiscount, 0);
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
      this.requestedPointsDiscount + this.rewardDiscount <= this.posSubtotal;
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
    // The API takes at most 99 of a service per bill, as addPosService already keeps it.
    item.quantity = Math.min(99, item.quantity + change);
  }

  protected removePosService(serviceId: string): void {
    this.pos.cart = this.pos.cart.filter((item) => item.service.id !== serviceId);
    // A free-service reward goes with its service.
    if (this.selectedReward?.kind === 'FreeService' && this.selectedReward.serviceId === serviceId) this.selectedRewardId = '';
    // Without the booked service the bill no longer matches the appointment, so the server would reject the link.
    if (this.pos.pendingAppointment && (!this.pos.cart.length || this.pos.pendingAppointment.serviceId === serviceId)) {
      this.pos.pendingAppointment = null;
      this.ensureStaffAndRoom();
    }
  }

  /**
   * Empties the cart, and with it the points and reward chosen for it (a free-service reward would otherwise
   * keep asking for a service that is gone). An appointment checkout also gives back its customer, therapist
   * and room.
   */
  protected clearPosCart(): void {
    const hadAppointment = !!this.pos.pendingAppointment;
    this.pos.clearCart();
    this.pointsToRedeem = 0;
    this.selectedRewardId = '';
    if (!hadAppointment) return;
    this.selectCustomer('');
    this.pos.staffId = '';
    this.pos.roomId = '';
  }

  /** `null` comes from clearing the select, which means a walk-in ("ลูกค้าทั่วไป"). */
  protected selectCustomer(customerId: string | null): void {
    customerId = customerId ?? '';
    this.pos.customerId = customerId;
    this.customerMembership = null;
    this.customerRewards = [];
    this.selectedRewardId = '';
    this.pointsToRedeem = 0;
    if (!customerId) return;
    void this.store.run(() => this.loadMember(customerId));
  }

  /** Picks a reward; a free-service one also puts its service in the cart (the bill must sell it to give it). */
  protected chooseReward(rewardId: string | null): void {
    this.selectedRewardId = rewardId ?? '';
    const reward = this.selectedReward;
    if (reward?.kind !== 'FreeService' || reward.unavailableReason) return;
    if (this.pos.cart.some((item) => item.service.id === reward.serviceId)) return;
    const service = this.store.services.find((item) => item.id === reward.serviceId);
    if (service) this.addPosService(service);
  }

  /** Short enough for the narrow cart column; the summary shows the reward's value once chosen. */
  protected rewardOptionLabel(reward: Reward): string {
    return `${reward.name} (${reward.pointCost.toLocaleString('th-TH')} แต้ม)`;
  }

  /** Loads the customer's membership and rewards; a response for a customer no longer selected is dropped. */
  private async loadMember(customerId: string): Promise<void> {
    let membership: CustomerMembership | null = null;
    try {
      membership = await this.api.customerMembership(customerId);
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 404)) {
        if (this.pos.customerId === customerId) throw error;
        return;
      }
    }
    const rewards = membership ? await this.api.rewards({ customerId }) : [];
    // Ignore a slow response for a customer the cashier has already switched away from.
    if (this.pos.customerId !== customerId) return;
    this.customerMembership = membership;
    this.customerRewards = rewards;
    if (!rewards.some((reward) => reward.id === this.selectedRewardId)) this.selectedRewardId = '';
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
      const shownTotal = this.posTotal;
      this.saleTotalNotice = '';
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
          ...(this.selectedRewardId ? { rewardId: this.selectedRewardId } : {}),
        });
      } catch (error) {
        // 409: the member's points or a reward's quota changed since they were loaded (e.g. another device sold).
        // Show the current state — a sold-out reward now says why and blocks payment — so the cashier can choose again.
        const rewardRefused = error instanceof HttpErrorResponse && error.status === 400 && !!this.selectedRewardId;
        if (error instanceof HttpErrorResponse && (error.status === 409 || rewardRefused) && saleCustomerId) {
          this.paymentDialogOpen = false;
          await this.loadMember(saleCustomerId).catch(() => undefined);
        }
        if (pending && error instanceof HttpErrorResponse && staleAppointmentCodes.has(error.error?.code)) {
          // Cancelled or paid on another device: this cart can no longer pay that booking. Keep the items so the
          // cashier can still charge them as a walk-in on purpose, and refresh the booking list.
          this.pos.pendingAppointment = null;
          this.ensureStaffAndRoom();
          await this.store.reloadAppointments();
        }
        throw error;
      } finally {
        // Also after a refusal: another device may have used up today's bills since the count was loaded.
        await this.store.reloadPlanLimits();
      }
      this.pos.lastSale = sale;
      // The server prices the bill itself; if a price changed after the till last loaded it, say so plainly
      // so the cashier collects the recorded amount, not the one shown before.
      if (Math.abs(sale.total - shownTotal) >= 0.005) {
        this.saleTotalNotice = `ยอดในบิลคือ ฿${formatBaht(sale.total)} ไม่ตรงกับที่หน้าจอแสดงก่อนชำระ (฿${formatBaht(shownTotal)}) ` +
          'เพราะราคาบริการเพิ่งถูกเปลี่ยน กรุณาเก็บเงินตามยอดในบิลนี้';
        await this.store.reloadServices();
      }
      this.pos.cart = [];
      this.pos.pendingAppointment = null;
      // The next bill starts as a walk-in, so it can't earn points for this customer by mistake, nor credit this
      // bill's therapist (e.g. a booking's) with the next walk-in's commission.
      this.pos.customerId = '';
      this.pos.staffId = '';
      this.pos.roomId = '';
      this.customerMembership = null;
      this.customerRewards = [];
      this.pointsToRedeem = 0;
      this.selectedRewardId = '';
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

  /**
   * Drops a therapist or room that isn't in this branch (any more). It no longer picks the first one: a walk-in
   * paid without choosing went to the branch's first therapist, who then got its commission. The cashier
   * picks them, or leaves them empty (the API allows a sale with neither).
   */
  private ensureStaffAndRoom(): void {
    // A booking checkout must keep the appointment's own therapist and room, even if one was deactivated since.
    if (this.pos.pendingAppointment) return;
    if (!this.posStaff.some((member) => member.id === this.pos.staffId)) this.pos.staffId = '';
    if (!this.posRooms.some((room) => room.id === this.pos.roomId)) this.pos.roomId = '';
  }

}

/** Sale refusals meaning the linked booking was cancelled or paid elsewhere. */
const staleAppointmentCodes = new Set(['appointment_cancelled', 'appointment_paid']);

function formatBaht(amount: number): string {
  return amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Rounds baht to satang, so summing prices like 0.1 + 0.2 doesn't drift. */
function toSatang(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}
