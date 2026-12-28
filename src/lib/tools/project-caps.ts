import { PLANS } from '@/constants/plans';
import type { ProjectPlanCapInfo } from './types';

/**
 * Single source of truth for per-plan project caps, derived alongside PLANS.
 * null = unlimited projects.
 */
const PLAN_PROJECT_CAPS: Readonly<Record<string, number | null>> = {
  free: 3,
  test: 10,
  starter: 20,
  creator: 50,
  pro: null,
  business: null,
};

export function getPlanProjectCap(planId: string): number | null {
  const normalized = normalizePlanId(planId);
  return Object.prototype.hasOwnProperty.call(PLAN_PROJECT_CAPS, normalized)
    ? PLAN_PROJECT_CAPS[normalized]
    : 3;
}

export function normalizePlanId(rawName?: string | null): string {
  const val = String(rawName || '').trim().toLowerCase();
  if (!val) return 'free';
  if (val.includes('business') || val.includes('enterprise') || val.includes('شركات') || val.includes('مؤسس')) {
    return 'business';
  }
  if (val.includes('pro') || val.includes('احتراف')) return 'pro';
  if (val.includes('creator') || val.includes('صناع') || val.includes('مبدع')) return 'creator';
  if (val.includes('starter') || val.includes('basic') || val.includes('مبتدئ') || val.includes('أساس')) {
    return 'starter';
  }
  if (val.includes('test') || val.includes('تجريب')) return 'test';
  if (val.includes('free') || val.includes('مجان')) return 'free';
  return 'free';
}

/**
 * Resolves the active plan's project cap and the lowest-tier plan that raises it.
 * Used so limit UIs never dead-end users with "delete an old project".
 */
export function resolveProjectPlanCap(rawPlanName?: string | null): ProjectPlanCapInfo {
  const currentPlanId = normalizePlanId(rawPlanName);
  const currentIndex = Math.max(0, PLANS.findIndex((p) => p.id === currentPlanId));
  const currentPlan = PLANS[currentIndex] || PLANS[0];
  const currentCap = getPlanProjectCap(currentPlan.id);

  if (currentCap === null) {
    return {
      currentPlanId: currentPlan.id,
      currentPlanNameKey: currentPlan.nameKey,
      currentCap: null,
      nextPlanId: null,
      nextPlanNameKey: null,
      nextPlanCap: null,
      nextPlanPriceEGP: null,
      nextPlanPriceUSD: null,
    };
  }

  // Pick the first higher plan (skipping the 5 EGP payment-test tier) that raises the cap.
  const nextPlan = PLANS.slice(currentIndex + 1).find((p) => {
    if (p.id === 'test') return false;
    const cap = getPlanProjectCap(p.id);
    return cap === null || cap > currentCap;
  });

  return {
    currentPlanId: currentPlan.id,
    currentPlanNameKey: currentPlan.nameKey,
    currentCap,
    nextPlanId: nextPlan ? nextPlan.id : null,
    nextPlanNameKey: nextPlan ? nextPlan.nameKey : null,
    nextPlanCap: nextPlan ? getPlanProjectCap(nextPlan.id) : null,
    nextPlanPriceEGP: nextPlan ? nextPlan.priceMonthly.egp : null,
    nextPlanPriceUSD: nextPlan ? nextPlan.priceMonthly.usd : null,
  };
}

export function resolvePlanDisplayName(
  dictionary: Record<string, any> | undefined,
  nameKey: string | null | undefined,
  fallbackId: string | null | undefined
): string {
  if (dictionary && nameKey) {
    const parts = nameKey.split('.');
    let cursor: any = dictionary;
    for (const p of parts) {
      cursor = cursor?.[p];
    }
    if (typeof cursor === 'string' && cursor.trim()) return cursor;
  }
  return String(fallbackId || 'starter');
}
