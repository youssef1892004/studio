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

  if (!HASURA_GRAPHQL_URL || !HASURA_ADMIN_SECRET) {
    console.error('[project-auth] Missing Hasura server configuration.');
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
      console.error('[project-auth] Hasura error checking ownership:', data.errors);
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

    return {
      authorized: true,
      userId,
      status: 200,
    };
  } catch (err: any) {
    console.error('[project-auth] Ownership check exception:', err?.message || err);
    return {
      authorized: false,
      userId,
      status: 500,
      error: 'Internal authorization error.',
    };
  }
}
