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
  monthlyPrice: number;
  isActive: boolean;
}

export interface TenantSubscription {
  tenantId: string;
  planId: string;
  planCode: string;
  planName: string;
  monthlyPrice: number;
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
