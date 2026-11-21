export interface Branch {
  id: string;
  name: string;
  address: string | null;
  timeZone: string;
  isActive: boolean;
}

export interface MassageService {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
  isActive: boolean;
}

export interface StaffMember {
  id: string;
  branchId: string;
  name: string;
  email: string | null;
  isActive: boolean;
}

export type CustomerType = 'VIP' | 'สมาชิก' | 'ลูกค้าใหม่' | 'ทั่วไป';

export interface Customer {
  id: string;
  name: string;
  type: CustomerType;
  email: string | null;
  phone: string | null;
  notes: string | null;
}

export interface MembershipTier {
  id: string;
  name: string;
  pointsPer100Baht: number;
  bahtPerPoint: number;
  isActive: boolean;
}

export type MembershipTierRequest = Omit<MembershipTier, 'id'>;

/** `FreeService`: a service given free (worth its price when redeemed). `Discount`: baht off the bill. */
export type RewardKind = 'FreeService' | 'Discount';

/** A reward members exchange points for at POS, one per bill. */
export interface Reward {
  id: string;
  name: string;
  description: string;
  kind: RewardKind;
  pointCost: number;
  discountAmount: number;
  serviceId: string | null;
  serviceName: string | null;
  /** Baht it takes off: the service's current price, or the fixed discount. */
  value: number;
  /** 0 = unlimited. */
  maxRedemptions: number;
  redeemedCount: number;
  /** Left to redeem; null when unlimited. */
  remaining: number | null;
  minimumTierId: string | null;
  minimumTierName: string | null;
  isActive: boolean;
  /** Only when listed for a customer: why they can't redeem it now (null = they can). */
  unavailableReason: string | null;
}

export interface RewardRequest {
  name: string;
  description: string;
  kind: RewardKind;
  pointCost: number;
  discountAmount: number | null;
  serviceId: string | null;
  maxRedemptions: number;
  minimumTierId: string | null;
  isActive: boolean;
}

/** Pays a therapist per sale line: `Percent` of the line total, or a `Fixed` baht amount per unit sold. */
export interface CommissionRule {
  id: string;
  name: string;
  /** null = applies to every branch / service / therapist. */
  branchId: string | null;
  serviceId: string | null;
  staffId: string | null;
  calculationType: 'Percent' | 'Fixed';
  value: number;
  /** Tie-breaker: among matching rules the most specific (branch/service/staff set) wins, then the highest priority. */
  priority: number;
  isActive: boolean;
}

export type CommissionRuleRequest = Omit<CommissionRule, 'id'>;

/** A plan as the shop sees it. Limits are null when unlimited. */
export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  /** Price of one billing cycle. */
  price: number;
  billingCycleMonths: number;
  maxBranches: number | null;
  maxUsers: number | null;
  maxBillsPerDay: number | null;
  isCurrent: boolean;
}

export type RenewalPaymentMethod = 'QrPromptPay' | 'BankTransfer';
export type RenewalStatus = 'Pending' | 'Confirmed' | 'Rejected';

export interface RenewalRequestInfo {
  id: string;
  planId: string | null;
  planName: string;
  unitPrice: number;
  cycles: number;
  months: number;
  amount: number;
  paymentMethod: RenewalPaymentMethod;
  paymentReference: string | null;
  status: RenewalStatus;
  rejectionReason: string | null;
  requestedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
  newEndsAt: string | null;
  /** True once a payment slip is attached. */
  hasSlip: boolean;
}

/** GET /api/plan-limits: the plan's limits (null = unlimited) and current usage, for every role. */
export interface PlanLimitsStatus {
  planName: string | null;
  maxBranches: number | null;
  maxUsers: number | null;
  maxBillsPerDay: number | null;
  branches: number;
  users: number;
  billsToday: number;
}

/** GET /api/subscription: the shop's plan, usage against its limits, plans it may renew to, and requests. */
export interface SubscriptionOverview {
  plan: SubscriptionPlan | null;
  isTrial: boolean;
  startsAt: string | null;
  endsAt: string | null;
  status: string | null;
  usage: { branches: number; users: number; billsToday: number };
  plans: SubscriptionPlan[];
  renewals: RenewalRequestInfo[];
}

export interface CreateRenewalRequest {
  planId: string;
  cycles: number;
  paymentMethod: RenewalPaymentMethod;
  paymentReference: string | null;
}

export interface CustomerMembership {
  customerId: string;
  customerName: string;
  tierId: string;
  tierName: string;
  pointsBalance: number;
  bahtPerPoint: number;
  /** False when the shop switched the tier off: the member then neither earns nor redeems points. */
  tierIsActive: boolean;
}

/** Paid-sale totals for one customer (customers with no paid sale are left out). */
export interface CustomerStats {
  customerId: string;
  saleCount: number;
  totalSpent: number;
  lastSaleAt: string;
}

export interface CustomerSale {
  id: string;
  saleNumber: string;
  status: 'Paid' | 'Voided';
  total: number;
  earnedPoints: number;
  redeemedPoints: number;
  createdAt: string;
  serviceNames: string[];
  rewardName: string | null;
}

export interface CustomerPointEntry {
  id: string;
  points: number;
  /** `Sale accrual`, `Sale redemption`, `Sale void refund`, `Sale void reversal` or `Demo opening balance`. */
  reason: string;
  saleId: string | null;
  saleNumber: string | null;
  createdAt: string;
}

/** Lifetime points earned/used and the latest ledger entries. */
export interface CustomerPoints {
  earned: number;
  used: number;
  entries: CustomerPointEntry[];
}

export interface TenantTaxSettings {
  vatEnabled: boolean;
  vatRate: number;
  sellerName: string;
  sellerTaxId: string;
  sellerAddress: string;
  sellerPhone: string;
  sellerBranchCode: string;
}

export type FinancialDocumentType = 'Receipt' | 'TaxInvoice' | 'ReceiptTaxInvoice';
export type FinancialDocumentStatus = 'Issued' | 'Cancelled';

export interface FinancialDocument {
  id: string;
  saleId: string;
  replacesDocumentId: string | null;
  documentNumber: string;
  documentType: FinancialDocumentType;
  status: FinancialDocumentStatus;
  issuedAt: string;
  sellerName: string;
  sellerTaxId: string;
  sellerAddress: string;
  sellerPhone: string;
  sellerBranchCode: string;
  buyerType: 'Individual' | 'Juristic';
  buyerName: string;
  buyerTaxId: string | null;
  buyerAddress: string | null;
  buyerBranchCode: string | null;
  cancellationReason: string | null;
  cancelledAt: string | null;
  reissueReason: string | null;
  sale: Sale;
}

export interface Room {
  id: string;
  branchId: string;
  name: string;
  isActive: boolean;
}

export interface Appointment {
  id: string;
  branchId: string;
  serviceId: string;
  staffId: string;
  customerId: string;
  roomId: string;
  startsAt: string;
  endsAt: string;
  status: 'Scheduled' | 'InProgress' | 'Completed' | 'Cancelled';
  paidSaleId: string | null;
  notes: string | null;
}

export interface SaleItem {
  id: string;
  serviceId: string | null;
  serviceName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  commissionAmount: number;
}

export interface Sale {
  id: string;
  saleNumber: string;
  branchId: string;
  customerId: string | null;
  staffId: string | null;
  roomId: string | null;
  paymentMethod: 'Cash' | 'BankTransfer' | 'Card';
  /** Voided sales stay listed for audit but are excluded from sales totals. */
  status: 'Paid' | 'Voided';
  voidedAt?: string | null;
  voidReason?: string | null;
  subtotal: number;
  discount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  redeemedPoints: number;
  earnedPoints: number;
  /** The reward redeemed on this bill, if any; its value is part of `discount`. */
  rewardId?: string | null;
  rewardName?: string | null;
  rewardDiscount?: number;
  rewardPoints?: number;
  createdAt: string;
  items: SaleItem[];
  /** The stored receipt document; returned when a sale is created or fetched by id. */
  receipt?: SaleReceipt | null;
}

export interface SaleReceipt {
  documentNumber: string;
  sellerName: string;
  sellerTaxId: string | null;
  sellerAddress: string;
  sellerPhone: string | null;
  sellerBranchCode: string | null;
}

export interface DemoDataStatus {
  enabled: boolean;
  seeded: boolean;
}

export interface DemoDataSeedResult {
  created: boolean;
  message: string;
  branches: number;
  services: number;
  staff: number;
  rooms: number;
  customers: number;
  appointments: number;
  sales: number;
  membershipTiers: number;
  memberships: number;
}

export interface CurrentUser {
  id: string;
  email: string;
  role: string;
  fullName: string | null;
  phoneNumber: string | null;
  /** When the shop's trial or plan ends; null when it has no end date or no subscription. */
  subscriptionEndsAt?: string | null;
  isTrial?: boolean;
  /** False once the trial/plan has lapsed: the API then only allows renewing (Owner/Manager). */
  subscriptionActive?: boolean;
}

export interface TenantUser {
  id: string;
  email: string;
  role: 'Owner' | 'Manager' | 'Staff';
  isActive: boolean;
  fullName: string | null;
  phoneNumber: string | null;
}

export interface WorkShift {
  startTime: string;
  endTime: string;
}

export interface StaffScheduleDay {
  dayOfWeek: number;
  shifts: WorkShift[];
}

export interface StaffSchedule {
  days: StaffScheduleDay[];
}

export interface StaffScheduleException {
  id: string;
  date: string;
  isDayOff: boolean;
  shifts: WorkShift[];
}
