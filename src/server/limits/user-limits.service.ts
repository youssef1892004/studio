import { executeGraphQL } from '@/lib/graphql';

export interface UserLimitDetails {
  max: number;
  used: number;
  remaining: number;
  allowed: boolean;
}

export interface UserLimitsResponse {
  user_id: string;
  projects: UserLimitDetails;
  transcriptions: UserLimitDetails;
}

export interface TranscriptionReservationResult {
  allowed: boolean;
  reason?: string;
  usage_id?: string;
  max: number;
  used: number;
  remaining: number;
}

function getHasuraConfig() {
  const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || 'https://graphql.muejam.com/v1/graphql';
  const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
  const queryUrl = url.replace('/v1/graphql', '/v2/query');
  return { queryUrl, secret };
}

/**
 * Fetches the user's project and transcription limits atomically from PostgreSQL.
 */
export async function getUserLimits(userId: string): Promise<UserLimitsResponse> {
  const fallback: UserLimitsResponse = {
    user_id: userId,
    projects: { max: 3, used: 0, remaining: 3, allowed: true },
    transcriptions: { max: 3, used: 0, remaining: 3, allowed: true },
  };

  if (!userId) return fallback;

  try {
    const { queryUrl, secret } = getHasuraConfig();
    const sql = `SELECT "Voice_Studio".get_user_limits('${userId}'::uuid) AS limits;`;

    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': secret,
      },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql },
      }),
    });

    if (!res.ok) {
      console.error('[UserLimitsService] Failed to query user limits:', res.status);
      return fallback;
    }

    const data = await res.json();
    const rawLimits = data.result?.[1]?.[0];
    if (rawLimits) {
      return typeof rawLimits === 'string' ? JSON.parse(rawLimits) : rawLimits;
    }

    return fallback;
  } catch (err) {
    console.error('[UserLimitsService] getUserLimits exception:', err);
    return fallback;
  }
}

/**
 * Atomically checks and reserves 1 transcription usage in PostgreSQL.
 * Protected by database-level row lock.
 */
export async function checkAndReserveTranscription(
  userId: string,
  provider: string = 'runpod'
): Promise<TranscriptionReservationResult> {
  const defaultRejected: TranscriptionReservationResult = {
    allowed: false,
    reason: 'UNAUTHENTICATED',
    max: 3,
    used: 3,
    remaining: 0,
  };

  if (!userId) return defaultRejected;

  try {
    const { queryUrl, secret } = getHasuraConfig();
    const safeProvider = provider.replace(/'/g, "''");
    const sql = `SELECT "Voice_Studio".check_and_reserve_transcription('${userId}'::uuid, '${safeProvider}') AS result;`;

    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': secret,
      },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql },
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      console.error('[UserLimitsService] checkAndReserveTranscription failed:', res.status, err);
      return defaultRejected;
    }

    const data = await res.json();
    const rawResult = data.result?.[1]?.[0];
    if (rawResult) {
      const parsed = typeof rawResult === 'string' ? JSON.parse(rawResult) : rawResult;
      return parsed;
    }

    return defaultRejected;
  } catch (err) {
    console.error('[UserLimitsService] checkAndReserveTranscription exception:', err);
    return defaultRejected;
  }
}

/**
 * Marks transcription as completed in PostgreSQL.
 */
export async function completeTranscription(
  usageId: string,
  durationSeconds: number,
  providerJobId?: string
): Promise<void> {
  if (!usageId) return;

  try {
    const { queryUrl, secret } = getHasuraConfig();
    const safeJobId = providerJobId ? `'${providerJobId.replace(/'/g, "''")}'` : 'NULL';
    const sql = `SELECT "Voice_Studio".complete_transcription('${usageId}'::uuid, ${Math.round(durationSeconds)}, ${safeJobId});`;

    await fetch(queryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': secret,
      },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql },
      }),
    });
  } catch (err) {
    console.error('[UserLimitsService] completeTranscription exception:', err);
  }
}

/**
 * Rolls back transcription usage if the job failed or was aborted.
 */
export async function rollbackTranscription(
  usageId: string,
  errorMessage?: string
): Promise<void> {
  if (!usageId) return;

  try {
    const { queryUrl, secret } = getHasuraConfig();
    const safeError = errorMessage ? `'${errorMessage.replace(/'/g, "''")}'` : 'NULL';
    const sql = `SELECT "Voice_Studio".rollback_transcription('${usageId}'::uuid, ${safeError});`;

    await fetch(queryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': secret,
      },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql },
      }),
    });
  } catch (err) {
    console.error('[UserLimitsService] rollbackTranscription exception:', err);
  }
}
