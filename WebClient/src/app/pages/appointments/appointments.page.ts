import { ChangeDetectionStrategy, Component, DestroyRef, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';
import { AppointmentCheckout } from '../../core/appointment-checkout';
import {
  AppointmentForm,
  appointmentFormChoicesCache,
  appointmentFormComplete,
  appointmentFormFrom,
  appointmentRequest,
  defaultAppointmentForm,
} from '../../core/appointment-form';
import { statusLabel, timeLabel } from '../../core/format';
import { MassageApi } from '../../core/massage-api';
import { Appointment, Room, StaffMember } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FormsModule, NgSelectModule, ...DATA_TABLE],
  selector: 'app-appointments-page',
  styleUrls: ['../../workspace.scss', './appointments.page.scss'],
  templateUrl: './appointments.page.html',
})
export class AppointmentsPage implements OnInit {
  /** Sort + paging for the appointment table. */
  protected readonly appointmentView = new TableView<Appointment>({
    time: (appointment) => appointment.startsAt,
    customer: (appointment) => this.store.customerName(appointment.customerId),
    service: (appointment) => this.store.serviceName(appointment.serviceId),
    staff: (appointment) => this.store.staffName(appointment.staffId),
    room: (appointment) => this.store.roomName(appointment.roomId),
    status: (appointment) => appointment.paidSaleId ? 'ชำระแล้ว' : statusLabel(appointment.status),
  });
  protected readonly timeLabel = (value: string) => timeLabel(value, this.store.timeZone);
  protected readonly statusLabel = statusLabel;
  protected editingAppointmentId = '';
  protected appointmentDialogOpen = false;
  protected appointmentForm: AppointmentForm;

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
    protected readonly checkout: AppointmentCheckout,
    private readonly destroyRef: DestroyRef,
  ) {
    this.appointmentForm = defaultAppointmentForm(store);
  }

  ngOnInit(): void {
    void this.store.loadAppointmentsOnEnter();
    this.store.branchChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.editingAppointmentId = '';
      this.appointmentDialogOpen = false;
      this.appointmentForm = defaultAppointmentForm(this.store);
    });
  }

  protected get hasAppointmentResources(): boolean {
    return !!this.store.branches.length
      && this.store.services.some((service) => service.isActive)
      && this.activeStaff.length > 0
      && this.activeRooms.length > 0
      && this.store.customers.length > 0;
  }

  protected get activeStaff(): StaffMember[] {
    return this.store.activeStaffIn(this.appointmentForm.branchId);
  }

  protected get activeRooms(): Room[] {
    return this.store.activeRoomsIn(this.appointmentForm.branchId);
  }

  /** Service/therapist/room choices, keeping an edited appointment's switched-off pick visible (disabled). */
  protected get formChoices() {
    return this.choicesFor(this.store, this.appointmentForm);
  }

  private readonly choicesFor = appointmentFormChoicesCache();

  protected get canSaveAppointment(): boolean {
    return appointmentFormComplete(this.appointmentForm) && !this.formChoices.problem;
  }

  /** Clearing the date input yields '', which would break the shared date and the day-range query. */
  protected async setDate(value: string): Promise<void> {
    if (!value) return;
    this.store.selectedDate = value;
    await this.store.loadAppointments();
  }

  protected openCreateAppointment(): void {
    if (!this.hasAppointmentResources) return;
    this.store.errorMessage = '';
    this.editingAppointmentId = '';
    this.appointmentForm = defaultAppointmentForm(this.store);
    this.appointmentDialogOpen = true;
  }

  protected async createAppointment(): Promise<void> {
    await this.store.run(async () => {
      const request = appointmentRequest(this.appointmentForm, this.store.timeZoneOf(this.appointmentForm.branchId));
      if (this.editingAppointmentId) await this.api.updateAppointment(this.editingAppointmentId, request);
      else await this.api.createAppointment(request);
      const { date, time } = this.appointmentForm;
      this.editingAppointmentId = '';
      this.appointmentDialogOpen = false;
      this.store.selectedDate = date;
      this.appointmentForm = { ...defaultAppointmentForm(this.store), time };
      await this.store.reloadAppointments();
    });
  }

  protected editAppointment(appointment: Appointment): void {
    this.store.errorMessage = '';
    this.editingAppointmentId = appointment.id;
    this.appointmentForm = appointmentFormFrom(appointment, this.store.timeZoneOf(appointment.branchId));
    this.store.selectedDate = this.appointmentForm.date;
    this.appointmentDialogOpen = true;
  }

  protected cancelAppointmentEdit(): void {
    this.appointmentDialogOpen = false;
    this.editingAppointmentId = '';
    this.appointmentForm = defaultAppointmentForm(this.store);
    this.store.errorMessage = '';
  }

  protected async updateAppointmentStatus(appointment: Appointment, status: 'InProgress' | 'Completed' | 'Cancelled'): Promise<void> {
    // Cancelling can't be undone, so it is the one status change that asks first.
    if (status === 'Cancelled' && !confirm(`ยกเลิกคิวนัดของ “${this.store.customerName(appointment.customerId)}”? ยกเลิกแล้วย้อนกลับไม่ได้`)) return;
    await this.store.run(async () => {
      await this.api.setAppointmentStatus(appointment.id, status);
      await this.store.reloadAppointments();
    });
  }
}
