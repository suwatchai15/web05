import { Injectable } from '@angular/core';
import { Appointment, MassageService, Sale } from './models';

export type PosCartItem = { service: MassageService; quantity: number };

/**
 * The POS cart outlives the POS page so staff can switch menus mid-sale,
 * and Booking hands an appointment over to POS for payment through it.
 */
@Injectable({ providedIn: 'root' })
export class PosSession {
  cart: PosCartItem[] = [];
  customerId = '';
  staffId = '';
  roomId = '';
  paymentMethod: Sale['paymentMethod'] = 'Cash';
  /**
   * Points and reward chosen for this cart. They live here, with the cart, so leaving POS and coming back
   * doesn't drop them while a free-service reward's service is still in the cart (it would then be charged).
   */
  pointsToRedeem: number | null = 0;
  rewardId = '';
  /** Appointment being paid for; the sale is linked to it so Booking shows it as paid. */
  pendingAppointment: Appointment | null = null;
  lastSale: Sale | null = null;

  startCheckout(appointment: Appointment, service: MassageService): void {
    this.customerId = appointment.customerId;
    this.staffId = appointment.staffId;
    this.roomId = appointment.roomId;
    this.cart = [{ service, quantity: 1 }];
    this.pendingAppointment = appointment;
    this.lastSale = null;
    this.pointsToRedeem = 0;
    this.rewardId = '';
  }

  /** Empties the cart and drops the appointment it was paying for. */
  clearCart(): void {
    this.cart = [];
    this.pendingAppointment = null;
  }

  reset(): void {
    this.cart = [];
    this.pointsToRedeem = 0;
    this.rewardId = '';
    this.customerId = '';
    this.staffId = '';
    this.roomId = '';
    this.paymentMethod = 'Cash';
    this.pendingAppointment = null;
    this.lastSale = null;
  }
}
