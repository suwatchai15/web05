export interface Tenant {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  /** Null when the shop has never been given a subscription. */
  planName?: string | null;
  planId?: string | null;
  subscriptionStatus?: 'Active' | 'Cancelled' | null;
  subscriptionStartsAt?: string | null;
  subscriptionEndsAt?: string | null;
}

export interface PlatformPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  /** Price of one billing cycle of `billingCycleMonths` months. */
  price: number;
  billingCycleMonths: number;
  /** Limits the API enforces on the shop; null = unlimited. */
  maxBranches: number | null;
  maxUsers: number | null;
  maxBillsPerDay: number | null;
  isActive: boolean;
}

export interface TenantSubscription {
  tenantId: string;
  planId: string;
  planCode: string;
  planName: string;
  price: number;
  startsAt: string;
  endsAt: string | null;
  status: 'Active' | 'Cancelled';
}

export interface PlatformTenantUser {
  id: string;
  email: string;
  role: 'Owner' | 'Manager' | 'Staff';
  isActive: boolean;
  fullName: string | null;
  phoneNumber: string | null;
}

export interface PlatformMembershipTier {
  id: string;
  name: string;
  pointsPer100Baht: number;
  bahtPerPoint: number;
  isActive: boolean;
}

export interface CommissionOption {
  id: string;
  name: string;
  /** Set on staff options: the branch the staff member works at. */
  branchId?: string | null;
}

export interface PlatformCommissionOptions {
  branches: CommissionOption[];
  services: CommissionOption[];
  staff: CommissionOption[];
}

export interface PlatformCommissionRule {
  id: string;
  name: string;
  branchId: string | null;
  serviceId: string | null;
  staffId: string | null;
  calculationType: 'Percent' | 'Fixed';
  value: number;
  priority: number;
  isActive: boolean;
}

export type RenewalStatus = 'Pending' | 'Confirmed' | 'Rejected';
export type RenewalPaymentMethod = 'QrPromptPay' | 'BankTransfer';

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
  /** True once the shop attached a payment slip. */
  hasSlip: boolean;
}

/** A shop's renewal request with the shop and its current end date, for the admin's review queue. */
export interface PlatformRenewal {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  currentEndsAt: string | null;
  renewal: RenewalRequestInfo;
  /** For a pending request: the end date confirming it now would set. */
  confirmEndsAt?: string | null;
}

/** A limit of the requested plan the shop already exceeds (GET /api/platform/renewals/{id}/limit-check). */
export interface PlanOverLimit {
  limit: 'Branches' | 'Users';
  used: number;
  max: number;
}

/** `checked` is false when the shop's database couldn't be read (suspended shop or unreachable). */
export interface RenewalLimitCheck {
  checked: boolean;
  overLimits: PlanOverLimit[];
}

/** What a shop uses now, compared with its plan's limits. */
export interface TenantUsage {
  branches: number;
  users: number;
  billsToday: number;
}
