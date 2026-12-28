import crypto from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 60 * 1024;

export interface SiemEventInput {
  event_id?: string;
  event_type?: string;
  timestamp?: string;
  service?: string;
  username?: string;
  outcome?: 'success' | 'failed' | 'denied' | string;
  http_status?: number;
  http_method?: string;
  path?: string;
  source_ip?: string;
  details?: Record<string, unknown>;
}

function sanitizePath(rawPath?: string): string | undefined {
  if (!rawPath || typeof rawPath !== 'string') return undefined;
  return rawPath.split('?')[0].slice(0, 512);
}

/**
 * Send a security event to the centralized AI-Powered SIEM (/api/v2/ingest).
 * Matches the Muejam Library reference contract (HMAC-SHA256 over `${timestamp}.${body}`).
 * Optional: cleanly skips when SIEM_BASE_URL or SIEM_API_KEY is not configured.
 */
export async function sendSiemEvent(
  event: SiemEventInput,
  options: { timeoutMs?: number } = {}
): Promise<{ skipped?: boolean; ok?: boolean; status?: number; error?: string }> {
  const baseUrl = (process.env.SIEM_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.SIEM_API_KEY || '').trim();

  if (!baseUrl || !apiKey) {
    return { skipped: true };
  }

  const payload: Record<string, unknown> = {
    event_id: String(event.event_id || crypto.randomUUID()).slice(0, 128),
    event_type: String(event.event_type || 'http_request').slice(0, 64),
    timestamp: event.timestamp || new Date().toISOString(),
    service: String(event.service || 'muejam-studio').slice(0, 64),
  };

  if (event.username) payload.username = String(event.username).slice(0, 150);
  if (event.outcome) payload.outcome = String(event.outcome).slice(0, 32);
  if (typeof event.http_status === 'number') payload.http_status = event.http_status;
  if (event.http_method) payload.http_method = event.http_method.toUpperCase().slice(0, 16);
  const cleanPath = sanitizePath(event.path);
  if (cleanPath) payload.path = cleanPath;
  if (event.source_ip) payload.source_ip = String(event.source_ip).slice(0, 64);
  if (event.details && typeof event.details === 'object') payload.details = event.details;

  let body = JSON.stringify(payload);
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
    delete payload.details;
    body = JSON.stringify(payload);
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = crypto
    .createHmac('sha256', apiKey)
    .update(`${timestamp}.${body}`)
    .digest('hex');

  try {
    const res = await fetch(`${baseUrl}/api/v2/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': apiKey,
        'X-Timestamp': timestamp,
        'X-Signature': signature,
      },
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    return { ok: res.ok, status: res.status };
  } catch (err: unknown) {
    return { ok: false, status: 0, error: err instanceof Error ? err.message : 'SIEM failed' };
  }
}

export function emitSiemEvent(event: SiemEventInput): void {
  try {
    void sendSiemEvent(event).catch(() => null);
  } catch {
    // Non-blocking: never impact core payment or user flows
  }
}

export function getClientIpFromRequest(req: Request): string | undefined {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip')?.trim() || undefined;
}
