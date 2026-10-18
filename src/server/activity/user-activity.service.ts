import { getEnv } from '@/lib/env';

export type ProductType = 'studio' | 'library';
export type AccountStatus = 'active' | 'inactive' | 'suspended';

export interface UserActivityRecord {
  user_id: string;
  last_login_at: string | null;
  last_login_product: ProductType | null;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface AdminReportUserItem {
  user_id: string;
  email: string;
  display_name: string | null;
  user_created_at: string;
  account_status: AccountStatus;
  last_login_at: string | null;
  last_login_product: ProductType | null;
  is_studio_online: boolean;
  is_library_online: boolean;
  is_any_online: boolean;
  studio_active_sessions_count: number;
  library_active_sessions_count: number;
  studio_last_seen: string | null;
  library_last_seen: string | null;
  studio_last_session_started_at: string | null;
  library_last_session_started_at: string | null;
  last_explicit_logout_at: string | null;
}

export interface AdminReportFilters {
  limit?: number;
  offset?: number;
  search?: string;
  status?: AccountStatus;
  product?: ProductType;
  onlineOnly?: boolean;
}

function getHasuraConfig() {
  const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL || 'https://graphql.muejam.com/v1/graphql';
  const secret = process.env.HASURA_ADMIN_SECRET || process.env.NEXT_PUBLIC_HASURA_ADMIN_SECRET || '';
  const queryUrl = url.replace('/v1/graphql', '/v2/query');
  return { queryUrl, secret };
}

async function executeSql(sql: string): Promise<any> {
  const { queryUrl, secret } = getHasuraConfig();
  const response = await fetch(queryUrl, {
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

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`[UserActivityService] HTTP ${response.status}: ${text}`);
  }

  const data = await response.json();
  if (data.error) {
    throw new Error(`[UserActivityService SQL Error]: ${data.error}`);
  }

  return data;
}

function getSchemaForProduct(product: ProductType): string {
  return product === 'studio' ? '"Voice_Studio"' : 'libaray';
}

function sanitizeUuid(uuid: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid)) {
    throw new Error(`Invalid UUID format: ${uuid}`);
  }
  return uuid;
}

/**
 * Checks if a user's account is suspended.
 */
export async function checkUserSuspension(userId: string): Promise<{ isSuspended: boolean; status: AccountStatus }> {
  try {
    const safeUserId = sanitizeUuid(userId);
    const sql = `
      SELECT account_status 
      FROM auth.user_activity 
      WHERE user_id = '${safeUserId}'::uuid;
    `;
    const data = await executeSql(sql);
    const rows = data.result;
    if (rows && rows.length > 1) {
      const status = rows[1][0] as AccountStatus;
      return { isSuspended: status === 'suspended', status };
    }
    return { isSuspended: false, status: 'active' };
  } catch (err) {
    console.error('[UserActivityService] checkUserSuspension error:', err);
    return { isSuspended: false, status: 'active' };
  }
}

/**
 * Records a successful authentication event.
 * Never called for failed logins.
 */
export async function recordSuccessfulLogin(
  userId: string,
  product: ProductType = 'studio'
): Promise<void> {
  const safeUserId = sanitizeUuid(userId);
  const safeProduct = product === 'library' ? 'library' : 'studio';

  const sql = `
    INSERT INTO auth.user_activity (user_id, last_login_at, last_login_product, account_status, updated_at)
    VALUES ('${safeUserId}'::uuid, NOW(), '${safeProduct}', 'active', NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      last_login_at = EXCLUDED.last_login_at,
      last_login_product = EXCLUDED.last_login_product,
      updated_at = NOW();
  `;

  await executeSql(sql);
}

/**
 * Starts a new application session for Library or Studio.
 */
export async function startUserSession(
  userId: string,
  product: ProductType = 'studio'
): Promise<{ sessionId: string; startedAt: string }> {
  const safeUserId = sanitizeUuid(userId);
  const schema = getSchemaForProduct(product);

  // Guard against suspended users
  const { isSuspended } = await checkUserSuspension(safeUserId);
  if (isSuspended) {
    throw new Error('ACCOUNT_SUSPENDED');
  }

  const sql = `
    INSERT INTO ${schema}.user_sessions (user_id, started_at, last_seen)
    VALUES ('${safeUserId}'::uuid, NOW(), NOW())
    RETURNING session_id, started_at;
  `;

  const data = await executeSql(sql);
  const row = data.result?.[1];
  if (!row) {
    throw new Error('Failed to create user session record');
  }

  return {
    sessionId: row[0],
    startedAt: row[1],
  };
}

/**
 * Updates session last_seen timestamp on heartbeat.
 */
export async function updateSessionHeartbeat(
  userId: string,
  sessionId: string,
  product: ProductType = 'studio'
): Promise<boolean> {
  const safeUserId = sanitizeUuid(userId);
  const safeSessionId = sanitizeUuid(sessionId);
  const schema = getSchemaForProduct(product);

  // Guard against suspended users
  const { isSuspended } = await checkUserSuspension(safeUserId);
  if (isSuspended) {
    throw new Error('ACCOUNT_SUSPENDED');
  }

  const sql = `
    UPDATE ${schema}.user_sessions
    SET last_seen = NOW()
    WHERE session_id = '${safeSessionId}'::uuid
      AND user_id = '${safeUserId}'::uuid
      AND ended_at IS NULL
    RETURNING session_id;
  `;

  const data = await executeSql(sql);
  return (data.result && data.result.length > 1);
}

/**
 * Ends a session explicitly (e.g. on logout or tab close).
 */
export async function endUserSession(
  userId: string,
  sessionId: string,
  product: ProductType = 'studio'
): Promise<boolean> {
  const safeUserId = sanitizeUuid(userId);
  const safeSessionId = sanitizeUuid(sessionId);
  const schema = getSchemaForProduct(product);

  const sql = `
    UPDATE ${schema}.user_sessions
    SET ended_at = NOW(), last_seen = NOW()
    WHERE session_id = '${safeSessionId}'::uuid
      AND user_id = '${safeUserId}'::uuid
      AND ended_at IS NULL
    RETURNING session_id;
  `;

  const data = await executeSql(sql);
  return (data.result && data.result.length > 1);
}

/**
 * Retrieves unified admin activity report across all products.
 */
export async function getUserActivityReport(
  filters: AdminReportFilters = {}
): Promise<{ users: AdminReportUserItem[]; total: number }> {
  const limit = Math.max(1, Math.min(100, filters.limit || 50));
  const offset = Math.max(0, filters.offset || 0);

  const whereClauses: string[] = ['1=1'];

  if (filters.search) {
    const safeSearch = filters.search.replace(/'/g, "''");
    whereClauses.push(`(u.email ILIKE '%${safeSearch}%' OR u.display_name ILIKE '%${safeSearch}%')`);
  }

  if (filters.status) {
    const safeStatus = filters.status.replace(/'/g, "''");
    whereClauses.push(`COALESCE(ua.account_status, 'active') = '${safeStatus}'`);
  }

  if (filters.product) {
    const safeProd = filters.product.replace(/'/g, "''");
    whereClauses.push(`ua.last_login_product = '${safeProd}'`);
  }

  if (filters.onlineOnly) {
    whereClauses.push(`(
      EXISTS (SELECT 1 FROM "Voice_Studio".user_session_presence sp WHERE sp.user_id = u.id AND sp.is_online = true)
      OR
      EXISTS (SELECT 1 FROM libaray.user_session_presence lp WHERE lp.user_id = u.id AND lp.is_online = true)
    )`);
  }

  const whereSql = whereClauses.join(' AND ');

  const countSql = `
    SELECT count(*) 
    FROM auth.users u
    LEFT JOIN auth.user_activity ua ON ua.user_id = u.id
    WHERE ${whereSql};
  `;

  const querySql = `
    SELECT 
      u.id AS user_id,
      u.email,
      u.display_name,
      u.created_at AS user_created_at,
      COALESCE(ua.account_status, 'active') AS account_status,
      ua.last_login_at,
      ua.last_login_product,
      -- Studio
      EXISTS (
        SELECT 1 FROM "Voice_Studio".user_session_presence sp 
        WHERE sp.user_id = u.id AND sp.is_online = true
      ) AS is_studio_online,
      COALESCE((
        SELECT count(*)::int FROM "Voice_Studio".user_session_presence sp 
        WHERE sp.user_id = u.id AND sp.is_online = true
      ), 0) AS studio_active_sessions_count,
      (
        SELECT MAX(sp.last_seen) FROM "Voice_Studio".user_sessions sp 
        WHERE sp.user_id = u.id
      ) AS studio_last_seen,
      (
        SELECT MAX(sp.started_at) FROM "Voice_Studio".user_sessions sp 
        WHERE sp.user_id = u.id
      ) AS studio_last_session_started_at,
      (
        SELECT MAX(sp.ended_at) FROM "Voice_Studio".user_sessions sp 
        WHERE sp.user_id = u.id
      ) AS studio_last_logout,
      -- Library
      EXISTS (
        SELECT 1 FROM libaray.user_session_presence lp 
        WHERE lp.user_id = u.id AND lp.is_online = true
      ) AS is_library_online,
      COALESCE((
        SELECT count(*)::int FROM libaray.user_session_presence lp 
        WHERE lp.user_id = u.id AND lp.is_online = true
      ), 0) AS library_active_sessions_count,
      (
        SELECT MAX(lp.last_seen) FROM libaray.user_sessions lp 
        WHERE lp.user_id = u.id
      ) AS library_last_seen,
      (
        SELECT MAX(lp.started_at) FROM libaray.user_sessions lp 
        WHERE lp.user_id = u.id
      ) AS library_last_session_started_at,
      (
        SELECT MAX(lp.ended_at) FROM libaray.user_sessions lp 
        WHERE lp.user_id = u.id
      ) AS library_last_logout
    FROM auth.users u
    LEFT JOIN auth.user_activity ua ON ua.user_id = u.id
    WHERE ${whereSql}
    ORDER BY 
      (EXISTS (
        SELECT 1 FROM "Voice_Studio".user_session_presence sp WHERE sp.user_id = u.id AND sp.is_online = true
      ) OR EXISTS (
        SELECT 1 FROM libaray.user_session_presence lp WHERE lp.user_id = u.id AND lp.is_online = true
      )) DESC,
      ua.last_login_at DESC NULLS LAST,
      u.created_at DESC
    LIMIT ${limit} OFFSET ${offset};
  `;

  const [countRes, queryRes] = await Promise.all([
    executeSql(countSql),
    executeSql(querySql),
  ]);

  const total = parseInt(countRes.result?.[1]?.[0] || '0', 10);
  const rows = (queryRes.result || []).slice(1);

  const users: AdminReportUserItem[] = rows.map((r: any[]) => {
    const isStudioOnline = r[7] === 't' || r[7] === true;
    const isLibOnline = r[12] === 't' || r[12] === true;
    const studioLogout = r[11];
    const libLogout = r[16];

    let lastExplicitLogoutAt: string | null = null;
    if (studioLogout && libLogout) {
      lastExplicitLogoutAt = new Date(studioLogout) > new Date(libLogout) ? studioLogout : libLogout;
    } else {
      lastExplicitLogoutAt = studioLogout || libLogout || null;
    }

    return {
      user_id: r[0],
      email: r[1],
      display_name: r[2],
      user_created_at: r[3],
      account_status: r[4] as AccountStatus,
      last_login_at: r[5],
      last_login_product: r[6] as ProductType | null,
      is_studio_online: isStudioOnline,
      studio_active_sessions_count: parseInt(r[8] || '0', 10),
      studio_last_seen: r[9],
      studio_last_session_started_at: r[10],
      is_library_online: isLibOnline,
      library_active_sessions_count: parseInt(r[13] || '0', 10),
      library_last_seen: r[14],
      library_last_session_started_at: r[15],
      is_any_online: isStudioOnline || isLibOnline,
      last_explicit_logout_at: lastExplicitLogoutAt,
    };
  });

  return { users, total };
}

/**
 * Updates a user's administrative account status (active, inactive, suspended).
 * If status is 'suspended', all open sessions across both products are immediately terminated.
 */
export async function updateUserAccountStatus(
  targetUserId: string,
  status: AccountStatus
): Promise<boolean> {
  const safeTargetId = sanitizeUuid(targetUserId);
  const safeStatus = status === 'suspended' ? 'suspended' : status === 'inactive' ? 'inactive' : 'active';

  const sql = `
    INSERT INTO auth.user_activity (user_id, account_status, updated_at)
    VALUES ('${safeTargetId}'::uuid, '${safeStatus}', NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      account_status = EXCLUDED.account_status,
      updated_at = NOW();
  `;

  await executeSql(sql);

  if (safeStatus === 'suspended') {
    // Terminate all active sessions immediately
    const terminateSql = `
      UPDATE "Voice_Studio".user_sessions SET ended_at = NOW() WHERE user_id = '${safeTargetId}'::uuid AND ended_at IS NULL;
      UPDATE libaray.user_sessions SET ended_at = NOW() WHERE user_id = '${safeTargetId}'::uuid AND ended_at IS NULL;
    `;
    await executeSql(terminateSql);
  }

  return true;
}
