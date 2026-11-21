import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';
import { dateLabel, statusLabel, timeLabel } from '../../core/format';
import { ICON_PATHS } from '../../core/icons';
import { MassageApi } from '../../core/massage-api';
import { Appointment, Room, Sale } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe, FormsModule, NgSelectModule],
  selector: 'app-dashboard-page',
  styles: ':host { display: contents; }',
  styleUrl: '../../workspace.scss',
  templateUrl: './dashboard.page.html',
})
export class DashboardPage implements OnInit {
  protected readonly iconPaths = ICON_PATHS;
  /** The overview can span branches, so each time is shown in its own branch's zone. */
  protected readonly timeLabel = (value: string, branchId: string) => timeLabel(value, this.store.timeZoneOf(branchId));
  protected readonly statusLabel = statusLabel;
  protected demoSeedMessage = '';
  /** Sales on the selected date for the dashboard's branch filter; revenue comes from these, not from bookings. */
  protected sales: Sale[] = [];

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
    private readonly router: Router,
  ) {}

  ngOnInit(): void {
    void this.store.loadAppointmentsOnEnter();
    void this.loadSales();
  }

  protected get selectedDateLabel(): string {
    return dateLabel(this.store.selectedDate);
  }

  protected get upcomingAppointments(): Appointment[] {
    return [...this.store.selectedAppointments].sort(
      (first, second) => new Date(first.startsAt).getTime() - new Date(second.startsAt).getTime(),
    );
  }

  protected get activeRoomsList(): Room[] {
    return this.store.rooms.filter((room) => room.isActive && this.store.matchesDashboardBranch(room.branchId));
  }

  /** Paid sales total (after discounts, including VAT and walk-ins); voided sales are excluded. */
  protected get completedRevenue(): number {
    return this.sales
      .filter((sale) => sale.status === 'Paid' && this.store.isOnSelectedDate(sale.createdAt, sale.branchId))
      .reduce((total, sale) => total + sale.total, 0);
  }

  /** Customers with a booking that still stands; a cancelled one no longer brings them in. */
  protected get customerCountToday(): number {
    return new Set(
      this.store.selectedAppointments
        .filter((appointment) => appointment.status !== 'Cancelled')
        .map((appointment) => appointment.customerId),
    ).size;
  }

  protected get activeRoomCount(): number {
    return this.activeRoomsList.length;
  }

  protected get activeServiceCount(): number {
    return this.store.services.filter((service) => service.isActive).length;
  }

  protected get activeStaffCount(): number {
    return this.store.staff.filter((member) => member.isActive && this.store.matchesDashboardBranch(member.branchId)).length;
  }

  protected get pendingAppointments(): number {
    return this.countByStatus('Scheduled');
  }

  protected get completedAppointmentCount(): number {
    return this.countByStatus('Completed');
  }

  protected get cancelledAppointmentCount(): number {
    return this.countByStatus('Cancelled');
  }

  /** A cleared date input sends ''; keep the last real date, as the other date pickers do. */
  protected async setDate(value: string): Promise<void> {
    if (!value) return;
    this.store.selectedDate = value;
    await Promise.all([this.store.loadAppointments(), this.loadSales()]);
  }

  protected async dashboardBranchChanged(): Promise<void> {
    await Promise.all([this.store.loadAppointments(), this.loadSales()]);
  }

  private salesRequest = 0;

  private async loadSales(): Promise<void> {
    const branchId = this.store.dashboardBranchId === 'all' ? undefined : this.store.dashboardBranchId;
    const request = ++this.salesRequest;
    await this.store.run(async () => {
      const { from, to } = this.store.selectedDayRange(branchId);
      const sales = await this.api.sales(from, to, branchId);
      // Paging dates quickly: only the latest request may set the totals.
      if (request === this.salesRequest) this.sales = sales;
    });
  }

  protected selectSection(section: 'appointments'): void {
    void this.router.navigateByUrl(`/${section}`);
  }

  protected async seedDemoData(): Promise<void> {
    await this.store.run(async () => {
      const result = await this.api.seedDemoData();
      const membershipCounts = `${result.membershipTiers} ระดับสมาชิก · ${result.memberships} สมาชิก`;
      this.demoSeedMessage = !result.created
        ? result.message
        : result.branches === 0
          ? `${result.message} (${membershipCounts})`
          : `${result.message} (${result.branches} สาขา · ${result.services} บริการ · ${result.staff} หมอนวด · ${result.rooms} ห้อง · ${result.customers} ลูกค้า · ${result.appointments} นัดหมาย · ${result.sales} รายการขาย · ${membershipCounts})`;
      await this.store.loadWorkspace();
    });
    // The demo data includes sales; without this the revenue card stays at the pre-seed total.
    await this.loadSales();
  }

  private countByStatus(status: Appointment['status']): number {
    return this.store.selectedAppointments.filter((appointment) => appointment.status === status).length;
  }
}
