// src/lib/rate-limiter.ts

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

const MAX_STORE_SIZE = 10000;
const rateLimitStore = new Map<string, RateLimitEntry>();

/**
 * Periodically purge expired rate limit entries to prevent unbounded memory growth.
 * Uses unref() so the timer does not hold the Node.js event loop open during shutdown/tests.
 */
if (typeof setInterval !== 'undefined') {
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateLimitStore.entries()) {
      if (now > entry.resetTime) {
        rateLimitStore.delete(key);
      }
    }
  }, 5 * 60 * 1000);

  if (cleanupTimer && typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }
}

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
 * Lightweight, memory-safe in-memory sliding-window rate limiter for single-instance application defense-in-depth.
 * Includes automatic periodic TTL eviction and capacity-bounded LRU fallback.
 */
export function checkRateLimit(
  key: string,
  options: RateLimitOptions = { windowMs: 60 * 1000, max: 60 }
): RateLimitResult {
  const now = Date.now();

  // Capacity protection: if map grows beyond threshold, purge expired entries immediately
  if (rateLimitStore.size >= MAX_STORE_SIZE) {
    for (const [k, e] of rateLimitStore.entries()) {
      if (now > e.resetTime) {
        rateLimitStore.delete(k);
      }
    }
    // If still full, evict oldest 10% entries to prevent Out-Of-Memory
    if (rateLimitStore.size >= MAX_STORE_SIZE) {
      let count = 0;
      for (const k of rateLimitStore.keys()) {
        rateLimitStore.delete(k);
        count++;
        if (count >= 1000) break;
      }
    }
  }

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

  // Active window exceeded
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
