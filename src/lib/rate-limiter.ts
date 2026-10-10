// src/lib/rate-limiter.ts
interface RateLimitEntry {
  count: number;
  resetTime: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

export interface RateLimitOptions {
  windowMs: number; // Duration of window in ms
  max: number;      // Maximum allowed requests in window
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetTime: number;
}

/**
 * Lightweight in-memory sliding-window rate limiter for single-instance application defense-in-depth.
 * NOTE: For horizontally scaled multi-instance deployments, a shared Redis store is recommended.
 */
export function checkRateLimit(
  key: string,
  options: RateLimitOptions = { windowMs: 60 * 1000, max: 60 }
): RateLimitResult {
  const now = Date.now();
  const entry = rateLimitStore.get(key);

  // Clean expired or initialize
  if (!entry || now > entry.resetTime) {
    const newEntry: RateLimitEntry = {
      count: 1,
      resetTime: now + options.windowMs,
    };
    rateLimitStore.set(key, newEntry);
    return {
      success: true,
      limit: options.max,
      remaining: options.max - 1,
      resetTime: newEntry.resetTime,
    };
  }

  // Active window
  if (entry.count >= options.max) {
    return {
      success: false,
      limit: options.max,
      remaining: 0,
      resetTime: entry.resetTime,
    };
  }

  entry.count++;
  rateLimitStore.set(key, entry);

  return {
    success: true,
    limit: options.max,
    remaining: options.max - entry.count,
    resetTime: entry.resetTime,
  };
}
