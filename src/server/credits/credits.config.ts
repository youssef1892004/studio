import { PlanCreditsConfig } from './credits.types';

export const CREDIT_PLANS: Record<string, PlanCreditsConfig> = {
  free: {
    name: 'free',
    displayName: 'الباقة المجانية',
    monthlyCredits: 100,
    priceDisplay: '0 EGP',
    softLimitThreshold: 0.8,
    hardLimitThreshold: 1.0,
  },
  starter: {
    name: 'starter',
    displayName: 'الباقة الأساسية',
    monthlyCredits: 1000,
    priceDisplay: '150 EGP / شهرياً',
    softLimitThreshold: 0.8,
    hardLimitThreshold: 1.0,
  },
  creator: {
    name: 'creator',
    displayName: 'باقة صانع المحتوى',
    monthlyCredits: 2500,
    priceDisplay: '$5 / شهرياً',
    softLimitThreshold: 0.8,
    hardLimitThreshold: 1.0,
  },
  pro: {
    name: 'pro',
    displayName: 'الباقة الاحترافية (PRO)',
    monthlyCredits: 6000,
    priceDisplay: '$10 / شهرياً',
    softLimitThreshold: 0.8,
    hardLimitThreshold: 1.0,
  },
  business: {
    name: 'business',
    displayName: 'باقة الشركات (Custom)',
    monthlyCredits: 20000,
    priceDisplay: 'تواصل معنا',
    softLimitThreshold: 0.8,
    hardLimitThreshold: 1.0,
  },
};

/**
 * Resolves Hasura plan name string to standard PlanCreditsConfig object.
 */
export function getPlanCreditsConfig(planNameOrId?: string | null): PlanCreditsConfig {
  if (!planNameOrId) return CREDIT_PLANS.free;

  const normalized = planNameOrId.trim().toLowerCase();

  if (normalized === 'starter' || normalized.includes('أساسية') || normalized.includes('اساسية')) {
    return CREDIT_PLANS.starter;
  }

  if (normalized === 'creator' || normalized.includes('صانع المحتوى') || normalized.includes('محتوى')) {
    return CREDIT_PLANS.creator;
  }

  if (normalized === 'pro' || normalized === 'باقة الشركات' || normalized.includes('احترافية')) {
    return CREDIT_PLANS.pro;
  }

  if (normalized === 'business' || normalized.includes('custom') || normalized.includes('شركات خاص')) {
    return CREDIT_PLANS.business;
  }

  return CREDIT_PLANS.free;
}
