/**
 * Export Keep-Alive Utility
 *
 * Keeps long-running WebCodecs exports running reliably at full speed even when:
 * 1. The user's screen would normally turn off (Screen Wake Lock API).
 * 2. The user switches to another browser tab (unthrottled Web Worker timer +
 *    inaudible Web Audio keep-alive to prevent Chromium background throttling).
 */

export interface ExportKeepAlive {
  /** Sleeps using an unthrottled Web Worker timer (falls back to setTimeout). */
  sleep(ms: number): Promise<void>;
  /** Whether a Screen Wake Lock is currently held. */
  isWakeLockActive(): boolean;
  /** Releases wake lock, stops silent audio, and terminates the timer worker. */
  stop(): void;
}

export function createExportKeepAlive(): ExportKeepAlive {
  let stopped = false;
  let wakeLockSentinel: any = null;
  let audioCtx: AudioContext | null = null;
  let oscillator: OscillatorNode | null = null;
  let worker: Worker | null = null;
  let workerUrl: string | null = null;
  let nextTimerId = 1;
  const pendingTimers = new Map<number, () => void>();

  // 1. Screen Wake Lock (prevents display sleep / OS throttling during export)
  const requestWakeLock = async () => {
    if (stopped) return;
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    try {
      const sentinel = await (navigator as any).wakeLock.request('screen');
      if (stopped) {
        sentinel?.release?.().catch(() => {});
        return;
      }
      wakeLockSentinel = sentinel;
      wakeLockSentinel?.addEventListener?.('release', () => {
        if (wakeLockSentinel === sentinel) {
          wakeLockSentinel = null;
        }
      });
    } catch {
      // Browser may deny Wake Lock (e.g., low battery / policy) — non-fatal.
    }
  };

  const handleVisibilityChange = () => {
    if (!stopped && typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (!wakeLockSentinel) {
        void requestWakeLock();
      }
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  void requestWakeLock();

  // 2. Unthrottled Web Worker timer (Chrome throttles window.setTimeout to 1000ms in hidden tabs,
  //    but Worker setTimeout stays responsive).
  if (typeof window !== 'undefined' && typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
    try {
      const workerCode = `
        self.onmessage = function(e) {
          var id = e.data.id;
          var ms = e.data.ms;
          setTimeout(function() { self.postMessage(id); }, ms);
        };
      `;
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      worker.onmessage = (e: MessageEvent) => {
        const resolver = pendingTimers.get(e.data);
        if (resolver) {
          pendingTimers.delete(e.data);
          resolver();
        }
      };
      worker.onerror = () => {
        // Flush any waiting timers so we never hang if the worker fails.
        for (const resolver of pendingTimers.values()) {
          resolver();
        }
        pendingTimers.clear();
        worker?.terminate();
        worker = null;
      };
    } catch {
      // CSP or environment may block blob workers — fallback to setTimeout below.
      worker = null;
    }
  }

  // 3. Inaudible Web Audio keep-alive (prevents Chromium from discarding/heavily throttling tab).
  if (typeof window !== 'undefined') {
    try {
      const AudioCtx =
        (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        if (audioCtx && audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
        }
        if (audioCtx) {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          // Practically silent (inaudible) while keeping audio pipeline alive.
          gain.gain.value = 0.00001;
          osc.frequency.value = 20;
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start();
          oscillator = osc;
        }
      }
    } catch {
      // Autoplay policy or missing AudioContext — non-fatal.
      audioCtx = null;
    }
  }

  const sleep = (ms: number): Promise<void> => {
    if (stopped || ms <= 0) return Promise.resolve();
    if (worker) {
      return new Promise<void>((resolve) => {
        const id = nextTimerId++;
        pendingTimers.set(id, resolve);
        try {
          worker!.postMessage({ id, ms });
        } catch {
          pendingTimers.delete(id);
          setTimeout(resolve, ms);
        }
      });
    }
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }

    if (wakeLockSentinel) {
      try {
        wakeLockSentinel.release?.().catch(() => {});
      } catch {}
      wakeLockSentinel = null;
    }

    if (oscillator) {
      try {
        oscillator.stop();
        oscillator.disconnect();
      } catch {}
      oscillator = null;
    }
    if (audioCtx) {
      try {
        audioCtx.close?.().catch(() => {});
      } catch {}
      audioCtx = null;
    }

    for (const resolver of pendingTimers.values()) {
      resolver();
    }
    pendingTimers.clear();

    if (worker) {
      try {
        worker.terminate();
      } catch {}
      worker = null;
    }
    if (workerUrl) {
      try {
        URL.revokeObjectURL(workerUrl);
      } catch {}
      workerUrl = null;
    }
  };

  return {
    sleep,
    isWakeLockActive: () => wakeLockSentinel !== null,
    stop,
  };
}
