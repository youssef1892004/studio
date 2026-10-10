export interface PlanConfig {
  name: 'free' | 'starter' | 'pro';
  displayName: string;
  aiBudgetUsd: number;
  transcriptionMinutesLimit: number;
  operationLimitsUsd?: Record<string, number>;
  softLimitThreshold: number; // e.g. 0.8 (80%)
  hardLimitThreshold: number; // e.g. 1.0 (100%)
}

export interface UserUsageStatus {
  allowed: boolean;
  warning: boolean;
  reason?: string;
  plan: string;
  period: string; // e.g. '2026-08'
  aiCostUsd: number;
  aiReservedUsd: number;
  aiLimitUsd: number;
  aiRemainingUsd: number;
  aiPercentageUsed: number;
  transcriptionMinutesUsed: number;
  transcriptionMinutesLimit: number;
  transcriptionRemainingMinutes: number;
  transcriptionPercentageUsed: number;
}

export interface ReservationResult {
  allowed: boolean;
  warning: boolean;
  reason?: string;
  estimatedCostUsd: number;
  status: UserUsageStatus;
}
