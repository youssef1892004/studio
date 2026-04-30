import { useState, useCallback } from 'react';

// ─── Shared response types ────────────────────────────────────────────────────
// These mirror the interfaces declared in /api/kimi/route.ts.
// Importing them directly ensures the hook stays in sync with the API contract.

export interface KimiSuccessData {
  status: 'done';
  result: string;
  model: string;
  completedAt: string;
}

export interface KimiErrorData {
  status: 'failed';
  error: string;
}

export type KimiResponseData = KimiSuccessData | KimiErrorData;

// ─── Hook state ───────────────────────────────────────────────────────────────

interface UseKimiServerState {
  /** The parsed response from the /api/kimi endpoint, null before first call */
  data:      KimiSuccessData | null;
  /** Human-readable error message, null when no error has occurred */
  error:     string | null;
  /** True while the fetch request is in flight */
  isLoading: boolean;
}

interface UseKimiServerReturn extends UseKimiServerState {
  /**
   * Sends the transcribed text to the server-side /api/kimi route.
   * Returns the parsed success data so callers can await it directly
   * without depending on the `data` state update cycle.
   */
  analyzeTranscript: (transcript: string) => Promise<KimiSuccessData | null>;
  /** Resets data, error, and isLoading back to their initial values. */
  reset: () => void;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useKimiServer = (): UseKimiServerReturn => {
  const [data,      setData]      = useState<KimiSuccessData | null>(null);
  const [error,     setError]     = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const reset = useCallback(() => {
    setData(null);
    setError(null);
    setIsLoading(false);
  }, []);

  const analyzeTranscript = useCallback(
    async (transcript: string): Promise<KimiSuccessData | null> => {
      if (!transcript || transcript.trim() === '') {
        const msg = 'Transcript text must not be empty.';
        setError(msg);
        return null;
      }

      setIsLoading(true);
      setError(null);
      setData(null);

      try {
        const response = await fetch('/api/kimi', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ transcript: transcript.trim() }),
        });

        // Parse the JSON body regardless of status code so we can surface
        // the structured error message returned by the route on 4xx/5xx.
        const json: KimiResponseData = await response.json();

        if (!response.ok || json.status === 'failed') {
          const errorMsg =
            (json as KimiErrorData).error ??
            `Request failed with status ${response.status}`;
          setError(errorMsg);
          return null;
        }

        const successData = json as KimiSuccessData;
        setData(successData);
        return successData;

      } catch (err: unknown) {
        // Catches network failures, JSON parse errors, etc.
        const message =
          err instanceof Error ? err.message : 'An unexpected network error occurred.';
        setError(message);
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  return { data, error, isLoading, analyzeTranscript, reset };
};
