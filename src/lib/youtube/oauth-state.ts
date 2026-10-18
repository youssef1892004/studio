import crypto from 'node:crypto';

export interface OAuthStatePayload {
  state: string;
  userId: string;
  returnTo: string;
  createdAt: number;
}

export interface StoredStateCookieData extends OAuthStatePayload {
  signature: string;
}

const STATE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes
export const OAUTH_STATE_COOKIE_NAME = 'youtube_oauth_state';

/**
 * Derives a dedicated HMAC signing secret for OAuth state.
 * Uses YOUTUBE_TOKEN_ENCRYPTION_KEY or GOOGLE_CLIENT_SECRET, or HASURA_ADMIN_SECRET.
 */
function getStateSecret(): string {
  const secret =
    process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY ||
    process.env.GOOGLE_CLIENT_SECRET ||
    process.env.HASURA_ADMIN_SECRET ||
    'muejam_oauth_state_signing_key_fallback';
  return secret;
}

/**
 * Sanitizes returnTo parameter to prevent open redirects.
 * Only allows relative paths within the application domain.
 */
export function sanitizeReturnTo(returnTo?: string | null): string {
  if (!returnTo || typeof returnTo !== 'string') {
    return '/ar/studio';
  }

  const trimmed = returnTo.trim();

  // Disallow absolute URLs, protocol-relative URLs (//), schemes, backslashes, and control chars
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || // protocol scheme e.g. javascript:, http:
    /[\r\n\t]/.test(trimmed)
  ) {
    return '/ar/studio';
  }

  return trimmed;
}

/**
 * Computes an HMAC-SHA256 signature for the state payload.
 */
function computeSignature(payload: OAuthStatePayload): string {
  const secret = getStateSecret();
  const data = `${payload.state}:${payload.userId}:${payload.returnTo}:${payload.createdAt}`;
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

/**
 * Generates an OAuth state string and matching signed cookie value.
 */
export function createOAuthState(
  userId: string,
  rawReturnTo?: string | null
): { state: string; cookieValue: string } {
  if (!userId || typeof userId !== 'string') {
    throw new Error('Valid userId is required to initiate OAuth flow.');
  }

  const state = crypto.randomBytes(32).toString('hex');
  const returnTo = sanitizeReturnTo(rawReturnTo);
  const createdAt = Date.now();

  const payload: OAuthStatePayload = {
    state,
    userId,
    returnTo,
    createdAt,
  };

  const signature = computeSignature(payload);
  const cookieData: StoredStateCookieData = {
    ...payload,
    signature,
  };

  const cookieValue = Buffer.from(JSON.stringify(cookieData), 'utf8').toString('base64url');

  return { state, cookieValue };
}

export interface ValidationResult {
  isValid: boolean;
  returnTo: string;
  error?: string;
}

/**
 * Validates the state parameter returned from Google against the stored cookie.
 * Verifies signature, user binding, expiration, and timing-safe token match.
 */
export function validateOAuthState(
  returnedState: string | null | undefined,
  cookieValue: string | null | undefined,
  currentUserId: string | null | undefined
): ValidationResult {
  const defaultReturnTo = '/ar/studio';

  if (!returnedState || typeof returnedState !== 'string') {
    return { isValid: false, returnTo: defaultReturnTo, error: 'Missing OAuth state parameter from Google callback.' };
  }

  if (!cookieValue || typeof cookieValue !== 'string') {
    return { isValid: false, returnTo: defaultReturnTo, error: 'Missing or expired OAuth state cookie.' };
  }

  if (!currentUserId || typeof currentUserId !== 'string') {
    return { isValid: false, returnTo: defaultReturnTo, error: 'Unauthenticated user session during callback.' };
  }

  let cookieData: StoredStateCookieData;
  try {
    const jsonStr = Buffer.from(cookieValue, 'base64url').toString('utf8');
    cookieData = JSON.parse(jsonStr);
  } catch {
    return { isValid: false, returnTo: defaultReturnTo, error: 'Malformed OAuth state cookie.' };
  }

  const { state: expectedState, userId: boundUserId, returnTo, createdAt, signature } = cookieData;

  const sanitizedReturnTo = sanitizeReturnTo(returnTo);

  // 1. Validate structure
  if (!expectedState || !boundUserId || !createdAt || !signature) {
    return { isValid: false, returnTo: sanitizedReturnTo, error: 'Incomplete OAuth state cookie payload.' };
  }

  // 2. Validate HMAC signature
  const expectedSignature = computeSignature({
    state: expectedState,
    userId: boundUserId,
    returnTo,
    createdAt,
  });

  const sigBufferA = Buffer.from(signature, 'hex');
  const sigBufferB = Buffer.from(expectedSignature, 'hex');

  if (
    sigBufferA.length !== sigBufferB.length ||
    !crypto.timingSafeEqual(sigBufferA, sigBufferB)
  ) {
    return { isValid: false, returnTo: sanitizedReturnTo, error: 'OAuth state signature verification failed (tampering detected).' };
  }

  // 3. Timing-safe comparison of the state tokens
  const stateBufA = Buffer.from(returnedState, 'utf8');
  const stateBufB = Buffer.from(expectedState, 'utf8');

  if (
    stateBufA.length !== stateBufB.length ||
    !crypto.timingSafeEqual(stateBufA, stateBufB)
  ) {
    return { isValid: false, returnTo: sanitizedReturnTo, error: 'OAuth state mismatch (CSRF suspected).' };
  }

  // 4. Validate user binding (state must belong to the currently logged in user)
  if (boundUserId !== currentUserId) {
    return { isValid: false, returnTo: sanitizedReturnTo, error: 'OAuth transaction user mismatch (session swapping prevented).' };
  }

  // 5. Check expiration (10 minutes)
  if (Date.now() - createdAt > STATE_MAX_AGE_MS) {
    return { isValid: false, returnTo: sanitizedReturnTo, error: 'OAuth transaction has expired. Please restart the authorization.' };
  }

  return {
    isValid: true,
    returnTo: sanitizedReturnTo,
  };
}
