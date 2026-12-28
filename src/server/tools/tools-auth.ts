import type { NextRequest } from 'next/server';
import { getUserId } from '@/lib/server-auth';

/**
 * Resolves the authenticated account userId (UUID) strictly from the session JWT.
 * Never fabricates a placeholder/non-UUID userId for credits or ledger operations.
 */
export function resolveToolsUserId(req: NextRequest): string | null {
  const uid = getUserId(req);
  return uid || null;
}
