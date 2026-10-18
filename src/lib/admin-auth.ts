import { NextRequest } from 'next/server';
import crypto from 'crypto';
import * as jwt from 'jsonwebtoken';

function safeCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Checks if the request has administrative authorization.
 * Accepts:
 * 1. x-admin-secret or x-hasura-admin-secret header matching HASURA_ADMIN_SECRET / ADMIN_SECRET
 * 2. Authorization Bearer header matching HASURA_ADMIN_SECRET / ADMIN_SECRET
 * 3. Valid user JWT containing role 'admin' in Hasura claims
 */
export function checkIsAdmin(req: NextRequest | Request): boolean {
  const configuredAdminSecret = process.env.ADMIN_SECRET || process.env.HASURA_ADMIN_SECRET;

  // 1. Direct admin secret headers
  const headerSecret = req.headers.get('x-admin-secret') || req.headers.get('x-hasura-admin-secret');
  if (headerSecret && configuredAdminSecret && safeCompare(headerSecret, configuredAdminSecret)) {
    return true;
  }

  // 2. Bearer token check
  let token: string | undefined;
  if ('cookies' in req && typeof (req as NextRequest).cookies.get === 'function') {
    token = (req as NextRequest).cookies.get('token')?.value;
  }

  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearerVal = authHeader.substring(7).trim();
    if (configuredAdminSecret && safeCompare(bearerVal, configuredAdminSecret)) {
      return true;
    }
    if (!token) {
      token = bearerVal;
    }
  }

  // 3. JWT claims check
  if (token) {
    try {
      const jwtSecretStr = process.env.HASURA_GRAPHQL_JWT_SECRET;
      if (jwtSecretStr) {
        const jwtSecret = JSON.parse(jwtSecretStr);
        if (jwtSecret?.key) {
          const decoded = jwt.verify(token, jwtSecret.key) as any;
          const claims = decoded?.['https://hasura.io/jwt/claims'];
          const defaultRole = claims?.['x-hasura-default-role'];
          const allowedRoles: string[] = claims?.['x-hasura-allowed-roles'] || [];
          if (defaultRole === 'admin' || allowedRoles.includes('admin')) {
            return true;
          }
        }
      }
    } catch {
      // invalid or non-admin JWT
    }
  }

  return false;
}
