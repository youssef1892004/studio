import assert from 'node:assert/strict';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import * as OTPAuth from 'otpauth';
import { createTotpSecret, encryptTotpSecret, generateRecoveryCodes, isSuperAdminIdentity, matchTotpStep, SUPER_ADMIN_EMAIL, SUPER_ADMIN_ID } from '@/server/auth/super-admin-mfa';
import { getUserId } from '@/lib/server-auth';
import { POST as postGraphqlProxy } from '@/app/api/graphql/route';
import { POST as postPasswordLogin } from '@/app/api/auth/token/route';
import { POST as postMfaVerify } from '@/app/api/auth/mfa/verify/route';
import { getPlanCreditsConfig } from '@/server/credits/credits.config';
import { reserveCredits, setCreditsServiceOverridesForTests } from '@/server/credits/credits.service';
import { completeSuperAdminSession, readSuperAdminPreAuth } from '@/server/auth/super-admin-session';

const secret = 'local-security-test-signing-key-only';
process.env.HASURA_GRAPHQL_JWT_SECRET = JSON.stringify({ type: 'HS256', key: secret });

test('Super Admin binding requires immutable id, normalized email, and verified status', () => {
  assert.equal(isSuperAdminIdentity({ id: SUPER_ADMIN_ID, email: ' YOUSSEF@MUEJAM.COM ', emailVerified: true }), true);
  assert.equal(isSuperAdminIdentity({ id: '2631a3d7-019c-4fd0-9afa-d7c846156954', email: SUPER_ADMIN_EMAIL, emailVerified: true }), false);
  assert.equal(isSuperAdminIdentity({ id: SUPER_ADMIN_ID, email: 'another@muejam.com', emailVerified: true }), false);
  assert.equal(isSuperAdminIdentity({ id: SUPER_ADMIN_ID, email: SUPER_ADMIN_EMAIL, emailVerified: false }), false);
});

function requestFor(token: string): Request {
  return new Request('http://localhost/api/private', { headers: { authorization: `Bearer ${token}` } });
}

function tokenFor(userId: string, options: { expiresIn?: number; mfa?: boolean } = {}) {
  const payload: Record<string, any> = {
    'https://hasura.io/jwt/claims': { 'x-hasura-user-id': userId },
  };
  if (options.mfa) payload['https://muejam.com/jwt/claims'] = { mfa: true, mfa_method: 'totp', mfa_at: Math.floor(Date.now() / 1000) };
  return jwt.sign(payload, secret, { algorithm: 'HS256', expiresIn: options.expiresIn || 300 });
}

test('expired JWTs are rejected for every identity', () => {
  const expired = tokenFor('2631a3d7-019c-4fd0-9afa-d7c846156954', { expiresIn: -1 });
  assert.equal(getUserId(requestFor(expired)), null);
});

test('Super Admin sessions without signed TOTP assurance are rejected', () => {
  assert.equal(getUserId(requestFor(tokenFor(SUPER_ADMIN_ID))), null);
  assert.equal(getUserId(requestFor(tokenFor(SUPER_ADMIN_ID, { mfa: true }))), SUPER_ADMIN_ID);
});

test('completed Super Admin session carries signed MFA assurance and Hasura MFA claim', async () => {
  const response = completeSuperAdminSession({
    purpose: 'super-admin-preauth', adminId: SUPER_ADMIN_ID, roles: ['user','admin'], defaultRole: 'admin',
    displayName: 'Admin', email: SUPER_ADMIN_EMAIL, avatarUrl: '', emailVerified: true,
  });
  const body = await response.json();
  const decoded = jwt.verify(body.accessToken, secret, { algorithms: ['HS256'] }) as any;
  assert.equal(decoded['https://muejam.com/jwt/claims'].mfa, true);
  assert.equal(decoded['https://hasura.io/jwt/claims']['x-hasura-mfa'], 'true');
  assert.equal(decoded['https://hasura.io/jwt/claims']['x-hasura-default-role'], 'super_admin');
  assert.deepEqual(decoded['https://hasura.io/jwt/claims']['x-hasura-allowed-roles'], ['user','admin','super_admin']);
});

test('pre-authentication cookie accepts only a signed, unexpired challenge for the fixed identity', () => {
  const challenge = jwt.sign({ purpose: 'super-admin-preauth', adminId: SUPER_ADMIN_ID, email: SUPER_ADMIN_EMAIL, emailVerified: true }, secret, { expiresIn: 300 });
  const req = new NextRequest('http://localhost/api/auth/mfa/verify', { headers: { cookie: `super_admin_preauth=${challenge}` } });
  assert.equal(readSuperAdminPreAuth(req)?.adminId, SUPER_ADMIN_ID);
});

test('password-only login for the fixed Super Admin returns a pre-auth challenge and no full JWT', async () => {
  const previousUrl = process.env.HASURA_GRAPHQL_URL;
  const previousJwtSecret = process.env.HASURA_GRAPHQL_JWT_SECRET;
  const previousAdminSecret = process.env.HASURA_ADMIN_SECRET;
  const passwordHash = await bcrypt.hash('Local-test-password-Only-42', 4);
  process.env.HASURA_GRAPHQL_URL = 'https://hasura.test/v1/graphql';
  process.env.HASURA_ADMIN_SECRET = 'local-test-admin-secret';
  process.env.HASURA_GRAPHQL_JWT_SECRET = JSON.stringify({ type: 'HS256', key: secret });
  (globalThis as any).__SUPER_ADMIN_HASURA_MOCK__ = async (_url: string, body: any) => {
    if (body.query) {
      return { ok: true, status: 200, text: JSON.stringify({ data: { auth_users: [{
        id: SUPER_ADMIN_ID, display_name: 'Admin', email: SUPER_ADMIN_EMAIL, email_verified: true, disabled: false,
        password_hash: passwordHash, default_role: 'admin', metadata: {}, user_roles: [{ role: 'user' }, { role: 'admin' }],
      }] } }) };
    }
    if (body.args.sql.includes('is_muejam_super_admin')) {
      return { ok: true, status: 200, text: JSON.stringify({ result: [['is_muejam_super_admin'], ['t']] }) };
    }
    return { ok: true, status: 200, text: JSON.stringify({ result: [['enabled_at'], ['NULL']] }) };
  };
  const response = await postPasswordLogin(new NextRequest('http://localhost/api/auth/token', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: SUPER_ADMIN_EMAIL, password: 'Local-test-password-Only-42' }),
  }));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.mfaRequired, true);
  assert.equal(result.mfaSetupRequired, true);
  assert.equal(result.accessToken, undefined);
  assert.match(response.headers.get('set-cookie') || '', /super_admin_preauth/);
  delete (globalThis as any).__SUPER_ADMIN_HASURA_MOCK__;
  if (previousUrl === undefined) delete process.env.HASURA_GRAPHQL_URL;
  else process.env.HASURA_GRAPHQL_URL = previousUrl;
  if (previousJwtSecret === undefined) delete process.env.HASURA_GRAPHQL_JWT_SECRET;
  else process.env.HASURA_GRAPHQL_JWT_SECRET = previousJwtSecret;
  if (previousAdminSecret === undefined) delete process.env.HASURA_ADMIN_SECRET;
  else process.env.HASURA_ADMIN_SECRET = previousAdminSecret;
});

test('the same TOTP code cannot be replayed for a second Super Admin session', async () => {
  const previousUrl = process.env.HASURA_GRAPHQL_URL;
  const previousJwtSecret = process.env.HASURA_GRAPHQL_JWT_SECRET;
  const previousAdminSecret = process.env.HASURA_ADMIN_SECRET;
  const previousMfaKey = process.env.MFA_ENCRYPTION_KEY;
  process.env.HASURA_GRAPHQL_URL = 'https://hasura.test/v1/graphql';
  process.env.HASURA_ADMIN_SECRET = 'local-test-admin-secret';
  process.env.HASURA_GRAPHQL_JWT_SECRET = JSON.stringify({ type: 'HS256', key: secret });
  process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  const totpSecret = createTotpSecret();
  const encryptedSecret = encryptTotpSecret(totpSecret);
  let lastStep = -1;
  (globalThis as any).__SUPER_ADMIN_HASURA_MOCK__ = async (_url: string, body: any) => {
    const sql = body.args?.sql || '';
    if (sql.includes('SELECT encrypted_totp_secret')) {
      return { ok: true, status: 200, text: JSON.stringify({ result: [
        ['encrypted_totp_secret','last_accepted_step','enabled_at','locked_until','recovery_code_hashes'],
        [encryptedSecret,String(lastStep),'2026-01-01 00:00:00+00','NULL','{}'],
      ] }) };
    }
    if (sql.includes('SET last_accepted_step=')) {
      const step = Number(sql.match(/SET last_accepted_step=(\d+)/)?.[1]);
      if (step > lastStep) { lastStep = step; return { ok: true, status: 200, text: JSON.stringify({ result: [['user_id'],[SUPER_ADMIN_ID]] }) }; }
      return { ok: true, status: 200, text: JSON.stringify({ result: [['user_id']] }) };
    }
    return { ok: true, status: 200, text: JSON.stringify({ result: [['ok']] }) };
  };
  try {
    const challenge = jwt.sign({ purpose:'super-admin-preauth',adminId:SUPER_ADMIN_ID,email:SUPER_ADMIN_EMAIL,emailVerified:true,
      roles:['user','admin'],defaultRole:'admin',displayName:'Admin',avatarUrl:'' }, secret, { expiresIn:300 });
    const code = new OTPAuth.TOTP({ issuer:'Muejam Studio',label:SUPER_ADMIN_EMAIL,algorithm:'SHA1',digits:6,period:30,secret:totpSecret }).generate();
    const request = () => new NextRequest('http://localhost/api/auth/mfa/verify', {
      method:'POST',headers:{cookie:`super_admin_preauth=${challenge}`,'content-type':'application/json'},body:JSON.stringify({code}),
    });
    const first = await postMfaVerify(request());
    assert.equal(first.status, 200);
    const second = await postMfaVerify(request());
    assert.equal(second.status, 401);
    assert.equal((await second.json()).message, 'MFA_CODE_REPLAYED');
  } finally {
    delete (globalThis as any).__SUPER_ADMIN_HASURA_MOCK__;
    if (previousUrl === undefined) delete process.env.HASURA_GRAPHQL_URL; else process.env.HASURA_GRAPHQL_URL=previousUrl;
    if (previousJwtSecret === undefined) delete process.env.HASURA_GRAPHQL_JWT_SECRET; else process.env.HASURA_GRAPHQL_JWT_SECRET=previousJwtSecret;
    if (previousAdminSecret === undefined) delete process.env.HASURA_ADMIN_SECRET; else process.env.HASURA_ADMIN_SECRET=previousAdminSecret;
    if (previousMfaKey === undefined) delete process.env.MFA_ENCRYPTION_KEY; else process.env.MFA_ENCRYPTION_KEY=previousMfaKey;
  }
});

test('strict expiry does not break ordinary valid user sessions', () => {
  const userId = '2631a3d7-019c-4fd0-9afa-d7c846156954';
  assert.equal(getUserId(requestFor(tokenFor(userId))), userId);
});

test('TOTP accepts a valid current code and rejects a wrong code', () => {
  const secret = createTotpSecret();
  const timestamp = 1_800_000_000_000;
  const totp = new OTPAuth.TOTP({ issuer: 'Muejam Studio', label: SUPER_ADMIN_EMAIL, algorithm: 'SHA1', digits: 6, period: 30, secret });
  const code = totp.generate({ timestamp });
  assert.equal(matchTotpStep(secret, code, timestamp), Math.floor(timestamp / 30000));
  assert.equal(matchTotpStep(secret, '000000', timestamp), null);
});

test('recovery codes have 128 bits of random material and are returned as ten one-time codes', () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.ok(codes.every((code) => /^[A-F0-9]{32}$/.test(code)));
});

test('forward migration binds one verified identity and uses entitlement reservations without fake balances', () => {
  const sql = fs.readFileSync(path.resolve(process.cwd(), 'migrations/008_single_super_admin_security_and_credits.sql'), 'utf8');
  assert.match(sql, /UNIQUE INDEX IF NOT EXISTS super_admin_entitlements_singleton_idx/);
  assert.match(sql, /lower\(u\.email::text\) = 'youssef@muejam\.com'/);
  assert.match(sql, /v_email_matches <> 1/);
  assert.match(sql, /credit_reservations_user_id_auth_users_fkey/);
  assert.match(sql, /u\.email_verified IS TRUE/);
  assert.match(sql, /billing_mode[\s\S]*entitlement/);
  assert.doesNotMatch(sql, /1000000|999999/);
  assert.doesNotMatch(sql, /UPDATE\s+auth\.users|UPDATE\s+"Voice_Studio"\.subscriptions/i);
});

test('credit service reports the exact entitlement without inventing a wallet balance', async () => {
  let executedSql = '';
  setCreditsServiceOverridesForTests({
    getPlanConfig: async () => getPlanCreditsConfig('free'),
    sqlRunner: async (sql) => {
      executedSql = sql;
      return { columns: ['result'], rows: [[JSON.stringify({ allowed:true,reason:'ALLOWED',reservation_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        monthly_credits:0,used_credits:0,reserved_credits:0,remaining_credits:0,warning:false,entitlement:true })]] };
    },
  });
  try {
    const result = await reserveCredits(SUPER_ADMIN_ID, 'test_operation', 20);
    assert.equal(result.allowed, true);
    assert.equal(result.entitlement, true);
    assert.equal(result.status.unlimited, true);
    assert.equal(result.status.wallet.monthlyCredits, 0);
    assert.match(executedSql, /reserve_credits/);
    assert.ok(executedSql.includes(SUPER_ADMIN_ID));
  } finally {
    setCreditsServiceOverridesForTests(null);
  }
});

test('GraphQL proxy never substitutes the Hasura admin secret for an anonymous request', async () => {
  let forwardedHeaders: Record<string, string> | undefined;
  const oldFetch = globalThis.fetch;
  const oldAdminSecret = process.env.HASURA_ADMIN_SECRET;
  process.env.HASURA_ADMIN_SECRET = 'never-forward-this-test-value';
  globalThis.fetch = (async (_url: any, init: any) => {
    forwardedHeaders = init.headers;
    return { ok: true, status: 200, json: async () => ({ data: { ok: true } }) } as Response;
  }) as typeof fetch;
  try {
    const response = await postGraphqlProxy(new NextRequest('http://localhost/api/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '{ __typename }' }),
    }));
    assert.equal(response.status, 200);
    assert.equal(forwardedHeaders?.['x-hasura-admin-secret'], undefined);
    assert.equal(forwardedHeaders?.Authorization, undefined);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldAdminSecret === undefined) delete process.env.HASURA_ADMIN_SECRET;
    else process.env.HASURA_ADMIN_SECRET = oldAdminSecret;
  }
});
