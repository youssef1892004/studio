import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

export interface HasuraPostOptions {
  connectTimeoutsMs?: number[];
  requestTimeoutMs?: number;
  signal?: AbortSignal;
  /**
   * Controls whether transient HTTP 502/503/504 responses and post-connect transport resets
   * may be retried with bounded exponential backoff:
   * - `true`: Caller attests the operation is idempotent or CAS/idempotency-protected.
   * - `false`: Non-idempotent write; never retry after bytes may have been sent.
   * - `undefined`: Auto-enabled ONLY for pure read-only queries (`run_sql` with `read_only: true`
   *   or GraphQL `query` operations); disabled for mutations / writes without explicit opt-in.
   */
  retryTransient5xx?: boolean;
  maxTransientRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
}

export interface HasuraPostResponse {
  status: number;
  ok: boolean;
  text: string;
  contentType: string;
}

const globalState = globalThis as unknown as {
  __muejamHasuraSharedHttpsAgent?: https.Agent;
  __muejamHasuraSharedHttpAgent?: http.Agent;
  __muejamHasuraFetchInstalled?: boolean;
  __muejamHasuraExtraHosts?: Set<string>;
};

function getKeepAliveAgent(isHttps: boolean): https.Agent | http.Agent {
  if (isHttps) {
    if (!globalState.__muejamHasuraSharedHttpsAgent) {
      globalState.__muejamHasuraSharedHttpsAgent = new https.Agent({
        keepAlive: true,
        keepAliveMsecs: 15_000,
        maxSockets: 6,
        maxFreeSockets: 4,
        timeout: 60_000,
      });
    }
    return globalState.__muejamHasuraSharedHttpsAgent;
  }

  if (!globalState.__muejamHasuraSharedHttpAgent) {
    globalState.__muejamHasuraSharedHttpAgent = new http.Agent({
      keepAlive: true,
      keepAliveMsecs: 15_000,
      maxSockets: 6,
      maxFreeSockets: 4,
      timeout: 60_000,
    });
  }
  return globalState.__muejamHasuraSharedHttpAgent;
}

function sendSinglePost(
  targetUrl: string,
  payloadStr: string,
  headers: Record<string, string>,
  connectTimeoutMs: number,
  requestTimeoutMs: number,
  signal?: AbortSignal
): Promise<HasuraPostResponse> {
  if (signal?.aborted) {
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    return Promise.reject(abortErr);
  }

  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const isHttps = parsed.protocol === 'https:';
    const transport = isHttps ? https : http;
    const agent = getKeepAliveAgent(isHttps);

    let settled = false;
    let connectTimer: ReturnType<typeof setTimeout> | undefined;
    let requestTimer: ReturnType<typeof setTimeout> | undefined;

    const cleanHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase();
      if (lower === 'host' || lower === 'content-length') continue;
      cleanHeaders[k] = v;
    }

    let req: http.ClientRequest;

    const onAbort = () => {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      req?.destroy(abortErr);
      fail(abortErr);
    };

    const cleanupTimers = () => {
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = undefined;
      }
      if (requestTimer) {
        clearTimeout(requestTimer);
        requestTimer = undefined;
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      reject(err);
    };

    req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        agent,
        family: 4,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(payloadStr, 'utf8')),
          ...cleanHeaders,
        },
      },
      (res) => {
        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = undefined;
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          cleanupTimers();
          const status = res.statusCode ?? 500;
          const rawCt = res.headers['content-type'];
          const contentType = Array.isArray(rawCt)
            ? rawCt[0] || 'application/json'
            : rawCt || 'application/json';
          resolve({
            status,
            ok: status >= 200 && status < 300,
            text: Buffer.concat(chunks).toString('utf8'),
            contentType,
          });
        });
        res.on('error', (err) => {
          fail(err instanceof Error ? err : new Error(String(err)));
        });
      }
    );

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    requestTimer = setTimeout(() => {
      const err = new Error(`Hasura request timeout after ${requestTimeoutMs}ms`);
      (err as NodeJS.ErrnoException).code = 'ETIMEDOUT';
      req.destroy(err);
      fail(err);
    }, requestTimeoutMs);

    req.on('socket', (socket) => {
      // Reused keep-alive sockets are already connected; only guard fresh handshakes.
      if (!socket.connecting) {
        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = undefined;
        }
        return;
      }

      connectTimer = setTimeout(() => {
        const err = new Error(`Hasura connect timeout after ${connectTimeoutMs}ms (${parsed.hostname})`);
        (err as NodeJS.ErrnoException).code = 'UND_ERR_CONNECT_TIMEOUT';
        req.destroy(err);
        fail(err);
      }, connectTimeoutMs);

      const readyEvent = isHttps ? 'secureConnect' : 'connect';
      socket.once(readyEvent, () => {
        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = undefined;
        }
      });
    });

    req.on('error', (err) => {
      fail(err instanceof Error ? err : new Error(String(err)));
    });

    req.write(payloadStr);
    req.end();
  });
}

/**
 * Inspects a raw JSON Hasura request payload to determine if it is an inherently
 * idempotent read operation (GraphQL `query` or `/v2/query` `run_sql` with `read_only: true`).
 * Mutations and non-read-only SQL default to `false` unless the caller explicitly sets `retryTransient5xx: true`.
 */
export function isInherentlyIdempotentHasuraPayload(rawBody: string): boolean {
  if (!rawBody || typeof rawBody !== 'string') return false;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;

    // 1. Hasura /v2/query run_sql
    if (parsed.type === 'run_sql' && parsed.args && typeof parsed.args === 'object') {
      return parsed.args.read_only === true;
    }

    // 2. GraphQL /v1/graphql request
    if (typeof parsed.query === 'string') {
      // Strip leading GraphQL comments and whitespace
      const stripped = parsed.query.replace(/^\s*(?:#[^\r\n]*[\r\n]+\s*)*/g, '').trim();
      if (!stripped) return false;
      if (/^(mutation|subscription)\b/i.test(stripped)) {
        return false;
      }
      return /^query\b/i.test(stripped) || stripped.startsWith('{');
    }
  } catch {
    return false;
  }
  return false;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    return Promise.reject(abortErr);
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export type HasuraSinglePostTransport = (
  targetUrl: string,
  payloadStr: string,
  headers: Record<string, string>,
  connectTimeoutMs: number,
  requestTimeoutMs: number,
  signal?: AbortSignal
) => Promise<HasuraPostResponse>;

let activeTransportOverride: HasuraSinglePostTransport | null = null;

/**
 * Test-only seam allowing regression suites to simulate transient 502/503/504 and
 * transport errors through the real `hasuraPostRaw` retry + idempotency loop without sockets.
 */
export function setHasuraTransportForTests(fn: HasuraSinglePostTransport | null): void {
  activeTransportOverride = fn;
}

/**
 * Sends a raw JSON string POST to Hasura over a shared, connection-conserving
 * IPv4-first keep-alive pool with bounded exponential backoff strictly for safe/idempotent operations.
 */
export async function hasuraPostRaw(
  url: string,
  rawBody: string,
  headers: Record<string, string>,
  options: HasuraPostOptions = {}
): Promise<HasuraPostResponse> {
  const connectTimeoutsMs = options.connectTimeoutsMs?.length
    ? options.connectTimeoutsMs
    : [2500, 4500, 7000];
  const requestTimeoutMs = options.requestTimeoutMs ?? 15_000;

  const allowTransient5xxRetry =
    typeof options.retryTransient5xx === 'boolean'
      ? options.retryTransient5xx
      : isInherentlyIdempotentHasuraPayload(rawBody);

  const maxTransientRetries = allowTransient5xxRetry
    ? Math.max(0, Math.min(5, options.maxTransientRetries ?? 3))
    : 0;
  const totalMaxAttempts = allowTransient5xxRetry
    ? Math.max(connectTimeoutsMs.length, maxTransientRetries + 1)
    : connectTimeoutsMs.length;

  const baseBackoffMs = Math.max(10, options.baseBackoffMs ?? 250);
  const maxBackoffMs = Math.max(baseBackoffMs, options.maxBackoffMs ?? 2_000);

  const computeBackoffMs = (attemptIdx: number): number =>
    Math.min(maxBackoffMs, Math.round(baseBackoffMs * Math.pow(2, attemptIdx)));

  let lastErr: unknown = null;
  let transient5xxRetriesUsed = 0;

  for (let i = 0; i < totalMaxAttempts; i++) {
    const isLast = i === totalMaxAttempts - 1;
    const connectTimeout = connectTimeoutsMs[Math.min(i, connectTimeoutsMs.length - 1)];
    try {
      const sender = activeTransportOverride || sendSinglePost;
      const res = await sender(
        url,
        rawBody,
        headers,
        connectTimeout,
        requestTimeoutMs,
        options.signal
      );
      if (
        allowTransient5xxRetry &&
        (res.status === 502 || res.status === 503 || res.status === 504) &&
        transient5xxRetriesUsed < maxTransientRetries &&
        !isLast
      ) {
        const delayMs = computeBackoffMs(transient5xxRetriesUsed);
        transient5xxRetriesUsed++;
        await sleepWithAbort(delayMs, options.signal);
        continue;
      }
      return res;
    } catch (err: any) {
      if (err?.name === 'AbortError' || options.signal?.aborted) {
        throw err;
      }
      lastErr = err;
      const isPreHandshakeConnectTimeout = err?.code === 'UND_ERR_CONNECT_TIMEOUT';
      const canRetryError =
        !isLast &&
        (isPreHandshakeConnectTimeout ||
          (allowTransient5xxRetry && transient5xxRetriesUsed < maxTransientRetries));

      if (!canRetryError) {
        throw err;
      }

      const delayMs = computeBackoffMs(isPreHandshakeConnectTimeout ? i : transient5xxRetriesUsed);
      if (!isPreHandshakeConnectTimeout) {
        transient5xxRetriesUsed++;
      }
      await sleepWithAbort(delayMs, options.signal);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'Hasura request failed'));
}

/**
 * Server-side HTTP POST helper for Hasura endpoints with IPv4-first shared keep-alive sockets.
 */
export async function hasuraPost(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  options: HasuraPostOptions = {}
): Promise<HasuraPostResponse> {
  return hasuraPostRaw(url, JSON.stringify(body), headers, options);
}

function getConfiguredHasuraHosts(): Set<string> {
  const hosts = new Set<string>(['graphql.muejam.com']);
  for (const raw of [process.env.HASURA_GRAPHQL_URL, process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL]) {
    if (!raw) continue;
    try {
      const u = new URL(raw);
      if (u.hostname) hosts.add(u.hostname.toLowerCase());
    } catch {}
  }
  if (globalState.__muejamHasuraExtraHosts) {
    for (const h of globalState.__muejamHasuraExtraHosts) {
      hosts.add(h.toLowerCase());
    }
  }
  return hosts;
}

function extractPlainHeaders(initHeaders?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!initHeaders) return out;
  if (typeof Headers !== 'undefined' && initHeaders instanceof Headers) {
    initHeaders.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  if (Array.isArray(initHeaders)) {
    for (const pair of initHeaders) {
      if (Array.isArray(pair) && pair.length >= 2) {
        out[String(pair[0])] = String(pair[1]);
      }
    }
    return out;
  }
  for (const [k, v] of Object.entries(initHeaders)) {
    if (v !== undefined) out[k] = String(v);
  }
  return out;
}

/**
 * Installs an idempotent server-side global fetch wrapper that routes Hasura
 * POST JSON requests through `hasuraPostRaw` using the shared keep-alive pool.
 */
export function installHasuraFetchInterceptor(extraHosts?: string[]): void {
  if (typeof window !== 'undefined') return;
  if (Array.isArray(extraHosts) && extraHosts.length > 0) {
    if (!globalState.__muejamHasuraExtraHosts) {
      globalState.__muejamHasuraExtraHosts = new Set<string>();
    }
    for (const h of extraHosts) {
      if (h) globalState.__muejamHasuraExtraHosts.add(h.toLowerCase());
    }
  }
  if (globalState.__muejamHasuraFetchInstalled) return;
  if (typeof globalThis.fetch !== 'function') return;

  const origFetch = globalThis.fetch.bind(globalThis);
  globalState.__muejamHasuraFetchInstalled = true;

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      const urlStr =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : typeof input === 'object' && input && 'url' in input
              ? String(input.url)
              : '';

      if (urlStr.startsWith('http://') || urlStr.startsWith('https://')) {
        const method = (
          init?.method ||
          (typeof input === 'object' && input && 'method' in input ? input.method : 'GET')
        ).toUpperCase();
        if (method === 'POST' && typeof init?.body === 'string') {
          const parsed = new URL(urlStr);
          if (getConfiguredHasuraHosts().has(parsed.hostname.toLowerCase())) {
            const plainHeaders = extractPlainHeaders(init.headers);
            const res = await hasuraPostRaw(urlStr, init.body, plainHeaders, {
              signal: init.signal ?? undefined,
            });
            return new Response(res.text, {
              status: res.status,
              headers: { 'content-type': res.contentType },
            });
          }
        }
      }
    } catch (interceptErr: any) {
      if (interceptErr instanceof TypeError && interceptErr.message.includes('Invalid URL')) {
        return origFetch(input, init);
      }
      throw interceptErr;
    }

    return origFetch(input, init);
  };
}
