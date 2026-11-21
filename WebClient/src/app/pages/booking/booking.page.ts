import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit } from '@angular/core';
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
import { addDays, dateLabel, localDateValue, minutesOfDay, statusLabel, timeLabel, todayValue, zonedDateTime } from '../../core/format';
import { MassageApi } from '../../core/massage-api';
import { Appointment, Room, StaffMember } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';

/** Timeline shows 09:00–22:00 in 30-minute slots. */
const openingMinutes = 9 * 60;
const closingMinutes = 22 * 60;
const slotMinutes = 30;
const slotCount = (closingMinutes - openingMinutes) / slotMinutes;
/** A drag on an empty row selects 60–120 minutes, as in the prototype. */
const minSelectionSlots = 2;
const maxSelectionSlots = 4;

type EventTone = 'reserved' | 'waiting' | 'started' | 'done' | 'cancelled';
/** A timeline row; `bookable` is false for a therapist who is off this branch's active list but still has bookings. */
type BookingResourceRow = { id: string; name: string; detail: string; bookable: boolean };
type RangeSelection = { resourceId: string; anchor: number; start: number; duration: number };

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FormsModule, NgSelectModule],
  selector: 'app-booking-page',
  styles: ':host { display: contents; }',
  styleUrls: ['../../workspace.scss', './booking.page.scss'],
  templateUrl: './booking.page.html',
})
export class BookingPage implements OnInit {
  protected readonly timeLabel = (value: string) => timeLabel(value, this.store.timeZone);
  /** Labels on every half-hour boundary, 09:00 through 22:00. */
  protected readonly bookingTimeSlots = Array.from({ length: slotCount + 1 }, (_, index) => minutesLabel(openingMinutes + index * slotMinutes));
  protected readonly gridSlots = Array.from({ length: slotCount }, (_, index) => index);
  /** Appointment loads still in flight, for the "กำลังโหลด" hint. */
  private loads = 0;
  protected bookingDialogOpen = false;
  protected bookingDraggedAppointmentId = '';
  /** Pointer x where the appointment drag began, so a drop moves it by the distance dragged. */
  private bookingDragStartX = 0;
  protected bookingDragOverResourceId = '';
  protected dragSelection: RangeSelection | null = null;
  protected editingAppointmentId = '';
  protected appointmentForm: AppointmentForm;
  private now = Date.now();
  /** Selected-date appointments, sorted and grouped by therapist; rebuilt only when the list, date or branch changes. */
  private timelineCache: { source: Appointment[]; key: string; sorted: Appointment[]; byStaff: Map<string, Appointment[]> } | null = null;

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
    private readonly checkout: AppointmentCheckout,
    private readonly changeDetector: ChangeDetectorRef,
    private readonly destroyRef: DestroyRef,
  ) {
    this.appointmentForm = defaultAppointmentForm(store);
  }

  ngOnInit(): void {
    // The timeline reads the store's appointments; the store reloads them itself on a branch change.
    void this.trackLoad(this.store.loadAppointmentsOnEnter());
    this.store.branchChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.appointmentForm = defaultAppointmentForm(this.store);
    });
    // Keeps the now-line and "due" colouring current while the page stays open.
    const clock = setInterval(() => {
      this.now = Date.now();
      this.changeDetector.markForCheck();
    }, 30_000);
    this.destroyRef.onDestroy(() => clearInterval(clock));
  }

  protected get bookingLoading(): boolean {
    return this.loads > 0;
  }

  protected get bookingAgendaDateLabel(): string {
    return dateLabel(this.store.selectedDate);
  }

  protected get bookingWeekdayLabel(): string {
    return dateLabel(this.store.selectedDate, { weekday: 'long' });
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

  protected get canSaveBooking(): boolean {
    return appointmentFormComplete(this.appointmentForm) && !this.formChoices.problem;
  }

  /**
   * One row per active therapist of the branch, plus a row for anyone else who still has appointments here on
   * this date (switched off, moved to another branch, or deleted) — otherwise those appointments were counted but
   * had no block to start, pay, cancel or move. Such rows only show their appointments: nothing can be booked on
   * or dropped onto them, since the API needs an active therapist of this branch.
   */
  protected get bookingResourceRows(): BookingResourceRow[] {
    const branchId = this.store.selectedBranchId;
    const rows: BookingResourceRow[] = this.store.activeStaffIn(branchId).map((member) => ({
      id: member.id,
      name: member.name,
      detail: this.store.branchName(member.branchId),
      bookable: true,
    }));
    const listed = new Set(rows.map((row) => row.id));
    for (const appointment of this.timeline().sorted) {
      if (listed.has(appointment.staffId)) continue;
      listed.add(appointment.staffId);
      const member = this.store.staff.find((item) => item.id === appointment.staffId);
      rows.push({
        id: appointment.staffId,
        name: member?.name ?? 'หมอนวดที่ถูกลบ',
        detail: !member ? 'ไม่มีในระบบแล้ว'
          : !member.isActive ? 'ปิดใช้งานแล้ว'
          : `ย้ายไป ${this.store.branchName(member.branchId)}`,
        bookable: false,
      });
    }
    return rows;
  }

  protected get selectedBookingAppointments(): Appointment[] {
    return this.timeline().sorted;
  }

  protected get statusCounts(): Record<EventTone, number> {
    const counts: Record<EventTone, number> = { reserved: 0, waiting: 0, started: 0, done: 0, cancelled: 0 };
    for (const appointment of this.selectedBookingAppointments) counts[this.eventTone(appointment)] += 1;
    return counts;
  }

  /** Position of the current time, only when viewing today within opening hours. */
  protected get nowLine(): { left: number; label: string } | null {
    const now = new Date(this.now);
    if (localDateValue(now, this.store.timeZone) !== this.store.selectedDate) return null;
    const minutes = minutesOfDay(now, this.store.timeZone);
    if (minutes < openingMinutes || minutes > closingMinutes) return null;
    return { left: this.minutesPercent(minutes - openingMinutes), label: minutesLabel(minutes) };
  }

  /** Start times for the dialog; keeps an off-slot time (e.g. 10:15 set on the Appointments page) selectable. */
  protected get bookingTimeOptions(): string[] {
    const slots = this.bookingTimeSlots.slice(0, -1);
    const time = this.appointmentForm.time;
    return !time || slots.includes(time) ? slots : [...slots, time].sort();
  }

  protected get selectionLabel(): string {
    if (!this.dragSelection) return '';
    const start = openingMinutes + this.dragSelection.start * slotMinutes;
    return `${minutesLabel(start)}–${minutesLabel(start + this.dragSelection.duration * slotMinutes)}`;
  }

  protected slotPercent(slots: number): number {
    return (slots / slotCount) * 100;
  }

  protected eventLeft(appointment: Appointment): number {
    return this.minutesPercent(this.visibleRange(appointment).start - openingMinutes);
  }

  protected eventWidth(appointment: Appointment): number {
    const { start, end } = this.visibleRange(appointment);
    return this.minutesPercent(Math.max(end - start, slotMinutes / 2));
  }

  /** Scheduled appointments whose start time has passed are shown as due ("ถึงเวลาเริ่ม"). */
  protected eventTone(appointment: Appointment): EventTone {
    if (appointment.status === 'InProgress') return 'started';
    if (appointment.status === 'Completed') return 'done';
    if (appointment.status === 'Cancelled') return 'cancelled';
    return new Date(appointment.startsAt).getTime() <= this.now ? 'waiting' : 'reserved';
  }

  protected eventStatusLabel(appointment: Appointment): string {
    return this.eventTone(appointment) === 'done' ? 'เสร็จแล้ว' : statusLabel(appointment.status);
  }

  protected async setBookingDate(value: string): Promise<void> {
    if (!value) return;
    this.store.selectedDate = value;
    this.appointmentForm.date = value;
    await this.trackLoad(this.store.loadAppointments());
  }

  protected openDatePicker(event: MouseEvent): void {
    try {
      (event.target as HTMLInputElement).showPicker();
    } catch {
      // Older browsers fall back to the input's own picker behaviour.
    }
  }

  protected goToBookingToday(): void {
    void this.setBookingDate(todayValue(this.store.timeZone));
  }

  protected async moveBookingDay(offset: number): Promise<void> {
    await this.setBookingDate(addDays(this.store.selectedDate, offset));
  }

  protected newBooking(): void {
    this.store.errorMessage = '';
    this.editingAppointmentId = '';
    this.appointmentForm = defaultAppointmentForm(this.store);
    this.bookingDialogOpen = true;
  }

  protected editBooking(appointment: Appointment): void {
    this.store.errorMessage = '';
    this.editingAppointmentId = appointment.id;
    this.appointmentForm = appointmentFormFrom(appointment, this.store.timeZoneOf(appointment.branchId));
    this.bookingDialogOpen = true;
  }

  protected closeBookingDialog(): void {
    this.bookingDialogOpen = false;
    this.editingAppointmentId = '';
    this.store.errorMessage = '';
  }

  protected async createAppointment(): Promise<void> {
    await this.store.run(async () => {
      const request = appointmentRequest(this.appointmentForm, this.store.timeZoneOf(this.appointmentForm.branchId));
      if (this.editingAppointmentId) await this.api.updateAppointment(this.editingAppointmentId, request);
      else await this.api.createAppointment(request);
      this.editingAppointmentId = '';
      this.store.selectedDate = this.appointmentForm.date;
      this.appointmentForm.notes = '';
      this.bookingDialogOpen = false;
      await this.store.reloadAppointments();
    });
  }

  protected bookingAppointmentsForResource(resourceId: string): Appointment[] {
    return this.timeline().byStaff.get(resourceId) ?? [];
  }

  protected startRangeSelection(event: PointerEvent, resourceId: string): void {
    if (event.button !== 0 || !this.isBookableRow(resourceId)) return;
    const row = event.currentTarget as HTMLElement;
    row.setPointerCapture(event.pointerId);
    const slot = this.slotFromPointer(event, row);
    this.dragSelection = { resourceId, anchor: slot, start: Math.min(slotCount - minSelectionSlots, slot), duration: minSelectionSlots };
  }

  protected updateRangeSelection(event: PointerEvent, resourceId: string): void {
    const row = event.currentTarget as HTMLElement;
    if (this.dragSelection?.resourceId !== resourceId || !row.hasPointerCapture(event.pointerId)) return;
    const slot = this.slotFromPointer(event, row);
    const { anchor } = this.dragSelection;
    const duration = Math.max(minSelectionSlots, Math.min(maxSelectionSlots, Math.abs(slot - anchor) + 1));
    // Dragging left ends the range at the anchor slot; dragging right starts it there.
    const start = Math.max(0, Math.min(slotCount - duration, slot < anchor ? anchor - duration + 1 : anchor));
    this.dragSelection = { resourceId, anchor, start, duration };
  }

  /** Opens the booking dialog for the selected therapist and time, with the service closest to the selected length. */
  protected finishRangeSelection(event: PointerEvent, resourceId: string): void {
    const selection = this.dragSelection;
    if (selection?.resourceId !== resourceId) return;
    const row = event.currentTarget as HTMLElement;
    if (row.hasPointerCapture(event.pointerId)) row.releasePointerCapture(event.pointerId);
    this.dragSelection = null;
    const minutes = selection.duration * slotMinutes;
    const service = this.store.services
      .filter((item) => item.isActive)
      .sort((first, second) => Math.abs(first.durationMinutes - minutes) - Math.abs(second.durationMinutes - minutes))[0];
    this.store.errorMessage = '';
    this.editingAppointmentId = '';
    this.appointmentForm = {
      ...defaultAppointmentForm(this.store),
      staffId: resourceId,
      time: minutesLabel(openingMinutes + selection.start * slotMinutes),
      serviceId: service?.id ?? '',
    };
    this.bookingDialogOpen = true;
  }

  protected startBookingDrag(event: DragEvent, appointment: Appointment): void {
    if (appointment.status !== 'Scheduled' || !event.dataTransfer || this.store.busy) {
      event.preventDefault();
      return;
    }
    this.bookingDraggedAppointmentId = appointment.id;
    this.bookingDragStartX = event.clientX;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', appointment.id);
  }

  protected allowBookingDrop(event: DragEvent, resourceId: string): void {
    if (!this.bookingDraggedAppointmentId || !this.isBookableRow(resourceId)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.bookingDragOverResourceId = resourceId;
  }

  protected async dropBooking(event: DragEvent, resourceId: string): Promise<void> {
    event.preventDefault();
    const appointmentId = event.dataTransfer?.getData('text/plain') || this.bookingDraggedAppointmentId;
    this.bookingDragOverResourceId = '';
    this.bookingDraggedAppointmentId = '';
    if (!appointmentId || this.store.busy) return;
    const appointment = this.store.appointments.find((item) => item.id === appointmentId);
    if (!appointment || appointment.status !== 'Scheduled') return;

    const row = event.currentTarget;
    if (!(row instanceof HTMLElement)) return;
    const originalStart = new Date(appointment.startsAt);
    const durationMinutes = Math.round((new Date(appointment.endsAt).getTime() - originalStart.getTime()) / 60_000);
    const movedSlots = Math.round(((event.clientX - this.bookingDragStartX) / row.getBoundingClientRect().width) * slotCount);
    const startMinutes = Math.max(openingMinutes, Math.min(closingMinutes - durationMinutes,
      minutesOfDay(originalStart, this.store.timeZone) + movedSlots * slotMinutes));
    const start = zonedDateTime(this.store.selectedDate, minutesLabel(startMinutes), this.store.timeZone);
    const destinationStaff = this.store.activeStaffIn(this.store.selectedBranchId).find((member) => member.id === resourceId);
    if (!destinationStaff || (destinationStaff.id === appointment.staffId && start.getTime() === originalStart.getTime())) return;

    await this.store.run(async () => {
      await this.api.updateAppointment(appointment.id, {
        branchId: appointment.branchId,
        serviceId: appointment.serviceId,
        staffId: destinationStaff.id,
        customerId: appointment.customerId,
        roomId: appointment.roomId,
        startsAt: start.toISOString(),
        notes: appointment.notes ?? '',
      });
      await this.store.reloadAppointments();
    });
  }

  protected endBookingDrag(): void {
    this.bookingDraggedAppointmentId = '';
    this.bookingDragOverResourceId = '';
  }

  protected async startBooking(appointment: Appointment): Promise<void> {
    if (appointment.status !== 'Scheduled' || this.store.busy) return;
    await this.store.run(async () => {
      this.store.replaceAppointment(await this.api.setAppointmentStatus(appointment.id, 'InProgress'));
    });
  }

  protected payBooking(appointment: Appointment): void {
    this.checkout.pay(appointment);
  }

  /** The appointment open in the edit dialog, for its status actions. */
  protected get editingAppointment(): Appointment | null {
    return this.store.appointments.find((item) => item.id === this.editingAppointmentId) ?? null;
  }

  /** Cancel or finish from the edit dialog, so the whole queue flow is reachable without leaving Booking. */
  protected async setBookingStatus(status: 'Completed' | 'Cancelled'): Promise<void> {
    const appointment = this.editingAppointment;
    if (!appointment || this.store.busy) return;
    if (status === 'Cancelled' && !confirm(`ยกเลิกคิวนัดของ “${this.store.customerName(appointment.customerId)}”? ยกเลิกแล้วย้อนกลับไม่ได้`)) return;
    const error = await this.store.run(async () => {
      this.store.replaceAppointment(await this.api.setAppointmentStatus(appointment.id, status));
    });
    if (!error) this.closeBookingDialog();
  }

  private isBookableRow(resourceId: string): boolean {
    return this.store.activeStaffIn(this.store.selectedBranchId).some((member) => member.id === resourceId);
  }

  private async trackLoad(load: Promise<void>): Promise<void> {
    this.loads += 1;
    try {
      await load;
    } finally {
      this.loads -= 1;
    }
  }

  private timeline(): { sorted: Appointment[]; byStaff: Map<string, Appointment[]> } {
    const source = this.store.appointments;
    const branchId = this.store.selectedBranchId;
    // The time zone is part of the key: the same day covers different instants in another branch's zone.
    const key = `${this.store.selectedDate}|${this.store.timeZone}|${branchId}`;
    if (this.timelineCache?.source === source && this.timelineCache.key === key) return this.timelineCache;
    const sorted = source
      .filter((appointment) => appointment.branchId === branchId)
      .map((appointment) => ({ appointment, start: new Date(appointment.startsAt) }))
      .filter(({ start }) => localDateValue(start, this.store.timeZone) === this.store.selectedDate)
      .sort((first, second) => first.start.getTime() - second.start.getTime())
      .map(({ appointment }) => appointment);
    const byStaff = new Map<string, Appointment[]>();
    for (const appointment of sorted) {
      const { start, end } = this.visibleRange(appointment);
      if (end <= start) continue;
      const row = byStaff.get(appointment.staffId);
      if (row) row.push(appointment);
      else byStaff.set(appointment.staffId, [appointment]);
    }
    this.timelineCache = { source, key, sorted, byStaff };
    return this.timelineCache;
  }

  /** Start/end as minutes since midnight, clipped to the visible 09:00–22:00 window. */
  private visibleRange(appointment: Appointment): { start: number; end: number } {
    const start = new Date(appointment.startsAt);
    const end = new Date(appointment.endsAt);
    const clip = (minutes: number) => Math.max(openingMinutes, Math.min(closingMinutes, minutes));
    return {
      start: clip(minutesOfDay(start, this.store.timeZone)),
      end: clip(minutesOfDay(end, this.store.timeZone)),
    };
  }

  private minutesPercent(minutes: number): number {
    return (minutes / (closingMinutes - openingMinutes)) * 100;
  }

  private slotFromPointer(event: MouseEvent, row: HTMLElement): number {
    const bounds = row.getBoundingClientRect();
    return Math.max(0, Math.min(slotCount - 1, Math.floor(((event.clientX - bounds.left) / bounds.width) * slotCount)));
  }
}

function minutesLabel(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
