/**
 * Applies audio gain from 0.0 (0%) up to 3.0 (300%) on HTMLMediaElement (<audio> / <video>).
 * Browsers cap `el.volume` at 1.0, so gains > 1.0 route through a lazy Web Audio GainNode.
 * Falls back cleanly to `el.volume = Math.min(1, gain)` if AudioContext or CORS blocks capture.
 */

interface GainNodeEntry {
  source: MediaElementAudioSourceNode;
  gain: GainNode;
}

const elementGainMap = new WeakMap<HTMLMediaElement, GainNodeEntry>();
let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== "closed") return sharedAudioCtx;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    sharedAudioCtx = new Ctx();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function applyMediaGainBoost(
  el: HTMLMediaElement | null | undefined,
  rawGain: number,
): void {
  if (!el) return;
  const safeGain = Number.isFinite(rawGain) ? Math.max(0, Math.min(3, rawGain)) : 1;

  const existing = elementGainMap.get(el);
  if (existing) {
    if (sharedAudioCtx?.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }
    if (el.volume !== 1) el.volume = 1;
    if (Math.abs(existing.gain.gain.value - safeGain) > 0.01) {
      existing.gain.gain.value = safeGain;
    }
    return;
  }

  // No Web Audio graph needed until the user actually boosts above 100%
  if (safeGain <= 1) {
    if (Math.abs(el.volume - safeGain) > 0.01) {
      el.volume = safeGain;
    }
    return;
  }

  const ctx = getSharedAudioContext();
  if (!ctx) {
    el.volume = 1;
    return;
  }

  try {
    const source = ctx.createMediaElementSource(el);
    const gain = ctx.createGain();
    gain.gain.value = safeGain;
    source.connect(gain);
    gain.connect(ctx.destination);
    elementGainMap.set(el, { source, gain });
    el.volume = 1;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  } catch {
    // Fallback if element already has a source node or browser blocks Web Audio capture
    el.volume = 1;
  }
}
