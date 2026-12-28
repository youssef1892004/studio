import { AudioFormat, ISfxProvider, SfxCandidate, SfxSearchQuery } from './ISfxProvider';

export interface SfxSearchWithMetaResult {
  readonly candidates: SfxCandidate[];
  readonly rateLimited: boolean;
  readonly retryAfterMs: number;
  readonly errorMessage?: string;
}

interface SfxMintGlobalRuntimeState {
  rateLimitedUntil: number;
  lastRateLimitMessage: string | null;
  inFlight: Map<string, Promise<SfxSearchWithMetaResult>>;
  queryCache: Map<string, { ts: number; result: SfxSearchWithMetaResult }>;
}

const GLOBAL_SFXMINT_STATE_KEY = '__muejamSfxMintRuntimeState_v1';
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 10 * 60 * 1000;
const MIN_RATE_LIMIT_COOLDOWN_MS = 30 * 1000;
const MAX_RATE_LIMIT_COOLDOWN_MS = 30 * 60 * 1000;
const QUERY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function getSfxMintGlobalState(): SfxMintGlobalRuntimeState {
  const g = globalThis as unknown as Record<string, SfxMintGlobalRuntimeState | undefined>;
  if (!g[GLOBAL_SFXMINT_STATE_KEY]) {
    g[GLOBAL_SFXMINT_STATE_KEY] = {
      rateLimitedUntil: 0,
      lastRateLimitMessage: null,
      inFlight: new Map(),
      queryCache: new Map(),
    };
  }
  return g[GLOBAL_SFXMINT_STATE_KEY]!;
}

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  const trimmed = headerVal.trim();
  const numericSec = Number(trimmed);
  if (Number.isFinite(numericSec) && numericSec > 0) {
    return Math.max(
      MIN_RATE_LIMIT_COOLDOWN_MS,
      Math.min(MAX_RATE_LIMIT_COOLDOWN_MS, Math.round(numericSec * 1000))
    );
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    const delta = parsedDateMs - Date.now();
    if (delta > 0) {
      return Math.max(MIN_RATE_LIMIT_COOLDOWN_MS, Math.min(MAX_RATE_LIMIT_COOLDOWN_MS, delta));
    }
  }
  return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
}

/**
 * SFXMint Audio Provider Client
 *
 * Official library search API:
 * GET https://sfxmint.com/api/v1/search
 *
 * Concurrency & Rate-Limit Safety:
 * - Returns immutable `{ candidates, rateLimited, retryAfterMs }` from `searchWithMeta()`
 *   with zero shared mutable per-request state races.
 * - Persists HTTP 429 cooldown across Next.js HMR/route reloads on `globalThis`.
 * - Coalesces identical concurrent in-flight SFX queries.
 * - All sound assets are licensed CC0 1.0 Universal.
 */
export class SFXMintProvider implements ISfxProvider {
  public readonly name = 'sfxmint' as const;
  private baseUrl: string;
  private defaultTimeoutMs: number;
  private apiKey: string;

  constructor(options?: { baseUrl?: string; timeoutMs?: number; apiKey?: string }) {
    this.baseUrl = options?.baseUrl || 'https://sfxmint.com/api/v1/search';
    this.defaultTimeoutMs = options?.timeoutMs || 10_000;
    this.apiKey = options?.apiKey || process.env.SFXMINT_API_KEY || '';
  }

  /** Backward-compatible read-only view of active global 429 cooldown */
  public get lastRateLimitError(): string | null {
    const state = getSfxMintGlobalState();
    return Date.now() < state.rateLimitedUntil ? state.lastRateLimitMessage : null;
  }

  public static getCooldownRemainingMs(): number {
    const state = getSfxMintGlobalState();
    return Math.max(0, state.rateLimitedUntil - Date.now());
  }

  public static resetGlobalStateForTests(): void {
    const state = getSfxMintGlobalState();
    state.rateLimitedUntil = 0;
    state.lastRateLimitMessage = null;
    state.inFlight.clear();
    state.queryCache.clear();
  }

  /**
   * Backward-compatible ISfxProvider method returning candidate array.
   */
  public async search(query: SfxSearchQuery): Promise<SfxCandidate[]> {
    const result = await this.searchWithMeta(query);
    return result.candidates;
  }

  /**
   * Concurrency-safe search returning immutable candidates + rate-limit metadata.
   */
  public async searchWithMeta(query: SfxSearchQuery): Promise<SfxSearchWithMetaResult> {
    if (query.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const queries = (query.queries || [])
      .filter((q) => typeof q === 'string' && q.trim().length > 0)
      .map((q) => q.trim());
    if (queries.length === 0) {
      return { candidates: [], rateLimited: false, retryAfterMs: 0 };
    }

    const state = getSfxMintGlobalState();
    const limit = Math.min(Math.max(query.limit || 10, 1), 30);
    const format: AudioFormat = query.format || 'mp3';
    const maxDurationMs =
      query.maxDurationMs ||
      (query.targetDuration ? Math.round(query.targetDuration * 1000 * 1.5) : undefined);

    const cacheKey = [
      this.baseUrl,
      queries.map((q) => q.toLowerCase()).join('|'),
      format,
      query.category || '',
      String(limit),
      String(maxDurationMs || 0),
    ].join('::');

    // 1. Check cached successful result first (serves even during 429 cooldown)
    const cached = state.queryCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < QUERY_CACHE_TTL_MS && cached.result.candidates.length > 0) {
      return {
        ...cached.result,
        candidates: [...cached.result.candidates],
      };
    }

    // 2. Respect active global HTTP 429 cooldown without firing network requests
    const cooldownRemainingMs = state.rateLimitedUntil - Date.now();
    if (cooldownRemainingMs > 0) {
      return {
        candidates: [],
        rateLimited: true,
        retryAfterMs: cooldownRemainingMs,
        errorMessage: state.lastRateLimitMessage || 'SFXMint rate-limit cooldown active (HTTP 429)',
      };
    }

    // 3. Coalesce identical concurrent in-flight SFX queries across parallel scenes
    const existingInFlight = state.inFlight.get(cacheKey);
    if (existingInFlight) {
      return existingInFlight;
    }

    const runPromise = (async (): Promise<SfxSearchWithMetaResult> => {
      const candidatesBySlug = new Map<string, SfxCandidate>();
      let rateLimited = false;
      let retryAfterMs = 0;
      let errorMessage: string | undefined;

      for (const q of queries) {
        if (query.signal?.aborted) {
          const abortErr = new Error('JOB_CANCELLED');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (candidatesBySlug.size >= Math.min(limit, 3)) break;

        // Re-check global cooldown between loop steps in case a concurrent query just tripped 429
        const activeCooldown = state.rateLimitedUntil - Date.now();
        if (activeCooldown > 0) {
          rateLimited = true;
          retryAfterMs = activeCooldown;
          errorMessage = state.lastRateLimitMessage || 'SFXMint rate-limit cooldown active (HTTP 429)';
          break;
        }

        try {
          const res = await this.executeSearchRequest({
            q,
            limit,
            format,
            category: query.category,
            maxDurationMs,
            signal: query.signal,
          });

          if (res.rateLimited) {
            rateLimited = true;
            retryAfterMs = res.retryAfterMs;
            errorMessage = res.errorMessage;
            state.rateLimitedUntil = Date.now() + res.retryAfterMs;
            state.lastRateLimitMessage =
              res.errorMessage || 'SFXMint API returned HTTP 429: Too Many Requests';
            console.warn(
              `[SFXMintProvider] HTTP 429 on "${q}" — pausing live SFXMint calls for ${Math.round(res.retryAfterMs / 1000)}s.`
            );
            break;
          }

          for (const candidate of res.candidates) {
            if (!candidatesBySlug.has(candidate.providerAssetId)) {
              candidatesBySlug.set(candidate.providerAssetId, candidate);
            }
          }
        } catch (err: any) {
          if (query.signal?.aborted || err?.message === 'JOB_CANCELLED') {
            const abortErr = new Error('JOB_CANCELLED');
            abortErr.name = 'AbortError';
            throw abortErr;
          }
          const msg = String(err?.message || err);
          errorMessage = msg;
          console.warn(`[SFXMintProvider] Search error for query "${q}":`, msg);
          if (msg.includes('429')) {
            rateLimited = true;
            retryAfterMs = DEFAULT_RATE_LIMIT_COOLDOWN_MS;
            state.rateLimitedUntil = Date.now() + retryAfterMs;
            state.lastRateLimitMessage = msg;
            break;
          }
        }
      }

      const finalResult: SfxSearchWithMetaResult = {
        candidates: Array.from(candidatesBySlug.values()).slice(0, limit),
        rateLimited,
        retryAfterMs,
        ...(errorMessage ? { errorMessage } : {}),
      };

      if (finalResult.candidates.length > 0 && !rateLimited) {
        state.queryCache.set(cacheKey, { ts: Date.now(), result: finalResult });
      }
      return finalResult;
    })();

    state.inFlight.set(cacheKey, runPromise);
    try {
      return await runPromise;
    } finally {
      state.inFlight.delete(cacheKey);
    }
  }

  /**
   * Executes a single HTTP GET search against the official endpoint
   */
  private async executeSearchRequest(params: {
    q: string;
    limit: number;
    format: AudioFormat;
    category?: string;
    maxDurationMs?: number;
    signal?: AbortSignal;
  }): Promise<SfxSearchWithMetaResult> {
    if (params.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const url = new URL(this.baseUrl);
    url.searchParams.set('q', params.q);
    url.searchParams.set('limit', String(params.limit));
    if (params.category) {
      url.searchParams.set('category', params.category);
    }
    if (params.maxDurationMs && params.maxDurationMs > 0) {
      url.searchParams.set('max_duration_ms', String(params.maxDurationMs));
    }
    if (params.format) {
      url.searchParams.set('format', params.format);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.defaultTimeoutMs);
    const onExternalAbort = () => controller.abort();
    if (params.signal) {
      params.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    let response: Response;
    try {
      response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'Muejam-Studio-SFX-Client/1.0',
          ...(this.apiKey ? { 'Authorization': `Bearer ${this.apiKey}`, 'x-api-key': this.apiKey } : {}),
        },
        signal: controller.signal,
      });
    } catch (err: any) {
      if (params.signal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (err.name === 'AbortError') {
        throw new Error(`SFXMint search timed out after ${this.defaultTimeoutMs}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timeout);
      if (params.signal) {
        params.signal.removeEventListener('abort', onExternalAbort);
      }
    }

    if (response.status === 429) {
      const retryAfterMs = parseRetryAfterMs(response.headers?.get?.('retry-after') ?? null);
      return {
        candidates: [],
        rateLimited: true,
        retryAfterMs,
        errorMessage: `SFXMint API returned HTTP 429: ${response.statusText || 'Too Many Requests'}`,
      };
    }

    if (!response.ok) {
      throw new Error(`SFXMint API returned HTTP ${response.status}: ${response.statusText}`);
    }

    let payload: any;
    try {
      payload = await response.json();
    } catch {
      throw new Error('SFXMint API returned malformed JSON');
    }

    return {
      candidates: this.normalizeApiResponse(payload, params.format),
      rateLimited: false,
      retryAfterMs: 0,
    };
  }

  /**
   * Normalizes raw API response into standardized SfxCandidate array
   * Handles both flat array response and structured response objects
   */
  public normalizeApiResponse(payload: any, requestedFormat: AudioFormat = 'mp3'): SfxCandidate[] {
    if (!payload) return [];

    let rawItems: any[] = [];
    if (Array.isArray(payload)) {
      rawItems = payload;
    } else if (typeof payload === 'object') {
      if (Array.isArray(payload.recommended) && payload.recommended.length > 0) {
        rawItems = payload.recommended;
      } else if (Array.isArray(payload.results)) {
        rawItems = payload.results;
      } else if (Array.isArray(payload.sounds)) {
        rawItems = payload.sounds;
      } else if (Array.isArray(payload.non_recommended)) {
        rawItems = payload.non_recommended;
      }
    }

    const candidates: SfxCandidate[] = [];

    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;

      const slug = String(item.slug || '').trim();
      if (!slug) continue;

      const title = String(item.title || slug.replace(/[-_]/g, ' ')).trim();
      const durationMs = typeof item.duration_ms === 'number' && item.duration_ms > 0
        ? item.duration_ms
        : (typeof item.duration === 'number' ? Math.round(item.duration * 1000) : 3000);
      const durationSec = Number((durationMs / 1000).toFixed(2));

      // Resolve format-specific download and preview URLs
      const mp3Url = item.mp3_url || `https://sfxmint.com/dl/${slug}.mp3`;
      const wavUrl = item.wav_url || `https://sfxmint.com/dl/${slug}.wav`;
      const oggUrl = item.ogg_url || `https://sfxmint.com/dl/${slug}.ogg`;

      let selectedDownloadUrl = mp3Url;
      if (requestedFormat === 'wav' && wavUrl) {
        selectedDownloadUrl = wavUrl;
      } else if (requestedFormat === 'ogg' && oggUrl) {
        selectedDownloadUrl = oggUrl;
      }

      // Preview URL defaults to mp3 for lightweight streaming in browsers
      const previewUrl = mp3Url || oggUrl || wavUrl;
      const sourcePageUrl = item.page_url || `https://sfxmint.com/sounds/${slug}`;

      const tags = Array.isArray(item.tags)
        ? item.tags.map((t: any) => String(t).trim().toLowerCase()).filter(Boolean)
        : [];

      const candidate: SfxCandidate = {
        id: `sfx_${slug}`,
        provider: 'sfxmint',
        providerAssetId: slug,
        title,
        description: item.description ? String(item.description).trim() : undefined,
        tags,
        duration: durationSec,
        format: requestedFormat,
        previewUrl,
        downloadUrl: selectedDownloadUrl,
        sourcePageUrl,
        license: 'CC0-1.0',
        category: item.category ? String(item.category).trim().toLowerCase() : undefined,
        acoustics: item.acoustics && typeof item.acoustics === 'object' ? item.acoustics : null,
        formatMetadata: item.format_metadata && typeof item.format_metadata === 'object' ? item.format_metadata : undefined,
        matchReasons: [],
      };

      candidates.push(candidate);
    }

    return candidates;
  }
}
