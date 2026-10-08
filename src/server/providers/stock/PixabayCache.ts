import { RawStockItem } from './IStockMediaProvider';

interface CacheEntry {
  data: RawStockItem[];
  timestamp: number;
  ttlMs: number;
}

/**
 * Pixabay Server-Side Request Cache (Phase 2A)
 * 
 * Pixabay API Terms Requirement:
 * "Requests must be cached for at least 24 hours."
 * 
 * Default TTL: 24 Hours (86,400,000 ms).
 * Thread-safe in-memory cache with eviction and hit/miss telemetry.
 */
export class PixabayCache {
  private static instance: PixabayCache;
  private cache = new Map<string, CacheEntry>();
  private maxEntries = 1000;
  private defaultTtlMs = 24 * 60 * 60 * 1000; // 24 hours

  public stats = {
    hits: 0,
    misses: 0,
    sets: 0,
  };

  private constructor() {}

  public static getInstance(): PixabayCache {
    if (!PixabayCache.instance) {
      PixabayCache.instance = new PixabayCache();
    }
    return PixabayCache.instance;
  }

  public generateKey(prefix: string, params: Record<string, any>): string {
    const sorted = Object.keys(params)
      .sort()
      .map(k => `${k}:${String(params[k] ?? '').trim().toLowerCase()}`)
      .join('|');
    return `${prefix}:${sorted}`;
  }

  public get(key: string): RawStockItem[] | null {
    const entry = this.cache.get(key);
    if (!entry) {
      this.stats.misses++;
      return null;
    }

    const now = Date.now();
    if (now - entry.timestamp > entry.ttlMs) {
      // Entry expired
      this.cache.delete(key);
      this.stats.misses++;
      return null;
    }

    this.stats.hits++;
    // Return deep copy to prevent mutations
    return JSON.parse(JSON.stringify(entry.data));
  }

  public set(key: string, data: RawStockItem[], customTtlMs?: number): void {
    // Evict oldest entry if capacity reached
    if (this.cache.size >= this.maxEntries) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }

    this.cache.set(key, {
      data: JSON.parse(JSON.stringify(data)),
      timestamp: Date.now(),
      ttlMs: customTtlMs ?? this.defaultTtlMs,
    });
    this.stats.sets++;
  }

  public has(key: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) return false;
    if (Date.now() - entry.timestamp > entry.ttlMs) {
      this.cache.delete(key);
      return false;
    }
    return true;
  }

  public clear(): void {
    this.cache.clear();
    this.stats.hits = 0;
    this.stats.misses = 0;
    this.stats.sets = 0;
  }

  public size(): number {
    return this.cache.size;
  }
}
