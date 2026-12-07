import jwt from 'jsonwebtoken';
import { NextRequest, NextResponse } from 'next/server';
import { getEnv } from '@/lib/env';
import { SUPER_ADMIN_ID, SUPER_ADMIN_EMAIL } from './super-admin-mfa';

export interface SuperAdminPreAuth {
  purpose: 'super-admin-preauth';
  adminId: string;
  roles: string[];
  defaultRole: string;
  displayName: string;
  email: string;
  avatarUrl: string;
  emailVerified: boolean;
  onboarding_completed?: boolean;
  profession?: string;
}

function jwtKey(): string {
  const raw = getEnv('HASURA_GRAPHQL_JWT_SECRET');
  if (!raw) throw new Error('JWT configuration is unavailable.');
  const parsed = JSON.parse(raw);
  if (typeof parsed?.key !== 'string' || !parsed.key) throw new Error('JWT configuration is unavailable.');
  return parsed.key;
}

export function readSuperAdminPreAuth(req: NextRequest): SuperAdminPreAuth | null {
  const token = req.cookies.get('super_admin_preauth')?.value;
  if (!token) return null;
  try {
    const claims = jwt.verify(token, jwtKey(), { algorithms: ['HS256'] }) as SuperAdminPreAuth;
    if (claims.purpose !== 'super-admin-preauth' || claims.adminId !== SUPER_ADMIN_ID ||
      String(claims.email).toLowerCase() !== SUPER_ADMIN_EMAIL || claims.emailVerified !== true) return null;
    return claims;
  } catch {
    return null;
  }
}

export function completeSuperAdminSession(preAuth: SuperAdminPreAuth, recoveryCodes?: string[]): NextResponse {
  const key = jwtKey();
  const issuedAt = Math.floor(Date.now() / 1000);
  const sessionRoles = Array.from(new Set([...preAuth.roles.filter((role) => role !== 'super_admin'), 'super_admin']));
  const token = jwt.sign({
    'https://hasura.io/jwt/claims': {
      'x-hasura-allowed-roles': sessionRoles,
      'x-hasura-default-role': 'super_admin',
      'x-hasura-user-id': SUPER_ADMIN_ID,
      'x-hasura-mfa': 'true',
    },
    'https://muejam.com/jwt/claims': { mfa: true, mfa_method: 'totp', mfa_at: issuedAt },
    iat: issuedAt,
  }, key, { algorithm: 'HS256', expiresIn: '12h' });
  const response = NextResponse.json({
    accessToken: token,
    user: {
      id: SUPER_ADMIN_ID, displayName: preAuth.displayName, email: SUPER_ADMIN_EMAIL,
      emailVerified: true, roles: sessionRoles, avatarUrl: preAuth.avatarUrl,
      onboarding_completed: preAuth.onboarding_completed, profession: preAuth.profession,
    },
    ...(recoveryCodes ? { recoveryCodes } : {}),
  });
  response.cookies.set('token', token, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 12 * 60 * 60,
  });
  response.cookies.set('super_admin_preauth', '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/auth/mfa', maxAge: 0 });
  return response;
}

