import { NextRequest } from 'next/server';
import { getUserId } from '@/lib/server-auth';
import { hasuraPost } from '@/server/hasura-http';
export { getUserId };

const HASURA_GRAPHQL_URL = process.env.HASURA_GRAPHQL_URL;
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET;

export interface OwnershipResult {
  authorized: boolean;
  userId: string | null;
  status: number;
  error?: string;
}

// Share verified cache & in-flight ownership lookups across Next.js route bundles and HMR reloads
// so parallel studio API mounts coalesce into a single Hasura query instead of bursting sockets.
const globalOwnershipState = globalThis as unknown as {
  __muejamVerifiedOwnershipCache?: Map<string, number>;
  __muejamInFlightOwnershipChecks?: Map<string, Promise<OwnershipResult>>;
};

const verifiedOwnershipCache: Map<string, number> =
  globalOwnershipState.__muejamVerifiedOwnershipCache ||
  (globalOwnershipState.__muejamVerifiedOwnershipCache = new Map<string, number>());

const inFlightOwnershipChecks: Map<string, Promise<OwnershipResult>> =
  globalOwnershipState.__muejamInFlightOwnershipChecks ||
  (globalOwnershipState.__muejamInFlightOwnershipChecks = new Map<string, Promise<OwnershipResult>>());

const OWNERSHIP_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Authenticates the user and verifies that the given projectId belongs to them.
 */
export async function verifyProjectOwnership(
  req: NextRequest | Request,
  projectId: string
): Promise<OwnershipResult> {
  const userId = getUserId(req);
  if (!userId) {
    return {
      authorized: false,
      userId: null,
      status: 401,
      error: 'Authentication required. Missing or invalid session token.',
    };
  }

  if (!projectId) {
    return {
      authorized: false,
      userId,
      status: 400,
      error: 'Missing projectId parameter.',
    };
  }

  const cacheKey = `${userId}:${projectId}`;
  const cachedAt = verifiedOwnershipCache.get(cacheKey);
  if (cachedAt && Date.now() - cachedAt < OWNERSHIP_CACHE_TTL_MS) {
    return {
      authorized: true,
      userId,
      status: 200,
    };
  }

  if (!HASURA_GRAPHQL_URL || !HASURA_ADMIN_SECRET) {
    console.warn('[project-auth] Missing Hasura server configuration.');
    return {
      authorized: false,
      userId,
      status: 500,
      error: 'Server configuration error.',
    };
  }

  const existingInFlight = inFlightOwnershipChecks.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const query = `
    query VerifyProjectOwner($id: uuid!) {
      Voice_Studio_projects_by_pk(id: $id) {
        id
        user_id
      }
    }
  `;

  const checkPromise: Promise<OwnershipResult> = (async () => {
    try {
      const res = await hasuraPost(
        HASURA_GRAPHQL_URL,
        { query, variables: { id: projectId } },
        { 'x-hasura-admin-secret': HASURA_ADMIN_SECRET },
        { connectTimeoutsMs: [2500, 4500], requestTimeoutMs: 10_000 }
      );

      if (!res.ok) {
        console.warn(`[project-auth] Hasura HTTP ${res.status} checking ownership`);
        return {
          authorized: false,
          userId,
          status: 500,
          error: 'Failed to verify project permissions.',
        };
      }

      const data = JSON.parse(res.text);
      if (data.errors) {
        console.warn('[project-auth] Hasura error checking ownership:', data.errors);
        return {
          authorized: false,
          userId,
          status: 500,
          error: 'Failed to verify project permissions.',
        };
      }

      const project = data.data?.Voice_Studio_projects_by_pk;
      if (!project) {
        return {
          authorized: false,
          userId,
          status: 404,
          error: 'Project not found.',
        };
      }

      if (project.user_id !== userId) {
        return {
          authorized: false,
          userId,
          status: 403,
          error: 'Access denied: You do not have permission to modify this project.',
        };
      }

      verifiedOwnershipCache.set(cacheKey, Date.now());
      return {
        authorized: true,
        userId,
        status: 200,
      };
    } catch (err: any) {
      console.warn('[project-auth] Ownership check exception after retries:', err?.message || err);
      return {
        authorized: false,
        userId,
        status: 503,
        error: 'Temporary connection timeout while verifying project ownership.',
      };
    } finally {
      inFlightOwnershipChecks.delete(cacheKey);
    }
  })();

  inFlightOwnershipChecks.set(cacheKey, checkPromise);
  return checkPromise;
}
