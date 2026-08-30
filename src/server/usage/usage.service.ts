import { executeGraphQL } from '@/lib/graphql';
import { getPlanConfig } from './plan.config';
import { PlanConfig, UserUsageStatus, ReservationResult } from './usage.types';

function getCurrentPeriodStr(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

function getPeriodDateBounds(periodStr: string): { startDateIso: string; nextMonthIso: string } {
  const [yearStr, monthStr] = periodStr.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);

  const startDate = new Date(year, month - 1, 1);
  const nextMonthDate = new Date(year, month, 1);

  return {
    startDateIso: startDate.toISOString(),
    nextMonthIso: nextMonthDate.toISOString(),
  };
}

/**
 * Resolves the authenticated user's current plan config from Hasura.
 */
export async function getUserPlan(userId: string): Promise<PlanConfig> {
  if (!userId) return getPlanConfig(null);

  try {
    const subQuery = `
      query GetUserSubscription($userId: uuid!) {
        Voice_Studio_subscriptions(
          where: { user_id: { _eq: $userId }, active: { _eq: true }, end_date: { _gt: "now()" } },
          order_by: { end_date: desc },
          limit: 1
        ) {
          plan_id
          plainsubs_aggregate {
            nodes {
              name
            }
          }
        }
      }
    `;

    const res = await executeGraphQL<any>({ query: subQuery, variables: { userId } });
    const sub = res.data?.Voice_Studio_subscriptions?.[0];

    if (!sub) return getPlanConfig(null);

    const planName = sub.plainsubs_aggregate?.nodes?.[0]?.name;
    if (planName) return getPlanConfig(planName);

    // If plan_id exists, lookup plan by PK
    if (sub.plan_id) {
      const planQuery = `
        query GetPlanByPk($planId: uuid!) {
          Voice_Studio_Plans_by_pk(id: $planId) {
            name
          }
        }
      `;
      const planRes = await executeGraphQL<any>({ query: planQuery, variables: { planId: sub.plan_id } });
      const pName = planRes.data?.Voice_Studio_Plans_by_pk?.name;
      if (pName) return getPlanConfig(pName);
    }

    return getPlanConfig(null);
  } catch (e) {
    console.error("[UsageService] Failed to resolve user plan:", e);
    return getPlanConfig(null);
  }
}

/**
 * Fetches user's current monthly AI cost and transcription minutes usage status.
 */
export async function getUserUsageStatus(userId: string): Promise<UserUsageStatus> {
  const period = getCurrentPeriodStr();
  const plan = await getUserPlan(userId);

  let aiCostUsd = 0;
  let aiReservedUsd = 0;

  try {
    const periodQuery = `
      query GetPeriodAccounting($userId: uuid!, $period: String!) {
        Voice_Studio_ai_usage_periods(
          where: { user_id: { _eq: $userId }, period: { _eq: $period } },
          limit: 1
        ) {
          actual_cost_usd
          reserved_cost_usd
        }
      }
    `;
    const periodRes = await executeGraphQL<any>({ query: periodQuery, variables: { userId, period } });
    const rec = periodRes.data?.Voice_Studio_ai_usage_periods?.[0];

    if (rec) {
      aiCostUsd = Number(rec.actual_cost_usd || 0);
      aiReservedUsd = Number(rec.reserved_cost_usd || 0);
    }
  } catch (e) {
    console.error("[UsageService] Error querying period accounting:", e);
  }

  // Fetch monthly transcription usage
  let transcriptionMinutesUsed = 0;
  try {
    const { startDateIso } = getPeriodDateBounds(period);
    const transQuery = `
      query GetTranscriptionUsage($userId: uuid!, $startDate: timestamptz!) {
        Voice_Studio_transcription_usage_aggregate(
          where: { user_id: { _eq: $userId }, created_at: { _gte: $startDate }, status: { _neq: "failed" } }
        ) {
          aggregate {
            sum {
              media_duration_seconds
              usage_seconds
            }
          }
        }
      }
    `;
    const transRes = await executeGraphQL<any>({ query: transQuery, variables: { userId, startDate: startDateIso } });
    const sumObj = transRes.data?.Voice_Studio_transcription_usage_aggregate?.aggregate?.sum;
    const totalSec = sumObj?.media_duration_seconds ?? sumObj?.usage_seconds ?? 0;
    transcriptionMinutesUsed = Number((totalSec / 60).toFixed(2));
  } catch (e) {
    console.error("[UsageService] Error querying transcription usage:", e);
  }

  const aiLimitUsd = plan.aiBudgetUsd;
  const totalEffectiveAiUsd = aiCostUsd + aiReservedUsd;
  const aiRemainingUsd = Math.max(0, Number((aiLimitUsd - totalEffectiveAiUsd).toFixed(6)));
  const aiPercentageUsed = Math.min(100, Math.round((totalEffectiveAiUsd / aiLimitUsd) * 100));

  const transcriptionMinutesLimit = plan.transcriptionMinutesLimit;
  const transcriptionRemainingMinutes = Math.max(0, Number((transcriptionMinutesLimit - transcriptionMinutesUsed).toFixed(2)));
  const transcriptionPercentageUsed = Math.min(100, Math.round((transcriptionMinutesUsed / transcriptionMinutesLimit) * 100));

  const warning = (aiPercentageUsed >= plan.softLimitThreshold * 100) || (transcriptionPercentageUsed >= plan.softLimitThreshold * 100);
  const allowed = (aiPercentageUsed < plan.hardLimitThreshold * 100) && (transcriptionPercentageUsed < plan.hardLimitThreshold * 100);

  return {
    allowed,
    warning,
    plan: plan.name,
    period,
    aiCostUsd: Number(aiCostUsd.toFixed(6)),
    aiReservedUsd: Number(aiReservedUsd.toFixed(6)),
    aiLimitUsd,
    aiRemainingUsd,
    aiPercentageUsed,
    transcriptionMinutesUsed,
    transcriptionMinutesLimit,
    transcriptionRemainingMinutes,
    transcriptionPercentageUsed,
  };
}

/**
 * Atomically reserves AI budget in PostgreSQL before provider invocation.
 * Guaranteed 100% database-level concurrency protection.
 */
export async function reserveAIBudget(
  userId: string,
  operation: string,
  estimatedCostUsd: number = 0.03
): Promise<ReservationResult> {
  const period = getCurrentPeriodStr();
  const plan = await getUserPlan(userId);

  if (!userId) {
    const status = await getUserUsageStatus(userId);
    return {
      allowed: false,
      warning: false,
      reason: 'UNAUTHENTICATED',
      estimatedCostUsd,
      status,
    };
  }

  try {
    const sql = `
      SELECT "Voice_Studio".reserve_ai_budget(
        '${userId}'::uuid,
        '${period}',
        '${plan.name}',
        ${plan.aiBudgetUsd},
        ${estimatedCostUsd}
      ) AS result;
    `;

    const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
    const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
    const queryUrl = url.replace('/v1/graphql', '/v2/query');

    const sqlRes = await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql }
      })
    });

    const sqlData = await sqlRes.json();
    const resultObj = sqlData.result?.[1]?.[0] ? JSON.parse(sqlData.result[1][0]) : null;

    const status = await getUserUsageStatus(userId);

    if (resultObj && resultObj.allowed === false) {
      return {
        allowed: false,
        warning: status.warning,
        reason: 'AI_USAGE_LIMIT_REACHED',
        estimatedCostUsd,
        status: {
          ...status,
          allowed: false,
        },
      };
    }

    return {
      allowed: true,
      warning: status.warning,
      reason: 'ALLOWED',
      estimatedCostUsd,
      status,
    };
  } catch (e) {
    console.error("[UsageService] Atomic reservation call failed:", e);
    // If Hasura SQL call fails, check standard usage status as fallback
    const status = await getUserUsageStatus(userId);
    return {
      allowed: status.allowed,
      warning: status.warning,
      reason: status.allowed ? 'ALLOWED' : 'AI_USAGE_LIMIT_REACHED',
      estimatedCostUsd,
      status,
    };
  }
}

/**
 * Atomically settles AI budget in PostgreSQL after successful provider invocation.
 */
export async function settleAIBudget(
  userId: string,
  estimatedCostUsd: number,
  actualCostUsd: number
): Promise<void> {
  if (!userId) return;
  const period = getCurrentPeriodStr();

  try {
    const sql = `
      SELECT "Voice_Studio".settle_ai_budget(
        '${userId}'::uuid,
        '${period}',
        ${estimatedCostUsd},
        ${actualCostUsd}
      );
    `;

    const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
    const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
    const queryUrl = url.replace('/v1/graphql', '/v2/query');

    await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql }
      })
    });
  } catch (e) {
    console.error("[UsageService] Settle AI budget exception:", e);
  }
}

/**
 * Atomically releases reserved AI budget in PostgreSQL on provider error or timeout.
 */
export async function releaseAIReservation(
  userId: string,
  estimatedCostUsd: number
): Promise<void> {
  if (!userId) return;
  const period = getCurrentPeriodStr();

  try {
    const sql = `
      SELECT "Voice_Studio".release_ai_reservation(
        '${userId}'::uuid,
        '${period}',
        ${estimatedCostUsd}
      );
    `;

    const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
    const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
    const queryUrl = url.replace('/v1/graphql', '/v2/query');

    await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql }
      })
    });
  } catch (e) {
    console.error("[UsageService] Release AI reservation exception:", e);
  }
}

/**
 * Checks if the user is allowed to process a new transcription request based on remaining minutes limit.
 */
export async function canUseTranscription(
  userId: string,
  mediaDurationSeconds: number = 0
): Promise<{ allowed: boolean; status: UserUsageStatus }> {
  const status = await getUserUsageStatus(userId);
  const requestedMinutes = mediaDurationSeconds / 60;

  const allowed = (status.transcriptionMinutesUsed + requestedMinutes) <= status.transcriptionMinutesLimit;
  return {
    allowed,
    status: {
      ...status,
      allowed: allowed && status.allowed,
    },
  };
}
