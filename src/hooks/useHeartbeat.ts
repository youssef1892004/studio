import { useEffect, useRef, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';

export interface UseHeartbeatOptions {
  product?: 'studio' | 'library';
  intervalMs?: number; // default: 30000 (30s)
  enabled?: boolean;
}

export function useHeartbeat({
  product = 'studio',
  intervalMs = 30000,
  enabled = true,
}: UseHeartbeatOptions = {}) {
  const { user, token, logout } = useAuth();
  const sessionKey = `muejam_${product}_session_id`;
  
  const sessionIdRef = useRef<string | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastHeartbeatTimeRef = useRef<number>(0);
  const isStartingRef = useRef<boolean>(false);

  // Helper to get or set session id
  const getStoredSessionId = useCallback(() => {
    if (typeof window === 'undefined') return null;
    return sessionStorage.getItem(sessionKey);
  }, [sessionKey]);

  const setStoredSessionId = useCallback((id: string | null) => {
    if (typeof window === 'undefined') return;
    if (id) {
      sessionStorage.setItem(sessionKey, id);
    } else {
      sessionStorage.removeItem(sessionKey);
    }
    sessionIdRef.current = id;
  }, [sessionKey]);

  // Start new session
  const startSession = useCallback(async (): Promise<string | null> => {
    if (!token && !user) return null;
    if (isStartingRef.current) return sessionIdRef.current;

    isStartingRef.current = true;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/session/start', {
        method: 'POST',
        headers,
        body: JSON.stringify({ product }),
      });

      if (res.status === 403) {
        console.warn('[Heartbeat] Account suspended.');
        logout();
        return null;
      }

      if (res.ok) {
        const data = await res.json();
        const newSessionId = data.sessionId;
        setStoredSessionId(newSessionId);
        lastHeartbeatTimeRef.current = Date.now();
        return newSessionId;
      } else {
        console.error('[Heartbeat] Failed to start session:', await res.text());
        return null;
      }
    } catch (err) {
      console.error('[Heartbeat] startSession network error:', err);
      return null;
    } finally {
      isStartingRef.current = false;
    }
  }, [token, user, product, setStoredSessionId, logout]);

  // Pulse heartbeat
  const sendHeartbeat = useCallback(async () => {
    let currentSessionId = sessionIdRef.current || getStoredSessionId();
    if (!currentSessionId) {
      currentSessionId = await startSession();
      if (!currentSessionId) return;
    }

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/session/heartbeat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: currentSessionId,
          product,
        }),
      });

      if (res.status === 403) {
        console.warn('[Heartbeat] Account is suspended, terminating session.');
        setStoredSessionId(null);
        logout();
        return;
      }

      if (res.status === 404 || res.status === 401) {
        // Session expired or invalid, start a fresh session on next pulse
        setStoredSessionId(null);
        await startSession();
        return;
      }

      if (res.ok) {
        lastHeartbeatTimeRef.current = Date.now();
      }
    } catch (err) {
      console.warn('[Heartbeat] pulse error:', err);
    }
  }, [getStoredSessionId, startSession, token, product, logout, setStoredSessionId]);

  // End session
  const endSession = useCallback((sessionId: string | null) => {
    if (!sessionId) return;

    const payload = JSON.stringify({
      sessionId,
      product,
      token: token || undefined,
    });

    const url = '/api/session/end';

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([payload], { type: 'application/json' });
        const success = navigator.sendBeacon(url, blob);
        if (success) return;
      } catch {
        // Fallback to fetch
      }
    }

    if (typeof fetch === 'function') {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {
        // Ignore unmount fetch errors
      });
    }
  }, [product, token]);

  // Setup interval & listeners
  useEffect(() => {
    if (!enabled || (!user && !token)) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    // Initialize session ID from storage
    sessionIdRef.current = getStoredSessionId();

    // Start immediately if not already active
    if (!sessionIdRef.current) {
      startSession();
    } else {
      // Send immediate pulse
      sendHeartbeat();
    }

    // Interval heartbeat (30 seconds)
    intervalRef.current = setInterval(() => {
      sendHeartbeat();
    }, intervalMs);

    // Visibility change handler (wake from background throttling)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const elapsed = Date.now() - lastHeartbeatTimeRef.current;
        // If more than 20 seconds have elapsed, pulse immediately
        if (elapsed > 20000) {
          sendHeartbeat();
        }
      }
    };

    // Before unload / pagehide handler (graceful disconnect)
    const handleUnload = () => {
      const activeSession = sessionIdRef.current || getStoredSessionId();
      if (activeSession) {
        endSession(activeSession);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    };
  }, [enabled, user, token, intervalMs, getStoredSessionId, startSession, sendHeartbeat, endSession]);

  return {
    sessionId: sessionIdRef.current,
    sendHeartbeat,
    endSession: () => {
      const current = sessionIdRef.current || getStoredSessionId();
      endSession(current);
      setStoredSessionId(null);
    },
  };
}
