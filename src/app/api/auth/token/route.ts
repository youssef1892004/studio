// File path: src/app/api/auth/token/route.ts
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { NextRequest, NextResponse } from 'next/server';
import { HasuraUser } from '@/lib/types';
import { getEnv } from '@/lib/env';
import dns from 'node:dns';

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

  let response: Response | undefined;
  let attempts = 0;
  const maxAttempts = 3;
  let lastError: any = null;

  while (attempts < maxAttempts) {
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-admin-secret': secret!,
        },
        body: JSON.stringify({ query: GET_USER_QUERY, variables: { email } }),
      });
      break;
    } catch (err: any) {
      attempts++;
      lastError = err;
      console.warn(`[Auth] Hasura connection attempt ${attempts} failed (${err?.message || err})...`);
      if (attempts >= maxAttempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }

  if (!response || !response.ok) {
    const text = response ? await response.text() : String(lastError);
    throw new Error(`Hasura returned HTTP status ${response?.status || 500}: ${text.slice(0, 100)}`);
  }

  const data = await response.json();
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

    const user = await getUserByEmail(email);
    if (!user) {
      return jsonResponse({ message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' }, 401);
    }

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
      return jsonResponse({ message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' }, 401);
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

    const userRoles = Array.isArray(user.roles) ? user.roles.map(r => r.role) : [];
    const allowedRoles = ['user', ...userRoles];
    const defaultRole = userRoles.length > 0 ? userRoles[0] : "user";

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
      expiresIn: rememberMe ? '7d' : '7d',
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
      debug: {
        serverTime: new Date().toISOString(),
        iat: claims.iat,
        exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24), // 1 day approx
        env: process.env.NODE_ENV,
        forwardedProto: request.headers.get('x-forwarded-proto'),
      }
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
      secure: process.env.NODE_ENV === 'production' || isSecure,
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
