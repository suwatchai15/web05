import { Branch } from '../../core/models';
import { NgSelectModule } from '@ng-select/ng-select';
import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { dayRange, paymentMethodLabel, timeLabel } from '../../core/format';
import { MassageApi } from '../../core/massage-api';
import { Sale } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe, FormsModule, NgSelectModule, ...DATA_TABLE],
  selector: 'app-orders-page',
  styles: `
    :host { display: contents; }
    .order-status { display: inline-flex; padding: 2px 8px; border-radius: 999px; font-size: 12px; white-space: nowrap; background: #fae9e7; color: #a63e36; }
    tr.voided td:not(:last-child) { opacity: .55; }
    tr.voided .orders-amount { text-decoration: line-through; }
    .void-reason { display: grid; gap: 6px; text-align: start; }
    .void-reason textarea { min-height: 72px; padding: 8px 10px; border: 1px solid #d8d2c8; border-radius: 8px; font: inherit; }
  `,
  styleUrl: '../../workspace.scss',
  templateUrl: './orders.page.html',
})
export class OrdersPage implements OnInit {
  /** Sort + paging for the order table. */
  protected readonly orderView = new TableView<Sale>({
    number: (sale) => sale.saleNumber,
    time: (sale) => sale.createdAt,
    branch: (sale) => this.store.branchName(sale.branchId),
    customer: (sale) => sale.customerId ? this.store.customerName(sale.customerId) : 'ลูกค้าทั่วไป',
    payment: (sale) => paymentMethodLabel(sale.paymentMethod),
    vat: (sale) => sale.taxAmount,
    total: (sale) => sale.total,
  });
  protected readonly timeLabel = (value: string) => timeLabel(value, this.store.timeZone);
  protected readonly paymentMethodLabel = paymentMethodLabel;
  protected orderSales: Sale[] = [];
  protected voidTarget: Sale | null = null;
  protected voidReason = '';

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
    private readonly destroyRef: DestroyRef,
  ) {}

  ngOnInit(): void {
    void this.loadOrders();
    this.store.branchChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.branchFilter = '';
      void this.loadOrders();
    });
  }

  /** Voided sales stay in the list but never count towards the totals. */
  protected get paidSales(): Sale[] {
    return this.orderSales.filter((sale) => sale.status === 'Paid');
  }

  protected get orderSalesTotal(): number {
    return this.paidSales.reduce((total, sale) => total + sale.total, 0);
  }

  protected get orderVatTotal(): number {
    return this.paidSales.reduce((total, sale) => total + sale.taxAmount, 0);
  }

  protected openVoid(sale: Sale): void {
    this.store.errorMessage = '';
    this.voidTarget = sale;
    this.voidReason = '';
  }

  protected closeVoid(): void {
    if (!this.store.busy) this.voidTarget = null;
  }

  protected async confirmVoid(): Promise<void> {
    const sale = this.voidTarget;
    const reason = this.voidReason.trim();
    if (!sale || reason.length < 3) return;
    const error = await this.store.run(async () => {
      const voided = await this.api.voidSale(sale.id, reason);
      this.orderSales = this.orderSales.map((item) => item.id === voided.id ? voided : item);
      // The linked booking is unpaid again, so Booking must offer payment for it; the voided bill frees a slot.
      await Promise.all([this.store.reloadAppointments(), this.store.reloadPlanLimits()]);
    });
    if (error === null) this.voidTarget = null;
  }

  protected async loadOrdersForDate(date: string): Promise<void> {
    if (!date) return;
    this.store.selectedDate = date;
    // selectedDate is shared, so the store's appointments must follow it too.
    await this.loadOrders(() => this.store.reloadAppointments());
  }

  /**
   * A closed branch can't be picked as the working branch any more, but its bills (and their tax documents)
   * may still need voiding or issuing; this filter reaches them. '' = the working branch.
   */
  protected branchFilter = '';

  /** The working branch plus closed ones; only offered when the shop has closed branches. */
  protected get closedBranches(): Branch[] {
    return this.store.branches.filter((branch) => !branch.isActive);
  }

  private get viewBranchId(): string {
    return this.branchFilter || this.store.selectedBranchId;
  }

  protected setBranchFilter(branchId: string | null): void {
    this.branchFilter = branchId ?? '';
    void this.loadOrders();
  }

  private ordersRequest = 0;

  private async loadOrders(alongside?: () => Promise<void>): Promise<void> {
    const branchId = this.viewBranchId;
    const { from, to } = dayRange(this.store.selectedDate, this.store.timeZoneOf(branchId));
    const request = ++this.ordersRequest;
    await this.store.run(async () => {
      const [sales] = await Promise.all([this.api.sales(from, to, branchId), alongside?.()]);
      // Paging dates quickly: only the latest request may set the list, so it matches the picker.
      if (request === this.ordersRequest) this.orderSales = sales;
    });
  }
}
