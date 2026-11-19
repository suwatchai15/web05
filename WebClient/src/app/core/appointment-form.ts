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

/** A new-appointment form for the working branch, preselecting the first active option of each list. */
export function defaultAppointmentForm(store: WorkspaceStore): AppointmentForm {
  const branchId = store.selectedBranchId;
  return {
    branchId,
    serviceId: store.services.find((service) => service.isActive)?.id ?? '',
    staffId: store.activeStaffIn(branchId)[0]?.id ?? '',
    customerId: store.customers[0]?.id ?? '',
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
