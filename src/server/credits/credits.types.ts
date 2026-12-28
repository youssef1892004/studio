export interface PlanCreditsConfig {
  name: 'free' | 'starter' | 'creator' | 'pro' | 'business' | string;
  displayName: string;
  monthlyCredits: number;
  priceDisplay: string;
  softLimitThreshold: number; // e.g. 0.8 (80%)
  hardLimitThreshold: number; // e.g. 1.0 (100%)
}

export interface CreditWalletStatus {
  allowed: boolean;
  warning: boolean;
  unlimited?: boolean;
  reason?: string;
  plan: {
    name: string;
    displayName: string;
    monthlyCredits: number;
  };
  wallet: {
    id?: string;
    monthlyCredits: number;
    usedCredits: number;
    reservedCredits: number;
    remainingCredits: number;
    percentageUsed: number;
  };
  period: {
    start: string;
    end: string;
    resetAt: string;
  };
}

export interface CreditReservationResult {
  allowed: boolean;
  warning: boolean;
  reason?: string;
  reservationId?: string;
  entitlement?: boolean;
  requestedCredits: number;
  status: CreditWalletStatus;
}

export interface LedgerEntry {
  id: string;
  userId: string;
  operation: string;
  entryType: 'grant' | 'reserve' | 'consume' | 'release' | 'refund' | 'adjustment' | 'expiration' | string;
  credits: number;
  referenceId?: string | null;
  metadata?: Record<string, any> | null;
  createdAt: string;
}
