import { AudioFormat, ISfxProvider, SfxCandidate, SfxSearchQuery } from './ISfxProvider';

/**
 * SFXMint Audio Provider Client
 * 
 * Official library search API:
 * GET https://sfxmint.com/api/v1/search
 * 
 * Search and download do not require an API key.
 * All sound assets are licensed CC0 1.0 Universal.
 */
export class SFXMintProvider implements ISfxProvider {
  public readonly name = 'sfxmint' as const;
  private baseUrl: string;
  private defaultTimeoutMs: number;
  private apiKey: string;
  public lastRateLimitError: string | null = null;

  constructor(options?: { baseUrl?: string; timeoutMs?: number; apiKey?: string }) {
    this.baseUrl = options?.baseUrl || 'https://sfxmint.com/api/v1/search';
    this.defaultTimeoutMs = options?.timeoutMs || 10_000;
    this.apiKey = options?.apiKey || process.env.SFXMINT_API_KEY || '';
  }

  /**
   * Searches the SFXMint library using SfxSearchQuery
   */
  public async search(query: SfxSearchQuery): Promise<SfxCandidate[]> {
    if (query.signal?.aborted) {
      const abortErr = new Error('JOB_CANCELLED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    this.lastRateLimitError = null;
    const queries = (query.queries || []).filter((q) => typeof q === 'string' && q.trim().length > 0);
    if (queries.length === 0) {
      return [];
    }

    const limit = Math.min(Math.max(query.limit || 10, 1), 30);
    const format: AudioFormat = query.format || 'mp3';
    const maxDurationMs = query.maxDurationMs || (query.targetDuration ? Math.round(query.targetDuration * 1000 * 1.5) : undefined);

    const candidatesBySlug = new Map<string, SfxCandidate>();

    // Query primary first and short-circuit immediately once candidates exist (conserves lookup quota)
    for (const q of queries) {
      if (query.signal?.aborted) {
        const abortErr = new Error('JOB_CANCELLED');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (candidatesBySlug.size >= Math.min(limit, 3)) break;

      try {
        const results = await this.executeSearchRequest({
          q: q.trim(),
          limit,
          format,
          category: query.category,
          maxDurationMs,
          signal: query.signal,
        });

        for (const candidate of results) {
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
        console.warn(`[SFXMintProvider] Search error for query "${q}":`, msg);
        if (msg.includes('429')) {
          this.lastRateLimitError = msg;
          break;
        }
      }
    }

    return Array.from(candidatesBySlug.values()).slice(0, limit);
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
  }): Promise<SfxCandidate[]> {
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

    if (!response.ok) {
      throw new Error(`SFXMint API returned HTTP ${response.status}: ${response.statusText}`);
    }

    let payload: any;
    try {
      payload = await response.json();
    } catch {
      throw new Error('SFXMint API returned malformed JSON');
    }

    return this.normalizeApiResponse(payload, params.format);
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
