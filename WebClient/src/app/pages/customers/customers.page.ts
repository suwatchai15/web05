import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';
import { dateLabel } from '../../core/format';
import { MassageApi } from '../../core/massage-api';
import { Customer, CustomerMembership, CustomerType, MembershipTier } from '../../core/models';
import { WorkspaceStore } from '../../core/workspace.store';
import { DATA_TABLE, TableView } from '../../shared/data-table';

type CustomerFilter = 'all' | CustomerType | 'phone' | 'email' | 'today';

const emptyCustomerForm = (): { name: string; email: string; phone: string; notes: string; type: CustomerType } =>
  ({ name: '', email: '', phone: '', notes: '', type: 'ลูกค้าใหม่' });

@Component({
  // Pages keep async results in their own fields; Eager lets the shell's markForCheck (via store.run) refresh them.
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DecimalPipe, FormsModule, NgSelectModule, ...DATA_TABLE],
  selector: 'app-customers-page',
  styles: ':host { display: contents; }',
  styleUrl: '../../workspace.scss',
  templateUrl: './customers.page.html',
})
export class CustomersPage implements OnInit {
  /** Sort + paging for the customer table. */
  protected readonly customerView = new TableView<Customer>({
    name: (customer) => customer.name,
    contact: (customer) => customer.phone || customer.email,
    membership: (customer) => this.membershipFor(customer.id)?.pointsBalance ?? null,
    visits: (customer) => this.customerAppointmentCount(customer.id),
  });
  protected customerSearch = '';
  protected customerFilter: CustomerFilter = 'all';
  protected customerForm = emptyCustomerForm();
  protected editingCustomerId = '';
  protected customerCreateOpen = false;
  protected customerDeleteTarget: Customer | null = null;
  protected membershipTiers: MembershipTier[] = [];
  protected customerMemberships: CustomerMembership[] = [];
  protected membershipSelections: Record<string, string> = {};
  private customerSearchResults: Customer[] = [];
  private customerSearchSequence = 0;

  constructor(
    protected readonly store: WorkspaceStore,
    private readonly api: MassageApi,
  ) {}

  ngOnInit(): void {
    // The "booked on the selected date" filter and counts read the shared appointment list.
    void this.store.loadAppointmentsOnEnter();
    void this.store.run(async () => {
      const [memberships, tiers] = await Promise.all([
        this.api.customerMemberships(),
        this.store.canManage ? this.api.membershipTiers() : Promise.resolve([]),
      ]);
      this.customerMemberships = memberships;
      this.membershipTiers = tiers;
      this.membershipSelections = Object.fromEntries(
        memberships.map((membership) => [membership.customerId, membership.tierId]),
      );
    });
  }

  protected get selectedDateLabel(): string {
    return dateLabel(this.store.selectedDate);
  }

  protected get filteredCustomers(): Customer[] {
    const results = this.customerSearch.trim() ? this.customerSearchResults : this.store.customers;
    return results.filter((customer) => {
      if (this.customerFilter === 'all') return true;
      if (this.customerFilter === 'phone') return !!customer.phone?.trim();
      if (this.customerFilter === 'email') return !!customer.email?.trim();
      if (this.customerFilter === 'today') return this.store.selectedAppointments.some((appointment) => appointment.customerId === customer.id);
      return customer.type === this.customerFilter;
    });
  }

  protected get customersWithContact(): number {
    return this.store.customers.filter((customer) => !!customer.phone?.trim() || !!customer.email?.trim()).length;
  }

  protected get customersToday(): number {
    return new Set(this.store.selectedAppointments.map((appointment) => appointment.customerId)).size;
  }

  protected customerAppointmentCount(customerId: string): number {
    return this.store.selectedAppointments.filter((appointment) => appointment.customerId === customerId).length;
  }

  protected membershipFor(customerId: string): CustomerMembership | undefined {
    return this.customerMemberships.find((membership) => membership.customerId === customerId);
  }

  protected async assignMembership(customerId: string): Promise<void> {
    const tierId = this.membershipSelections[customerId];
    if (!tierId) return;
    await this.store.run(async () => {
      await this.api.assignCustomerMembership(customerId, tierId);
      this.customerMemberships = await this.api.customerMemberships();
      this.membershipSelections[customerId] = tierId;
    });
  }

  protected customerInitial(name: string): string {
    return name.trim().slice(0, 1) || 'ล';
  }

  protected async searchCustomers(query: string): Promise<void> {
    this.customerSearch = query;
    this.customerView.firstPage();
    await this.store.run(() => this.refreshSearchResults());
  }

  protected openCustomerCreate(): void {
    this.store.errorMessage = '';
    this.editingCustomerId = '';
    this.customerForm = emptyCustomerForm();
    this.customerCreateOpen = true;
  }

  protected editCustomer(customer: Customer): void {
    this.store.errorMessage = '';
    this.editingCustomerId = customer.id;
    this.customerForm = {
      name: customer.name,
      email: customer.email ?? '',
      phone: customer.phone ?? '',
      notes: customer.notes ?? '',
      type: customer.type ?? 'ทั่วไป',
    };
    this.customerCreateOpen = true;
  }

  protected closeCustomerForm(): void {
    this.customerCreateOpen = false;
    this.editingCustomerId = '';
    this.customerForm = emptyCustomerForm();
    this.store.errorMessage = '';
  }

  protected async createCustomer(): Promise<void> {
    await this.store.run(async () => {
      if (this.editingCustomerId) await this.api.updateCustomer(this.editingCustomerId, this.customerForm);
      else await this.api.createCustomer(this.customerForm);
      this.customerForm = emptyCustomerForm();
      this.editingCustomerId = '';
      await this.store.reloadCustomers();
      await this.refreshSearchResults();
      this.customerCreateOpen = false;
    });
  }

  protected openCustomerDeleteConfirm(customer: Customer): void {
    this.store.errorMessage = '';
    this.customerDeleteTarget = customer;
  }

  protected cancelCustomerDelete(): void {
    if (!this.store.busy) this.customerDeleteTarget = null;
  }

  protected async confirmDeleteCustomer(): Promise<void> {
    const customer = this.customerDeleteTarget;
    if (!customer) return;
    const error = await this.store.run(async () => {
      await this.api.deleteCustomer(customer.id);
      await this.store.reloadCustomers();
      await this.refreshSearchResults();
    });
    if (error === null) this.customerDeleteTarget = null;
  }

  /** Re-runs the current search; responses that arrive after a newer search are dropped. */
  private async refreshSearchResults(): Promise<void> {
    const sequence = ++this.customerSearchSequence;
    const query = this.customerSearch.trim();
    if (!query) {
      this.customerSearchResults = [];
      return;
    }
    const results = await this.api.customers(query);
    if (sequence === this.customerSearchSequence) this.customerSearchResults = results;
  }
}
