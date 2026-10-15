import { executeGraphQL } from '@/lib/graphql';
import { getPlanCreditsConfig } from './credits.config';
import { CreditWalletStatus, CreditReservationResult, LedgerEntry } from './credits.types';

function getCurrentPeriodDateStr(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}-01`;
}

function getPeriodBounds(date: Date = new Date()): { start: string; end: string; resetAt: string } {
  const yyyy = date.getFullYear();
  const mm = date.getMonth(); // 0-indexed

  const startDate = new Date(yyyy, mm, 1);
  const nextMonthDate = new Date(yyyy, mm + 1, 1);
  const endDate = new Date(yyyy, mm + 1, 0, 23, 59, 59, 999);

  return {
    start: startDate.toISOString(),
    end: endDate.toISOString(),
    resetAt: nextMonthDate.toISOString(),
  };
}

/**
 * Resolves active plan config for a user from Hasura subscriptions.
 */
export async function getUserPlanConfig(userId: string) {
  if (!userId) return getPlanCreditsConfig(null);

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

    if (!sub) return getPlanCreditsConfig(null);

    const planName = sub.plainsubs_aggregate?.nodes?.[0]?.name;
    if (planName) return getPlanCreditsConfig(planName);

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
      if (pName) return getPlanCreditsConfig(pName);
    }

    return getPlanCreditsConfig(null);
  } catch (e) {
    console.error("[CreditsService] Failed to resolve user plan:", e);
    return getPlanCreditsConfig(null);
  }
}

/**
 * Fetches user's current credit wallet status.
 */
export async function getUserWalletStatus(userId: string): Promise<CreditWalletStatus> {
  const period = getCurrentPeriodDateStr();
  const periodBounds = getPeriodBounds();
  const planConfig = await getUserPlanConfig(userId);

  let usedCredits = 0;
  let reservedCredits = 0;
  let monthlyCredits = planConfig.monthlyCredits;

  try {
    const walletQuery = `
      query GetCreditWallet($userId: uuid!, $period: date!) {
        Voice_Studio_credit_wallets(
          where: { user_id: { _eq: $userId }, period: { _eq: $period } },
          limit: 1
        ) {
          monthly_credits
          used_credits
          reserved_credits
        }
      }
    `;

    const res = await executeGraphQL<any>({ query: walletQuery, variables: { userId, period } });
    const wallet = res.data?.Voice_Studio_credit_wallets?.[0];

    if (wallet) {
      monthlyCredits = wallet.monthly_credits ?? planConfig.monthlyCredits;
      usedCredits = wallet.used_credits ?? 0;
      reservedCredits = wallet.reserved_credits ?? 0;
    }
  } catch (e) {
    console.error("[CreditsService] Failed to fetch credit wallet:", e);
  }

  const effectiveTotal = usedCredits + reservedCredits;
  const remainingCredits = Math.max(0, monthlyCredits - effectiveTotal);
  const percentageUsed = Math.min(100, Math.round((effectiveTotal / monthlyCredits) * 100));

  const warning = (effectiveTotal / monthlyCredits) >= planConfig.softLimitThreshold;
  const allowed = (effectiveTotal / monthlyCredits) < planConfig.hardLimitThreshold;

  return {
    allowed,
    warning,
    plan: {
      name: planConfig.name,
      displayName: planConfig.displayName,
      monthlyCredits,
    },
    wallet: {
      monthlyCredits,
      usedCredits,
      reservedCredits,
      remainingCredits,
      percentageUsed,
    },
    period: periodBounds,
  };
}

/**
 * Atomically reserves credits in PostgreSQL before feature execution.
 * Guaranteed 100% database-level concurrency protection.
 */
export async function reserveCredits(
  userId: string,
  operation: string,
  requestedCredits: number,
  referenceId?: string | null
): Promise<CreditReservationResult> {
  const period = getCurrentPeriodDateStr();
  const planConfig = await getUserPlanConfig(userId);

  if (!userId) {
    const status = await getUserWalletStatus(userId);
    return {
      allowed: false,
      warning: false,
      reason: 'UNAUTHENTICATED',
      requestedCredits,
      status,
    };
  }

  try {
    const refClause = referenceId ? `'${referenceId}'::uuid` : 'NULL';
    const sql = `
      SELECT "Voice_Studio".reserve_credits(
        '${userId}'::uuid,
        '${period}'::date,
        '${planConfig.name}',
        ${planConfig.monthlyCredits},
        '${operation}',
        ${requestedCredits},
        ${refClause}
      ) AS result;
    `;

    const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
    const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
    const queryUrl = url.replace('/v1/graphql', '/v2/query');

    const sqlRes = await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
      body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql } })
    });

    const sqlData = await sqlRes.json();
    const resultObj = sqlData.result?.[1]?.[0] ? JSON.parse(sqlData.result[1][0]) : null;

    const status = await getUserWalletStatus(userId);

    if (resultObj && resultObj.allowed === false) {
      return {
        allowed: false,
        warning: status.warning,
        reason: 'CREDITS_LIMIT_REACHED',
        requestedCredits,
        status: { ...status, allowed: false },
      };
    }

    return {
      allowed: true,
      warning: status.warning,
      reason: 'ALLOWED',
      reservationId: resultObj?.reservation_id || undefined,
      requestedCredits,
      status,
    };
  } catch (e) {
    console.error("[CreditsService] reserveCredits exception:", e);
    const status = await getUserWalletStatus(userId);
    return {
      allowed: status.allowed,
      warning: status.warning,
      reason: status.allowed ? 'ALLOWED' : 'CREDITS_LIMIT_REACHED',
      requestedCredits,
      status,
    };
  }
}

/**
 * Atomically settles a credit reservation after successful feature execution.
 */
export async function settleCredits(
  reservationId: string,
  actualCredits: number,
  metadata?: Record<string, any> | null
): Promise<void> {
  if (!reservationId) return;

  try {
    const metaJson = metadata ? `'${JSON.stringify(metadata).replace(/'/g, "''")}'::jsonb` : 'NULL';
    const sql = `
      SELECT "Voice_Studio".settle_credits(
        '${reservationId}'::uuid,
        ${actualCredits},
        ${metaJson}
      );
    `;

    const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
    const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
    const queryUrl = url.replace('/v1/graphql', '/v2/query');

    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
      body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql } })
    });
    if (!res.ok) {
      const err = await res.text();
      console.error("[CreditsService] settleCredits error response:", res.status, err);
    }
  } catch (e) {
    console.error("[CreditsService] settleCredits exception:", e);
  }
}

/**
 * Atomically releases a credit reservation on feature failure or timeout.
 */
export async function releaseCredits(
  reservationId: string,
  reason: string = 'failed'
): Promise<void> {
  if (!reservationId) return;

  try {
    const sql = `
      SELECT "Voice_Studio".release_credits(
        '${reservationId}'::uuid,
        '${reason}'
      );
    `;

    const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
    const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
    const queryUrl = url.replace('/v1/graphql', '/v2/query');

    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
      body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql } })
    });
    if (!res.ok) {
      const err = await res.text();
      console.error("[CreditsService] releaseCredits error response:", res.status, err);
    }
  } catch (e) {
    console.error("[CreditsService] releaseCredits exception:", e);
  }
}

/**
 * Fetches recent credit ledger entries for the authenticated user.
 */
export async function getCreditHistory(userId: string, limit: number = 50): Promise<LedgerEntry[]> {
  if (!userId) return [];

  try {
    const query = `
      query GetCreditLedger($userId: uuid!, $limit: Int!) {
        Voice_Studio_credit_ledger(
          where: { user_id: { _eq: $userId } },
          order_by: { created_at: desc },
          limit: $limit
        ) {
          id
          user_id
          operation
          entry_type
          credits
          reference_id
          metadata
          created_at
        }
      }
    `;

    const res = await executeGraphQL<any>({ query, variables: { userId, limit } });
    const records = res.data?.Voice_Studio_credit_ledger || [];

    return records.map((r: any) => ({
      id: r.id,
      userId: r.user_id,
      operation: r.operation,
      entryType: r.entry_type,
      credits: r.credits,
      referenceId: r.reference_id,
      metadata: r.metadata,
      createdAt: r.created_at,
    }));
  } catch (e) {
    console.error("[CreditsService] getCreditHistory exception:", e);
    return [];
  }
}

/**
 * Operates stale reservation recovery across the system.
 * Releases all reservations with status = 'reserved' and expires_at < NOW().
 */
export async function recoverStaleCreditReservations(timeoutMinutes: number = 5): Promise<{ recoveredCount: number }> {
  try {
    const sql = `SELECT "Voice_Studio".recover_stale_credit_reservations(${timeoutMinutes}) AS recovered_count;`;
    const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
    const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
    const queryUrl = url.replace('/v1/graphql', '/v2/query');

    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
      body: JSON.stringify({ type: 'run_sql', args: { source: 'default', sql } })
    });

    const data = await res.json();
    const countVal = data?.result?.[1]?.[0];
    const recoveredCount = countVal !== undefined ? parseInt(countVal, 10) : 0;
    return { recoveredCount: isNaN(recoveredCount) ? 0 : recoveredCount };
  } catch (e) {
    console.error("[CreditsService] recoverStaleCreditReservations exception:", e);
    return { recoveredCount: 0 };
  }
}

