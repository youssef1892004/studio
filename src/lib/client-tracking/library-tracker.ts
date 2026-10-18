/**
 * @file library-tracker.ts
 * @description Standalone drop-in user activity & presence tracker for the Muejam Library product.
 * 
 * Instructions for Library frontend repository:
 * 1. Copy this file into your Library codebase (e.g. `src/lib/library-tracker.ts`).
 * 2. In your root layout, auth provider, or top-level component, call:
 *    ```ts
 *    import { initLibraryTracker } from './library-tracker';
 * 
 *    const tracker = initLibraryTracker({
 *      apiBaseUrl: 'https://studio.muejam.com', // Or your proxy/API endpoint
 *      getToken: () => localStorage.getItem('token'),
 *      onAccountSuspended: () => {
 *        alert('Your account has been suspended. Please contact support.');
 *        // redirect to login or clear auth
 *      }
 *    });
 * 
 *    // To stop tracking on explicit logout:
 *    tracker.stop();
 *    ```
 */

export interface LibraryTrackerConfig {
  /**
   * Base URL of the API server hosting /api/session/* endpoints.
   * Defaults to empty string (same-origin).
   */
  apiBaseUrl?: string;

  /**
   * Function that returns the user's current JWT access token.
   */
  getToken: () => string | null | undefined;

  /**
   * Heartbeat interval in milliseconds.
   * Defaults to 30000 (30 seconds).
   */
  intervalMs?: number;

  /**
   * Callback fired when server reports HTTP 403 ACCOUNT_SUSPENDED.
   */
  onAccountSuspended?: () => void;

  /**
   * Key used in sessionStorage to isolate sessions per browser tab.
   * Defaults to 'muejam_library_session_id'.
   */
  storageKey?: string;
}

export interface LibraryTrackerInstance {
  start: () => Promise<void>;
  pulse: () => Promise<void>;
  stop: () => void;
  getSessionId: () => string | null;
}

export function initLibraryTracker(config: LibraryTrackerConfig): LibraryTrackerInstance {
  const {
    apiBaseUrl = '',
    getToken,
    intervalMs = 30000,
    onAccountSuspended,
    storageKey = 'muejam_library_session_id',
  } = config;

  let intervalId: any = null;
  let lastPulseTime = 0;
  let isStarting = false;

  const getSessionId = (): string | null => {
    if (typeof window === 'undefined') return null;
    return sessionStorage.getItem(storageKey);
  };

  const setSessionId = (id: string | null) => {
    if (typeof window === 'undefined') return;
    if (id) {
      sessionStorage.setItem(storageKey, id);
    } else {
      sessionStorage.removeItem(storageKey);
    }
  };

  const startSession = async (): Promise<string | null> => {
    const token = getToken();
    if (!token) return null;
    if (isStarting) return getSessionId();

    isStarting = true;
    try {
      const res = await fetch(`${apiBaseUrl}/api/session/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ product: 'library' }),
      });

      if (res.status === 403) {
        if (onAccountSuspended) onAccountSuspended();
        return null;
      }

      if (res.ok) {
        const data = await res.json();
        setSessionId(data.sessionId);
        lastPulseTime = Date.now();
        return data.sessionId;
      }
      return null;
    } catch (err) {
      console.warn('[LibraryTracker] startSession error:', err);
      return null;
    } finally {
      isStarting = false;
    }
  };

  const pulse = async (): Promise<void> => {
    const token = getToken();
    if (!token) return;

    let sessionId = getSessionId();
    if (!sessionId) {
      sessionId = await startSession();
      if (!sessionId) return;
    }

    try {
      const res = await fetch(`${apiBaseUrl}/api/session/heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          sessionId,
          product: 'library',
        }),
      });

      if (res.status === 403) {
        setSessionId(null);
        if (onAccountSuspended) onAccountSuspended();
        return;
      }

      if (res.status === 404 || res.status === 401) {
        // Session expired, start fresh session
        setSessionId(null);
        await startSession();
        return;
      }

      if (res.ok) {
        lastPulseTime = Date.now();
      }
    } catch (err) {
      console.warn('[LibraryTracker] pulse error:', err);
    }
  };

  const sendDisconnectBeacon = () => {
    const sessionId = getSessionId();
    const token = getToken();
    if (!sessionId) return;

    const payload = JSON.stringify({
      sessionId,
      product: 'library',
      token: token || undefined,
    });

    const url = `${apiBaseUrl}/api/session/end`;

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([payload], { type: 'application/json' });
        if (navigator.sendBeacon(url, blob)) return;
      } catch {
        // fallback
      }
    }

    if (typeof fetch === 'function') {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  };

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      const elapsed = Date.now() - lastPulseTime;
      if (elapsed > 20000) {
        pulse();
      }
    }
  };

  const handleUnload = () => {
    sendDisconnectBeacon();
  };

  const start = async () => {
    if (typeof window === 'undefined') return;

    // Pulse immediately or start session
    await pulse();

    // Setup interval
    if (!intervalId) {
      intervalId = setInterval(pulse, intervalMs);
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
  };

  const stop = () => {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }

    if (typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    }

    sendDisconnectBeacon();
    setSessionId(null);
  };

  // Automatically start if token is present on init
  if (typeof window !== 'undefined' && getToken()) {
    start();
  }

  return {
    start,
    pulse,
    stop,
    getSessionId,
  };
}
