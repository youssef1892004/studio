// File path: src/app/api/auth/token/route.ts
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { NextRequest, NextResponse } from 'next/server';
import { HasuraUser } from '@/lib/types';
import { getEnv } from '@/lib/env';
import { hasuraPost } from '@/server/hasura-http';
import dns from 'node:dns';
import { auditSuperAdminEvent, isSuperAdminIdentity, superAdminSql, SUPER_ADMIN_ID } from '@/server/auth/super-admin-mfa';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore in environments where not supported
}

function jsonResponse(data: any, status: number) {
  return new NextResponse(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function getUserByEmail(email: string): Promise<HasuraUser | undefined> {
  const GET_USER_QUERY = `
    query GetUser($email: citext!) {
      auth_users(where: {email: {_eq: $email}}) {
        id
        display_name
        email
        avatar_url
        email_verified
        disabled
        password_hash
        default_role
        metadata
        user_roles { role }
      }
    }
  `;

  const url = getEnv('HASURA_GRAPHQL_URL') || getEnv('NEXT_PUBLIC_HASURA_GRAPHQL_URL');
  const secret = getEnv('HASURA_ADMIN_SECRET');

  if (!url) throw new Error("Hasura URL not found");

  console.log(`[Auth] Fetching user from: ${url}`);

  const res = await hasuraPost(
    url,
    { query: GET_USER_QUERY, variables: { email } },
    { 'x-hasura-admin-secret': secret! },
    { connectTimeoutsMs: [1800, 3000, 5000], requestTimeoutMs: 10_000 }
  );

  if (!res.ok) {
    throw new Error(`Hasura returned HTTP status ${res.status}: ${res.text.slice(0, 100)}`);
  }

  const data = JSON.parse(res.text);
  if (data.errors) {
    throw new Error(data.errors[0].message);
  }

  const rawUser = data.data?.auth_users?.[0];
  if (!rawUser) return undefined;

  const roles = (rawUser.user_roles && rawUser.user_roles.length > 0)
    ? rawUser.user_roles
    : (rawUser.default_role ? [{ role: rawUser.default_role }] : [{ role: 'user' }]);

  return {
    id: rawUser.id,
    displayName: rawUser.display_name || '',
    email: rawUser.email,
    avatarUrl: rawUser.avatar_url || '',
    emailVerified: rawUser.email_verified,
    disabled: rawUser.disabled,
    defaultRole: rawUser.default_role,
    passwordHash: rawUser.password_hash,
    roles,
    onboarding_completed: rawUser.metadata?.onboarding_completed,
    profession: rawUser.metadata?.profession,
  };
}

export async function POST(request: NextRequest) {
  try {
    // 1. التحقق من وجود متغيرات البيئة الأساسية
    const jwtSecret = getEnv('HASURA_GRAPHQL_JWT_SECRET');
    if (!getEnv('HASURA_GRAPHQL_URL') && !getEnv('NEXT_PUBLIC_HASURA_GRAPHQL_URL')) {
      console.error("FATAL: Missing Hasura URL");
      return jsonResponse({ message: 'خطأ في إعدادات الخادم.' }, 500);
    }
    if (!jwtSecret) {
      console.error("FATAL: Missing JWT Secret");
      return jsonResponse({ message: 'خطأ في إعدادات الخادم (JWT).' }, 500);
    }

    const { email, password, rememberMe } = await request.json();
    if (!email || !password) {
      return jsonResponse({ message: 'البريد الإلكتروني وكلمة المرور مطلوبان.' }, 400);
    }

    const user = await getUserByEmail(String(email).trim().toLowerCase());
    if (!user) {
      return jsonResponse({ message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' }, 401);
    }
    if (user.disabled) return jsonResponse({ message: 'هذا الحساب غير نشط.' }, 403);

    // 2. التحقق المفصل من بيانات المستخدم القادمة من قاعدة البيانات
    if (!user.id) {
      console.error("DATABASE ERROR: User found but is missing an ID.", user);
      return jsonResponse({ message: 'بيانات المستخدم غير مكتملة (ID مفقود).' }, 500);
    }
    if (!user.passwordHash) {
      console.error("DATABASE ERROR: User found but is missing a password hash.", user);
      return jsonResponse({ message: 'بيانات المستخدم غير مكتملة (كلمة المرور مفقودة).' }, 500);
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      if (user.id === SUPER_ADMIN_ID) await auditSuperAdminEvent('password_login', 'failure').catch(() => undefined);
      return jsonResponse({ message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' }, 401);
    }

    const isSuperAdmin = isSuperAdminIdentity(user);
    if (user.id === SUPER_ADMIN_ID && !isSuperAdmin) {
      await auditSuperAdminEvent('password_login', 'blocked').catch(() => undefined);
      return jsonResponse({ message: 'تعذر التحقق من هوية حساب المشرف.' }, 403);
    }

    let jwtSecretObject;
    try {
      jwtSecretObject = JSON.parse(jwtSecret!);
    } catch (e) {
      console.error("Error parsing HASURA_GRAPHQL_JWT_SECRET:", e);
      return jsonResponse({ message: 'خطأ في إعدادات JWT Secret بالخادم.' }, 500);
    }

    if (!jwtSecretObject || !jwtSecretObject.key) {
      console.error("HASURA_GRAPHQL_JWT_SECRET is missing the 'key' property.");
      return jsonResponse({ message: "إعدادات JWT Secret بالخادم غير مكتملة." }, 500);
    }

    const userRoles = Array.isArray(user.roles)
      ? user.roles.map(r => r.role).filter(role => role !== 'super_admin')
      : [];
    const allowedRoles = ['user', ...userRoles];
    const defaultRole = isSuperAdmin
      ? (user.defaultRole || 'admin')
      : (userRoles.length > 0 ? userRoles[0] : 'user');

    if (isSuperAdmin) {
      const entitled = await superAdminSql(`SELECT auth.is_muejam_super_admin('${user.id}'::uuid)`);
      if (entitled?.[0]?.[0] !== 't') {
        return jsonResponse({ message: 'إعدادات أمان المشرف غير مفعلة بعد.' }, 503);
      }
      const mfaState = await superAdminSql(`SELECT enabled_at FROM auth.super_admin_mfa WHERE user_id='${user.id}'::uuid`);
      const mfaSetupRequired = !mfaState[0]?.[0] || mfaState[0][0] === 'NULL';
      const preAuthToken = jwt.sign({
        purpose: 'super-admin-preauth',
        adminId: user.id,
        roles: allowedRoles,
        defaultRole,
        displayName: user.displayName,
        email: user.email,
        avatarUrl: user.avatarUrl,
        emailVerified: user.emailVerified,
        onboarding_completed: user.onboarding_completed,
        profession: user.profession,
      }, jwtSecretObject.key, { algorithm: 'HS256', expiresIn: '5m' });
      const response = NextResponse.json({ mfaRequired: true, mfaSetupRequired });
      response.cookies.set('super_admin_preauth', preAuthToken, {
        httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/auth/mfa', maxAge: 300,
      });
      await auditSuperAdminEvent('password_login', 'success').catch(() => undefined);
      return response;
    }

    const claims = {
      "https://hasura.io/jwt/claims": {
        "x-hasura-allowed-roles": allowedRoles,
        "x-hasura-default-role": defaultRole,
        "x-hasura-user-id": user.id, // استخدام user.id مباشرة
      },
      iat: Math.floor(Date.now() / 1000) - 30,
    };

    const token = jwt.sign(claims, jwtSecretObject.key, {
      algorithm: 'HS256',
      expiresIn: '7d',
    });

    const response = NextResponse.json({
      accessToken: token,
      user: {
        id: user.id,
        displayName: user.displayName,
        email: user.email,
        emailVerified: user.emailVerified,
        roles: allowedRoles,
        avatarUrl: user.avatarUrl,
        onboarding_completed: user.onboarding_completed,
        profession: user.profession
      },
    }, { status: 200 });

    // Determine secure status robustly
    const forwardedProto = request.headers.get('x-forwarded-proto');
    // Use secure cookies if the request was made via HTTPS (either directly or via proxy)
    // Default to false for development unless explicit
    const isConnectionSecure = forwardedProto === 'https' || request.url.startsWith('https://');
    const isSecure = process.env.NODE_ENV === 'production' ? isConnectionSecure : false;

    console.log(`[Auth] Setting cookie. Secure: ${isSecure}, ForwardedProto: ${forwardedProto}`);

    response.cookies.set({
      name: 'token',
      value: token,
      httpOnly: true, // Secure httpOnly flag to prevent XSS credential theft
      secure: isSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: rememberMe ? 60 * 60 * 24 * 7 : 60 * 60 * 24, // 7 days with rememberMe, 24 hours otherwise
    });

    return response;

  } catch (error: any) {
    console.error("CRITICAL ERROR in token generation route:", error);
    return jsonResponse({ message: error.message || 'An unexpected error occurred' }, 500);
  }
}
