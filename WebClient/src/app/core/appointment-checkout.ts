import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { localDateValue } from './format';
import { Appointment } from './models';
import { PosSession } from './pos-session';
import { WorkspaceStore } from './workspace.store';

/** Hands a started or finished appointment over to POS for payment; shared by Booking and Appointments. */
@Injectable({ providedIn: 'root' })
export class AppointmentCheckout {
  constructor(
    private readonly store: WorkspaceStore,
    private readonly pos: PosSession,
    private readonly router: Router,
  ) {}

  /** The server only links a sale to an unpaid appointment that has started or finished. */
  canPay(appointment: Appointment): boolean {
    return !appointment.paidSaleId && (appointment.status === 'InProgress' || appointment.status === 'Completed');
  }

  pay(appointment: Appointment): void {
    if (!this.canPay(appointment)) return;
    // The booked service may have been switched off since (a voided sale reopens its booking); the server still
    // accepts it for that booking, so don't require it to be active here.
    const service = this.store.services.find((item) => item.id === appointment.serviceId);
    if (!service) {
      this.store.errorMessage = 'ไม่พบบริการของนัดหมายนี้';
      return;
    }
    this.store.selectedDate = localDateValue(new Date(appointment.startsAt), this.store.timeZoneOf(appointment.branchId));
    this.pos.startCheckout(appointment, service);
    void this.router.navigateByUrl('/pos');
  }
}
