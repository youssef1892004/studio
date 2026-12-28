import { executeGraphQL } from '@/lib/graphql';
import { hasuraPost } from '@/server/hasura-http';
import { getPlanCreditsConfig } from './credits.config';
import { CreditWalletStatus, CreditReservationResult, LedgerEntry } from './credits.types';

export class WalletUnavailableError extends Error {
  readonly code = 'WALLET_UNAVAILABLE' as const;

  constructor(message = 'wallet unavailable') {
    super(message);
    this.name = 'WalletUnavailableError';
  }
}

export interface CreditSqlTupleResult {
  columns: string[];
  rows: (string | null)[][];
}

export type CreditsSqlRunnerFn = (sql: string, readOnly?: boolean) => Promise<CreditSqlTupleResult>;

export interface CreditsServiceTestOverrides {
  sqlRunner?: CreditsSqlRunnerFn | null;
  getWalletStatus?: ((userId: string) => Promise<CreditWalletStatus>) | null;
  getPlanConfig?: ((userId: string) => Promise<ReturnType<typeof getPlanCreditsConfig>>) | null;
}

let testOverrides: CreditsServiceTestOverrides | null = null;

/**
 * Test-only dependency injection hook so billing lifecycle regression tests run
 * deterministically in memory without calling live Hasura or paid AI APIs.
 */
export function setCreditsServiceOverridesForTests(overrides: CreditsServiceTestOverrides | null): void {
  testOverrides = overrides;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidUuid(value: string, label: string): string {
  const clean = String(value || '').trim();
  if (!UUID_REGEX.test(clean)) {
    throw new Error(`Invalid ${label} UUID: ${clean}`);
  }
  return `'${clean}'::uuid`;
}

function sqlTextLiteral(value: string): string {
  const b64 = Buffer.from(String(value ?? ''), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')`;
}

function sqlJsonbLiteral(value: Record<string, any> | null | undefined): string {
  if (!value) return 'NULL';
  const b64 = Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
  return `convert_from(decode('${b64}', 'base64'), 'UTF8')::jsonb`;
}

async function defaultCreditsSqlRunner(sql: string, readOnly = false): Promise<CreditSqlTupleResult> {
  const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '';
  const secret = process.env.HASURA_ADMIN_SECRET || '';
  if (!url || !secret) {
    throw new Error('Missing HASURA_GRAPHQL_URL or HASURA_ADMIN_SECRET for credit service.');
  }
  const queryUrl = url.replace(/\/v1\/graphql\/?$/, '/v2/query');
  const res = await hasuraPost(
    queryUrl,
    {
      type: 'run_sql',
      args: {
        source: 'default',
        sql,
        read_only: readOnly,
      },
    },
    { 'x-hasura-admin-secret': secret },
    { connectTimeoutsMs: [2500, 5000], requestTimeoutMs: 15_000 }
  );
  if (!res.ok) {
    throw new Error(`Credit SQL failed (${res.status}): ${res.text.slice(0, 300)}`);
  }
  const parsed = JSON.parse(res.text);
  const result = parsed?.result;
  if (!Array.isArray(result) || result.length === 0) {
    return { columns: [], rows: [] };
  }
  const [columns, ...rows] = result;
  return { columns: columns as string[], rows };
}

function getCreditsSqlRunner(): CreditsSqlRunnerFn {
  return testOverrides?.sqlRunner || defaultCreditsSqlRunner;
}

async function hasUnlimitedCreditEntitlement(userId: string): Promise<boolean> {
  if (String(userId || '').trim() !== '1631a3d7-019c-4fd0-9afa-d7c846156954' ||
      !UUID_REGEX.test(String(userId || '').trim())) return false;
  try {
    const runner = getCreditsSqlRunner();
    const result = await runner(`SELECT auth.is_muejam_super_admin('${userId}'::uuid);`, true);
    const value = result.rows?.[0]?.[0];
    return value === 't' || value === 'true';
  } catch {
    return false;
  }
}

export interface PersistedCreditReservationRow {
  id: string;
  userId: string;
  operation: string;
  reservedCredits: number;
  status: 'reserved' | 'settled' | 'released' | string;
  referenceId: string | null;
  createdAt: string;
  expiresAt: string;
  settledAt: string | null;
}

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
  if (testOverrides?.getPlanConfig) {
    return testOverrides.getPlanConfig(userId);
  }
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
  if (testOverrides?.getWalletStatus) {
    return testOverrides.getWalletStatus(userId);
  }

  const cleanUserId = String(userId || '').trim();
  if (!UUID_REGEX.test(cleanUserId)) {
    throw new WalletUnavailableError(
      'wallet unavailable: a real authenticated account userId (UUID) is required.'
    );
  }

  if (
    !process.env.HASURA_ADMIN_SECRET?.trim() ||
    !(process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || '').trim()
  ) {
    throw new WalletUnavailableError(
      'wallet unavailable: account credits backend is not configured.'
    );
  }

  if (await hasUnlimitedCreditEntitlement(cleanUserId)) {
    return {
      allowed: true,
      warning: false,
      unlimited: true,
      plan: { name: 'super_admin', displayName: 'Super Admin', monthlyCredits: 0 },
      wallet: { monthlyCredits: 0, usedCredits: 0, reservedCredits: 0, remainingCredits: 0, percentageUsed: 0 },
      period: getPeriodBounds(),
    };
  }

  const period = getCurrentPeriodDateStr();
  const periodBounds = getPeriodBounds();
  const planConfig = await getUserPlanConfig(cleanUserId);

  let walletId: string | undefined;
  let usedCredits = 0;
  let reservedCredits = 0;
  let monthlyCredits = planConfig.monthlyCredits;

  const walletQuery = `
    query GetCreditWallet($userId: uuid!, $period: date!) {
      Voice_Studio_credit_wallets(
        where: { user_id: { _eq: $userId }, period: { _eq: $period } },
        limit: 1
      ) {
        id
        monthly_credits
        used_credits
        reserved_credits
      }
    }
  `;

  let res: any;
  try {
    res = await executeGraphQL<any>({ query: walletQuery, variables: { userId: cleanUserId, period } });
  } catch (e) {
    console.error('[CreditsService] Failed to fetch credit wallet:', e);
    throw new WalletUnavailableError(
      `wallet unavailable: failed to reach account credits backend (${e instanceof Error ? e.message : String(e)}).`
    );
  }

  if (Array.isArray(res?.errors) && res.errors.length > 0) {
    const errMsg = res.errors.map((err: any) => err?.message || 'GraphQL error').join('; ');
    console.error('[CreditsService] GraphQL errors fetching credit wallet:', errMsg);
    throw new WalletUnavailableError(`wallet unavailable: ${errMsg}`);
  }

  const wallet = res?.data?.Voice_Studio_credit_wallets?.[0];

  if (wallet) {
    walletId = typeof wallet.id === 'string' ? wallet.id : undefined;
    monthlyCredits = Number(wallet.monthly_credits ?? planConfig.monthlyCredits);
    usedCredits = Number(wallet.used_credits ?? 0);
    reservedCredits = Number(wallet.reserved_credits ?? 0);
    if (!Number.isFinite(monthlyCredits) || !Number.isFinite(usedCredits) || !Number.isFinite(reservedCredits)) {
      throw new WalletUnavailableError('wallet unavailable: corrupted wallet row.');
    }
  }

  const effectiveTotal = usedCredits + reservedCredits;
  const remainingCredits = Math.max(0, monthlyCredits - effectiveTotal);
  const percentageUsed = monthlyCredits > 0 ? Math.min(100, Math.round((effectiveTotal / monthlyCredits) * 100)) : 0;

  const warning = monthlyCredits > 0 && (effectiveTotal / monthlyCredits) >= planConfig.softLimitThreshold;
  const allowed = monthlyCredits > 0 && (effectiveTotal / monthlyCredits) < planConfig.hardLimitThreshold;

  return {
    allowed,
    warning,
    plan: {
      name: planConfig.name,
      displayName: planConfig.displayName,
      monthlyCredits,
    },
    wallet: {
      ...(walletId ? { id: walletId } : {}),
      monthlyCredits,
      usedCredits,
      reservedCredits,
      remainingCredits,
      percentageUsed,
    },
    period: periodBounds,
  };
}

function buildStatusFromReservationPayload(
  userIdPlan: ReturnType<typeof getPlanCreditsConfig>,
  payload: Record<string, any> | null
): CreditWalletStatus {
  const periodBounds = getPeriodBounds();
  const monthlyCredits = Number(payload?.monthly_credits ?? userIdPlan.monthlyCredits);
  const usedCredits = Number(payload?.used_credits ?? 0);
  const reservedCredits = Number(payload?.reserved_credits ?? 0);
  const effectiveTotal = usedCredits + reservedCredits;
  const remainingCredits = Number(
    payload?.remaining_credits ?? Math.max(0, monthlyCredits - effectiveTotal)
  );
  const percentageUsed =
    payload?.entitlement === true ? 0 : monthlyCredits > 0 ? Math.min(100, Math.round((effectiveTotal / monthlyCredits) * 100)) : 100;
  const warning =
    payload?.warning !== undefined
      ? Boolean(payload.warning)
      : monthlyCredits > 0 && effectiveTotal / monthlyCredits >= userIdPlan.softLimitThreshold;
  const allowed =
    payload?.allowed !== undefined
      ? Boolean(payload.allowed)
      : monthlyCredits > 0 && effectiveTotal / monthlyCredits < userIdPlan.hardLimitThreshold;

  return {
    allowed,
    warning,
    unlimited: payload?.entitlement === true,
    plan: {
      name: userIdPlan.name,
      displayName: userIdPlan.displayName,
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
 * Guaranteed 100% database-level concurrency protection and fail-closed safety:
 * never returns `allowed: true` without a confirmed PostgreSQL `reservationId`.
 */
export async function reserveCredits(
  userId: string,
  operation: string,
  requestedCredits: number,
  referenceId?: string | null
): Promise<CreditReservationResult> {
  const safeRequested = Math.max(1, Math.ceil(Number(requestedCredits) || 0));
  const period = getCurrentPeriodDateStr();
  const planConfig = await getUserPlanConfig(userId);

  if (!userId || !UUID_REGEX.test(String(userId).trim())) {
    const status = buildStatusFromReservationPayload(planConfig, {
      allowed: false,
      monthly_credits: planConfig.monthlyCredits,
      used_credits: 0,
      reserved_credits: 0,
      remaining_credits: 0,
    });
    return {
      allowed: false,
      warning: false,
      reason: 'UNAUTHENTICATED',
      requestedCredits: safeRequested,
      status,
    };
  }

  try {
    const userUuid = assertValidUuid(userId, 'userId');
    const refClause = referenceId ? assertValidUuid(referenceId, 'referenceId') : 'NULL';
    const sql = `
      SELECT "Voice_Studio".reserve_credits(
        ${userUuid},
        '${period}'::date,
        ${sqlTextLiteral(planConfig.name)},
        ${Math.max(0, Math.floor(planConfig.monthlyCredits))},
        ${sqlTextLiteral(operation)},
        ${safeRequested},
        ${refClause}
      ) AS result;
    `;

    const runner = getCreditsSqlRunner();
    const sqlData = await runner(sql, false);
    const rawVal = sqlData.rows?.[0]?.[0];
    const resultObj =
      typeof rawVal === 'string'
        ? JSON.parse(rawVal)
        : rawVal && typeof rawVal === 'object'
          ? (rawVal as Record<string, any>)
          : null;

    if (!resultObj) {
      const fallbackStatus = await getUserWalletStatus(userId).catch(() =>
        buildStatusFromReservationPayload(planConfig, { allowed: false })
      );
      return {
        allowed: false,
        warning: fallbackStatus.warning,
        reason: 'BILLING_SERVICE_UNAVAILABLE',
        requestedCredits: safeRequested,
        status: { ...fallbackStatus, allowed: false },
      };
    }

    const status = buildStatusFromReservationPayload(planConfig, resultObj);

    if (resultObj.allowed === false) {
      return {
        allowed: false,
        warning: status.warning,
        reason: resultObj.reason || 'CREDITS_LIMIT_REACHED',
        requestedCredits: safeRequested,
        status: { ...status, allowed: false },
      };
    }

    const confirmedReservationId =
      typeof resultObj.reservation_id === 'string' && UUID_REGEX.test(resultObj.reservation_id.trim())
        ? resultObj.reservation_id.trim()
        : undefined;

    if (!confirmedReservationId) {
      return {
        allowed: false,
        warning: status.warning,
        reason: 'BILLING_SERVICE_UNAVAILABLE',
        requestedCredits: safeRequested,
        status: { ...status, allowed: false },
      };
    }

    return {
      allowed: true,
      warning: status.warning,
      reason: 'ALLOWED',
      reservationId: confirmedReservationId,
      entitlement: resultObj.entitlement === true,
      requestedCredits: safeRequested,
      status,
    };
  } catch (e) {
    console.error("[CreditsService] reserveCredits exception (failing closed):", e);
    const status = await getUserWalletStatus(userId).catch(() =>
      buildStatusFromReservationPayload(planConfig, { allowed: false })
    );
    return {
      allowed: false,
      warning: status.warning,
      reason: 'BILLING_SERVICE_UNAVAILABLE',
      requestedCredits: safeRequested,
      status: { ...status, allowed: false },
    };
  }
}

export interface CreditFinalizationOutcome {
  success: boolean;
  idempotent?: boolean;
  reason?: string;
}

/**
 * Strict atomic settlement returning the PostgreSQL PL/pgSQL outcome (`settled`, `idempotent`, or error reason).
 */
export async function settleCreditsStrict(
  reservationId: string,
  actualCredits: number,
  metadata?: Record<string, any> | null
): Promise<CreditFinalizationOutcome> {
  if (!reservationId || !UUID_REGEX.test(String(reservationId).trim())) {
    return { success: false, reason: 'INVALID_RESERVATION_ID' };
  }

  try {
    const resUuid = assertValidUuid(reservationId, 'reservationId');
    const safeActual = Math.max(0, Math.ceil(Number(actualCredits) || 0));
    const sql = `
      SELECT "Voice_Studio".settle_credits(
        ${resUuid},
        ${safeActual},
        ${sqlJsonbLiteral(metadata)}
      ) AS result;
    `;

    const runner = getCreditsSqlRunner();
    const sqlData = await runner(sql, false);
    const rawVal = sqlData.rows?.[0]?.[0];
    const parsed =
      typeof rawVal === 'string'
        ? JSON.parse(rawVal)
        : rawVal && typeof rawVal === 'object'
          ? (rawVal as Record<string, any>)
          : null;
    if (!parsed) {
      return { success: false, reason: 'EMPTY_SETTLE_RESPONSE' };
    }
    return {
      success: Boolean(parsed.success),
      idempotent: Boolean(parsed.idempotent),
      reason: parsed.reason,
    };
  } catch (e: any) {
    console.error("[CreditsService] settleCreditsStrict exception:", e);
    return { success: false, reason: e?.message || 'SETTLE_EXCEPTION' };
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
  await settleCreditsStrict(reservationId, actualCredits, metadata);
}

/**
 * Strict atomic release returning the PostgreSQL PL/pgSQL outcome (`released`, `idempotent`, or error reason).
 */
export async function releaseCreditsStrict(
  reservationId: string,
  reason: string = 'failed'
): Promise<CreditFinalizationOutcome> {
  if (!reservationId || !UUID_REGEX.test(String(reservationId).trim())) {
    return { success: false, reason: 'INVALID_RESERVATION_ID' };
  }

  try {
    const resUuid = assertValidUuid(reservationId, 'reservationId');
    const safeReason = String(reason || 'failed').slice(0, 95);
    const sql = `
      SELECT "Voice_Studio".release_credits(
        ${resUuid},
        ${sqlTextLiteral(safeReason)}
      ) AS result;
    `;

    const runner = getCreditsSqlRunner();
    const sqlData = await runner(sql, false);
    const rawVal = sqlData.rows?.[0]?.[0];
    const parsed =
      typeof rawVal === 'string'
        ? JSON.parse(rawVal)
        : rawVal && typeof rawVal === 'object'
          ? (rawVal as Record<string, any>)
          : null;
    if (!parsed) {
      return { success: false, reason: 'EMPTY_RELEASE_RESPONSE' };
    }
    return {
      success: Boolean(parsed.success),
      idempotent: Boolean(parsed.idempotent),
      reason: parsed.reason,
    };
  } catch (e: any) {
    console.error("[CreditsService] releaseCreditsStrict exception:", e);
    return { success: false, reason: e?.message || 'RELEASE_EXCEPTION' };
  }
}

/**
 * Atomically releases a credit reservation on feature failure or timeout.
 */
export async function releaseCredits(
  reservationId: string,
  reason: string = 'failed'
): Promise<void> {
  await releaseCreditsStrict(reservationId, reason);
}

/**
 * Fetches an authoritative credit reservation row directly from PostgreSQL.
 */
export async function getCreditReservationById(
  reservationId: string
): Promise<PersistedCreditReservationRow | null> {
  if (!reservationId || !UUID_REGEX.test(String(reservationId).trim())) {
    return null;
  }
  const resUuid = assertValidUuid(reservationId, 'reservationId');
  const sql = `
    SELECT id, user_id, operation, reserved_credits, status, reference_id, created_at, expires_at, settled_at
    FROM "Voice_Studio"."credit_reservations"
    WHERE id = ${resUuid}
    LIMIT 1;
  `;
  const runner = getCreditsSqlRunner();
  const data = await runner(sql, true);
  if (!data.rows || data.rows.length === 0) return null;
  const obj: Record<string, any> = {};
  data.columns.forEach((c, idx) => {
    obj[c] = data.rows[0][idx];
  });
  return {
    id: String(obj.id),
    userId: String(obj.user_id),
    operation: String(obj.operation),
    reservedCredits: Number(obj.reserved_credits ?? 0),
    status: String(obj.status),
    referenceId: obj.reference_id ? String(obj.reference_id) : null,
    createdAt: String(obj.created_at),
    expiresAt: String(obj.expires_at),
    settledAt: obj.settled_at ? String(obj.settled_at) : null,
  };
}

/**
 * Extends `expires_at` on an active `'reserved'` reservation while a background worker
 * holds a live lease so long-running jobs are not prematurely reclaimed by stale sweeps.
 */
export async function extendCreditReservationExpiry(
  reservationId: string,
  minutesFromNow: number = 15
): Promise<boolean> {
  if (!reservationId || !UUID_REGEX.test(String(reservationId).trim())) {
    return false;
  }
  const safeMins = Math.max(2, Math.min(60, Math.floor(minutesFromNow)));
  const resUuid = assertValidUuid(reservationId, 'reservationId');
  const sql = `
    UPDATE "Voice_Studio"."credit_reservations"
       SET expires_at = GREATEST(expires_at, NOW() + (${safeMins} || ' minutes')::interval)
     WHERE id = ${resUuid}
       AND status = 'reserved'
    RETURNING id;
  `;
  const runner = getCreditsSqlRunner();
  const data = await runner(sql, false);
  return data.rows.length > 0;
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
    const safeTimeout = Math.max(0, Math.floor(Number(timeoutMinutes) || 0));
    const sql = `SELECT "Voice_Studio".recover_stale_credit_reservations(${safeTimeout}) AS recovered_count;`;
    const runner = getCreditsSqlRunner();
    const data = await runner(sql, false);
    const countVal = data.rows?.[0]?.[0];
    const recoveredCount = countVal !== undefined && countVal !== null ? parseInt(String(countVal), 10) : 0;
    return { recoveredCount: isNaN(recoveredCount) ? 0 : recoveredCount };
  } catch (e) {
    console.error("[CreditsService] recoverStaleCreditReservations exception:", e);
    return { recoveredCount: 0 };
  }
}

