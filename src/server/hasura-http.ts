import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

export interface HasuraPostOptions {
  connectTimeoutsMs?: number[];
  requestTimeoutMs?: number;
  signal?: AbortSignal;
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
 * Sends a raw JSON string POST to Hasura over a shared, connection-conserving
 * IPv4-first keep-alive pool (one SYN per attempt, fast connect failover).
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

  let lastErr: unknown = null;
  for (let i = 0; i < connectTimeoutsMs.length; i++) {
    const isLast = i === connectTimeoutsMs.length - 1;
    try {
      const res = await sendSinglePost(
        url,
        rawBody,
        headers,
        connectTimeoutsMs[i],
        requestTimeoutMs,
        options.signal
      );
      if ((res.status === 502 || res.status === 503 || res.status === 504) && !isLast) {
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
        continue;
      }
      return res;
    } catch (err: any) {
      if (err?.name === 'AbortError' || options.signal?.aborted) {
        throw err;
      }
      lastErr = err;
      if (isLast) throw err;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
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
