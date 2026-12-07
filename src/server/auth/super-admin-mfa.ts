import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { hasuraPost } from '@/server/hasura-http';
import { transporter } from '@/lib/mailer';

export const SUPER_ADMIN_ID = '1631a3d7-019c-4fd0-9afa-d7c846156954';
export const SUPER_ADMIN_EMAIL = 'youssef@muejam.com';

export function isSuperAdminIdentity(user: {
  id?: string | null; email?: string | null; emailVerified?: boolean | null;
}): boolean {
  return user.id === SUPER_ADMIN_ID &&
    String(user.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL &&
    user.emailVerified === true;
}

function sqlText(value: string): string {
  return `convert_from(decode('${Buffer.from(value, 'utf8').toString('base64')}', 'base64'),'UTF8')`;
}

export async function superAdminSql(sql: string): Promise<(string | null)[][]> {
  const url = process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL;
  const secret = process.env.HASURA_ADMIN_SECRET;
  if (!url || !secret) throw new Error('Super Admin security storage is not configured.');
  const res = await hasuraPost(url.replace(/\/v1\/graphql\/?$/, '/v2/query'), {
    type: 'run_sql', args: { source: 'default', sql, read_only: false },
  }, { 'x-hasura-admin-secret': secret }, { requestTimeoutMs: 10000 });
  if (!res.ok) throw new Error(`Super Admin security storage failed (${res.status}).`);
  const body = JSON.parse(res.text);
  const result = body?.result;
  return Array.isArray(result) && result.length > 1 ? result.slice(1) as (string | null)[][] : [];
}

function encryptionKey(): Buffer {
  const raw = process.env.MFA_ENCRYPTION_KEY;
  if (!raw) throw new Error('MFA_ENCRYPTION_KEY is required.');
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error('MFA_ENCRYPTION_KEY must decode to 32 bytes.');
  return key;
}

export function encryptTotpSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
}

function decryptTotpSecret(value: string): string {
  const [version, iv, tag, data] = value.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Invalid encrypted TOTP secret.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

export function createTotpSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

export function createTotpUri(secret: string): string {
  return new OTPAuth.TOTP({ issuer: 'Muejam Studio', label: SUPER_ADMIN_EMAIL, algorithm: 'SHA1', digits: 6, period: 30, secret }).toString();
}

export function matchTotpStep(secret: string, token: string, timestamp = Date.now()): number | null {
  const totp = new OTPAuth.TOTP({ issuer: 'Muejam Studio', label: SUPER_ADMIN_EMAIL, algorithm: 'SHA1', digits: 6, period: 30, secret });
  const delta = totp.validate({ token: String(token || ''), timestamp, window: 1 });
  return delta === null ? null : Math.floor(timestamp / 30000) + delta;
}

function hashRecoveryCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

export function generateRecoveryCodes(): string[] {
  return Array.from({ length: 10 }, () => crypto.randomBytes(16).toString('hex').toUpperCase());
}

export async function startSuperAdminEnrollment(): Promise<{ uri: string }> {
  const entitlement = await superAdminSql(`SELECT auth.is_muejam_super_admin('${SUPER_ADMIN_ID}'::uuid)`);
  if (entitlement?.[0]?.[0] !== 't') throw new Error('Super Admin entitlement has not been bootstrapped.');
  const state = await superAdminSql(`SELECT enabled_at FROM auth.super_admin_mfa WHERE user_id='${SUPER_ADMIN_ID}'::uuid`);
  if (state[0]?.[0] && state[0][0] !== 'NULL') throw new Error('MFA is already enabled.');
  const secret = createTotpSecret();
  const encrypted = encryptTotpSecret(secret);
  await superAdminSql(`INSERT INTO auth.super_admin_mfa(user_id,encrypted_totp_secret,enabled_at,updated_at)
    VALUES ('${SUPER_ADMIN_ID}'::uuid,${sqlText(encrypted)},NULL,now())
    ON CONFLICT(user_id) DO UPDATE SET encrypted_totp_secret=EXCLUDED.encrypted_totp_secret,updated_at=now()
    WHERE auth.super_admin_mfa.enabled_at IS NULL`);
  return { uri: createTotpUri(secret) };
}

export type MfaVerification = { ok: true; recoveryCodes?: string[] } | { ok: false; reason: string };

export async function verifyAndConsumeSuperAdminMfa(code: string): Promise<MfaVerification> {
  const row = (await superAdminSql(`SELECT encrypted_totp_secret,last_accepted_step,enabled_at,locked_until,recovery_code_hashes
    FROM auth.super_admin_mfa WHERE user_id='${SUPER_ADMIN_ID}'::uuid`))[0];
  if (!row || !row[0]) return { ok: false, reason: 'MFA_SETUP_REQUIRED' };
  if (row[3] && row[3] !== 'NULL' && new Date(row[3]).getTime() > Date.now()) return { ok: false, reason: 'MFA_RATE_LIMITED' };

  const supplied = String(code || '').trim();
  const alreadyEnabled = Boolean(row[2] && row[2] !== 'NULL');
  let verifiedStep = -1;
  let recoveryHashes = String(row[4] || '{}').replace(/^\{|\}$/g, '').split(',').filter(Boolean);
  let usedRecoveryHash: string | null = null;

  try {
    const secret = decryptTotpSecret(row[0]);
    const matched = matchTotpStep(secret, supplied);
    if (matched !== null) verifiedStep = matched;
  } catch {
    // A missing/invalid encryption key must fail closed without exposing details.
  }

  if (verifiedStep < 0 && alreadyEnabled) {
    const candidate = hashRecoveryCode(supplied);
    if (recoveryHashes.includes(candidate)) usedRecoveryHash = candidate;
  }

  if (verifiedStep < 0 && !usedRecoveryHash) {
    await superAdminSql(`UPDATE auth.super_admin_mfa SET failed_attempts=failed_attempts+1,
      locked_until=CASE WHEN failed_attempts+1 >= 5 THEN now()+interval '15 minutes' ELSE locked_until END,
      updated_at=now() WHERE user_id='${SUPER_ADMIN_ID}'::uuid`);
    await auditSuperAdminEvent('mfa_verification','failure');
    return { ok: false, reason: 'INVALID_MFA_CODE' };
  }

  if (usedRecoveryHash) {
    const returned = await superAdminSql(`UPDATE auth.super_admin_mfa SET
      recovery_code_hashes=array_remove(recovery_code_hashes,${sqlText(usedRecoveryHash)}),
      failed_attempts=0,locked_until=NULL,updated_at=now()
      WHERE user_id='${SUPER_ADMIN_ID}'::uuid AND ${sqlText(usedRecoveryHash)}=ANY(recovery_code_hashes)
      RETURNING user_id`);
    if (!returned.length) return { ok: false, reason: 'INVALID_MFA_CODE' };
  } else {
    const codes = alreadyEnabled ? [] : generateRecoveryCodes();
    const hashes = codes.map(hashRecoveryCode);
    const array = hashes.length ? `ARRAY[${hashes.map(sqlText).join(',')}]::text[]` : 'recovery_code_hashes';
    const returned = await superAdminSql(`UPDATE auth.super_admin_mfa SET last_accepted_step=${verifiedStep},
      recovery_code_hashes=${array},enabled_at=COALESCE(enabled_at,now()),failed_attempts=0,locked_until=NULL,updated_at=now()
      WHERE user_id='${SUPER_ADMIN_ID}'::uuid AND last_accepted_step < ${verifiedStep}
        AND (locked_until IS NULL OR locked_until <= now()) RETURNING user_id`);
    if (!returned.length) {
      await auditSuperAdminEvent('mfa_verification','blocked');
      return { ok: false, reason: 'MFA_CODE_REPLAYED' };
    }
    if (codes.length) {
      await auditSuperAdminEvent('mfa_enrollment','success');
      return { ok: true, recoveryCodes: codes };
    }
  }
  await auditSuperAdminEvent(usedRecoveryHash ? 'mfa_recovery' : 'mfa_verification','success');
  return { ok: true };
}

export async function auditSuperAdminEvent(eventType: string, outcome: 'success'|'failure'|'blocked'): Promise<void> {
  await superAdminSql(`INSERT INTO auth.super_admin_audit_log(user_id,event_type,outcome)
    VALUES ('${SUPER_ADMIN_ID}'::uuid,${sqlText(eventType)},${sqlText(outcome)})`);
}

export async function notifySuperAdminLogin(): Promise<void> {
  const required = ['MAIL_HOST', 'MAIL_USER', 'MAIL_PASSWORD'];
  if (required.some((name) => !process.env[name])) throw new Error('Secure mail configuration is unavailable.');
  await transporter.sendMail({
    from: process.env.MAIL_FROM || process.env.MAIL_USER,
    to: SUPER_ADMIN_EMAIL,
    subject: 'Muejam Studio admin sign-in',
    text: `A Super Admin sign-in completed at ${new Date().toISOString()}. If this was not you, secure your account immediately.`,
  });
}
