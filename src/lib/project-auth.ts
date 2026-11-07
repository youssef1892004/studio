import { NextRequest } from 'next/server';
import { getUserId } from '@/lib/server-auth';
export { getUserId };

const HASURA_GRAPHQL_URL = process.env.HASURA_GRAPHQL_URL;
const HASURA_ADMIN_SECRET = process.env.HASURA_ADMIN_SECRET;

export interface OwnershipResult {
  authorized: boolean;
  userId: string | null;
  status: number;
  error?: string;
}

// Short-lived cache of verified (userId:projectId) pairs so rapid debounced autosaves
// do not repeatedly block on extra Hasura round-trips or fail on transient connect timeouts.
const verifiedOwnershipCache = new Map<string, number>();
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

  const query = `
    query VerifyProjectOwner($id: uuid!) {
      Voice_Studio_projects_by_pk(id: $id) {
        id
        user_id
      }
    }
  `;

  const maxAttempts = 3;
  let lastError: any = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(HASURA_GRAPHQL_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-admin-secret': HASURA_ADMIN_SECRET,
        },
        body: JSON.stringify({
          query,
          variables: { id: projectId },
        }),
      });

      const data = await res.json();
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
      lastError = err;
      if (attempt < maxAttempts) {
        console.warn(
          `[project-auth] Ownership check attempt ${attempt}/${maxAttempts} failed (${err?.message || err}), retrying...`
        );
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      }
    }
  }

  console.warn('[project-auth] Ownership check exception after retries:', lastError?.message || lastError);
  return {
    authorized: false,
    userId,
    status: 503,
    error: 'Temporary connection timeout while verifying project ownership.',
  };
}
