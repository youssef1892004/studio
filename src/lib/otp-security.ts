import crypto from 'crypto';

interface RateLimitRecord {
  count: number;
  lastTime: number;
}

const sendOtpRateLimit = new Map<string, RateLimitRecord>();
const verifyFailedAttempts = new Map<string, { count: number; lockedUntil: number }>();

// Clean up maps periodically to prevent unbounded memory growth
if (typeof setInterval !== 'undefined') {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, record] of sendOtpRateLimit.entries()) {
      if (now - record.lastTime > 15 * 60 * 1000) {
        sendOtpRateLimit.delete(key);
      }
    }
    for (const [key, record] of verifyFailedAttempts.entries()) {
      if (now > record.lockedUntil && record.count >= 5) {
        verifyFailedAttempts.delete(key);
      }
    }
  }, 5 * 60 * 1000);
  if (timer && typeof timer.unref === 'function') {
    timer.unref();
  }
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

export function checkSendRateLimit(key: string, maxRequests = 3, windowMs = 5 * 60 * 1000): { allowed: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const record = sendOtpRateLimit.get(key);
  if (!record || now - record.lastTime > windowMs) {
    sendOtpRateLimit.set(key, { count: 1, lastTime: now });
    return { allowed: true };
  }

  if (record.count >= maxRequests) {
    const retryAfter = Math.ceil((windowMs - (now - record.lastTime)) / 1000);
    return { allowed: false, retryAfterSeconds: retryAfter };
  }

  record.count += 1;
  record.lastTime = now;
  return { allowed: true };
}

export function checkVerifyAttempts(key: string): { allowed: boolean; remainingAttempts: number } {
  const now = Date.now();
  const record = verifyFailedAttempts.get(key);
  if (!record) {
    return { allowed: true, remainingAttempts: 5 };
  }

  if (record.lockedUntil > now) {
    return { allowed: false, remainingAttempts: 0 };
  }

  if (record.lockedUntil <= now && record.count >= 5) {
    verifyFailedAttempts.delete(key);
    return { allowed: true, remainingAttempts: 5 };
  }

  return { allowed: true, remainingAttempts: Math.max(0, 5 - record.count) };
}

export function recordFailedAttempt(key: string, maxAttempts = 5, lockDurationMs = 15 * 60 * 1000) {
  const now = Date.now();
  const record = verifyFailedAttempts.get(key) || { count: 0, lockedUntil: 0 };
  record.count += 1;
  if (record.count >= maxAttempts) {
    record.lockedUntil = now + lockDurationMs;
  }
  verifyFailedAttempts.set(key, record);
}

export function clearFailedAttempts(key: string) {
  verifyFailedAttempts.delete(key);
}

export function generateSecureOtp(): string {
  // Cryptographically secure 6-digit number [100000, 999999]
  return crypto.randomInt(100000, 1000000).toString();
}

export function timingSafeCompare(a: string | null | undefined, b: string | null | undefined): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    // Constant-time dummy comparison to prevent length timing leaks
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
