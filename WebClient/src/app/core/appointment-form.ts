import { Appointment } from './models';
import { localDateValue, timeValue, zonedDateTime } from './format';
import { WorkspaceStore } from './workspace.store';

export interface AppointmentForm {
  branchId: string;
  serviceId: string;
  staffId: string;
  customerId: string;
  roomId: string;
  date: string;
  time: string;
  notes: string;
}

/**
 * A new-appointment form for the working branch. Service and room start on the first active one; customer and
 * therapist start empty and must be picked: a preselected first customer got the visit's bill and points when
 * nobody changed it, and a preselected first therapist its commission.
 */
export function defaultAppointmentForm(store: WorkspaceStore): AppointmentForm {
  const branchId = store.selectedBranchId;
  return {
    branchId,
    serviceId: store.services.find((service) => service.isActive)?.id ?? '',
    staffId: '',
    customerId: '',
    roomId: store.activeRoomsIn(branchId)[0]?.id ?? '',
    date: store.selectedDate,
    time: '10:00',
    notes: '',
  };
}

/** `timeZone` is the appointment branch's: the form shows the branch's wall-clock date and time. */
export function appointmentFormFrom(appointment: Appointment, timeZone: string): AppointmentForm {
  return {
    branchId: appointment.branchId,
    serviceId: appointment.serviceId,
    staffId: appointment.staffId,
    customerId: appointment.customerId,
    roomId: appointment.roomId,
    date: localDateValue(new Date(appointment.startsAt), timeZone),
    time: timeValue(new Date(appointment.startsAt), timeZone),
    notes: appointment.notes ?? '',
  };
}

/** All of the form's picks are made (what the save button waits for). */
export function appointmentFormComplete(form: AppointmentForm): boolean {
  return !!(form.branchId && form.serviceId && form.staffId && form.customerId && form.roomId && form.date && form.time);
}

/** One choice in a form select; `unavailable` explains a kept current value that can't be booked any more. */
export interface FormOption {
  id: string;
  label: string;
  unavailable: string;
}

/**
 * The choices for a select: the bookable items, plus the form's current value when it is no longer among them
 * (switched off, or moved to another branch), so editing such an appointment shows what it had instead of a blank
 * field. That extra option is disabled; the API needs a bookable one.
 */
export function formOptions<T extends { id: string }>(
  bookable: T[], all: T[], currentId: string, label: (item: T) => string, unavailableReason: (item: T) => string,
): FormOption[] {
  const options = bookable.map((item) => ({ id: item.id, label: label(item), unavailable: '' }));
  if (currentId && !bookable.some((item) => item.id === currentId)) {
    const current = all.find((item) => item.id === currentId);
    if (current) options.unshift({ id: current.id, label: label(current), unavailable: unavailableReason(current) });
  }
  return options;
}

/** Why the form's current therapist, room or service can't be saved, or '' when all are bookable. */
export function unavailablePicks(...selects: { name: string; options: FormOption[]; value: string }[]): string {
  const stale = selects
    .map(({ name, options, value }) => ({ name, option: options.find((option) => option.id === value) }))
    .filter(({ option }) => option?.unavailable);
  return stale.length
    ? `${stale.map(({ name, option }) => `${name} "${option!.label}" ${option!.unavailable}`).join(', ')} กรุณาเลือกใหม่ก่อนบันทึก`
    : '';
}

export type AppointmentFormChoices = ReturnType<typeof appointmentFormChoices>;

/**
 * A memoized `appointmentFormChoices` for a page: templates read it on every change-detection pass, and fresh
 * option objects each time make ng-select re-render (and trip Angular's changed-after-checked check).
 */
export function appointmentFormChoicesCache(): (store: WorkspaceStore, form: AppointmentForm) => AppointmentFormChoices {
  let last: { inputs: unknown[]; choices: AppointmentFormChoices } | null = null;
  return (store, form) => {
    const inputs = [store.services, store.staff, store.rooms, form.branchId, form.serviceId, form.staffId, form.roomId];
    if (!last || inputs.some((value, index) => value !== last!.inputs[index])) {
      last = { inputs, choices: appointmentFormChoices(store, form) };
    }
    return last.choices;
  };
}

/** The service, therapist and room choices for an appointment form, and why its current picks can't be saved. */
export function appointmentFormChoices(store: WorkspaceStore, form: AppointmentForm) {
  const offBranch = (item: { isActive: boolean }) => item.isActive ? 'อยู่สาขาอื่นแล้ว' : 'ถูกปิดใช้งานแล้ว';
  const services = formOptions(store.services.filter((service) => service.isActive), store.services, form.serviceId,
    (service) => `${service.name} · ${service.durationMinutes} นาที · ฿${service.price.toLocaleString('th-TH')}`,
    () => 'ถูกปิดใช้งานแล้ว');
  const staff = formOptions(store.activeStaffIn(form.branchId), store.staff, form.staffId, (member) => member.name, offBranch);
  const rooms = formOptions(store.activeRoomsIn(form.branchId), store.rooms, form.roomId, (room) => room.name, offBranch);
  return {
    services,
    staff,
    rooms,
    problem: unavailablePicks(
      { name: 'บริการ', options: services, value: form.serviceId },
      { name: 'หมอนวด', options: staff, value: form.staffId },
      { name: 'ห้อง', options: rooms, value: form.roomId },
    ),
  };
}

/** `timeZone` is the form branch's: date and time are read as that branch's wall clock. */
export function appointmentRequest(form: AppointmentForm, timeZone: string) {
  return {
    branchId: form.branchId,
    serviceId: form.serviceId,
    staffId: form.staffId,
    customerId: form.customerId,
    roomId: form.roomId,
    startsAt: zonedDateTime(form.date, form.time, timeZone).toISOString(),
    notes: form.notes ?? '',
  };
}
