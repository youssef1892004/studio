import { PlanConfig } from './usage.types';

export const PLANS: Record<'free' | 'starter' | 'pro', PlanConfig> = {
  free: {
    name: 'free',
    displayName: 'الباقة المجانية',
    aiBudgetUsd: 0.50,
    transcriptionMinutesLimit: 15,
    softLimitThreshold: 0.8,
    hardLimitThreshold: 1.0,
  },
  starter: {
    name: 'starter',
    displayName: 'الباقة الأساسية',
    aiBudgetUsd: 2.00,
    transcriptionMinutesLimit: 60,
    softLimitThreshold: 0.8,
    hardLimitThreshold: 1.0,
  },
  pro: {
    name: 'pro',
    displayName: 'الباقة الاحترافية (PRO)',
    aiBudgetUsd: 10.00,
    transcriptionMinutesLimit: 300,
    softLimitThreshold: 0.8,
    hardLimitThreshold: 1.0,
  },
};

/**
 * Resolves Hasura plan name or ID string to standard PlanConfig object.
 */
export function getPlanConfig(planNameOrId?: string | null): PlanConfig {
  if (!planNameOrId) return PLANS.free;

  const normalized = planNameOrId.trim().toLowerCase();

  if (normalized === 'starter' || normalized.includes('أساسية') || normalized.includes('اساسية')) {
    return PLANS.starter;
  }

  if (normalized === 'pro' || normalized.includes('احترافية') || normalized.includes('شركات')) {
    return PLANS.pro;
  }

  return PLANS.free;
}
