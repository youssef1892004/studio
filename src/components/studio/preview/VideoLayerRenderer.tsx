import React, { useEffect, useRef, useMemo, useState } from 'react';
import { CanonicalLayer, EvaluatedVisualLayer, DEFAULT_PLAYBACK_SYNC_OPTIONS } from '@/lib/composition';
import { getBufferedAssetUrl } from '@/components/studio/hooks/useAssetBuffer';
import { isActualMediaUrl } from '@/lib/media-streaming';
import { applyMediaGainBoost } from '@/lib/audio/media-gain-boost';

export interface VideoLayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly videoPool?: Map<string, HTMLVideoElement>;
  readonly isPremounted?: boolean;
  readonly onBufferingChange?: (layerId: string, isBuffering: boolean) => void;
}

/**
 * Resolves raw media URL into a playable URL with local blob cache prioritization
 * and S3/Wasabi authenticated proxy fallback.
 */
export function resolvePlayableMediaUrl(rawUrl?: string, overrideBlob?: string): string {
  if (overrideBlob && overrideBlob.startsWith('blob:')) {
    return overrideBlob;
  }
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  // 1. Guard against non-media text (scene headlines, titles, script text)
  if (!isActualMediaUrl(trimmed)) {
    return '';
  }

  // 2. Direct local Blob, Data, or already proxied API URLs pass through
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:') || trimmed.startsWith('/api/')) {
    return trimmed;
  }

  // 3. Prioritize in-memory buffered asset blob if already buffered in memory
  const buffered = getBufferedAssetUrl(trimmed);
  if (buffered) {
    return buffered;
  }

  // 4. Wasabi / AWS S3 storage URLs require proxy for authentication & Range streaming
  if (trimmed.includes('wasabisys.com') || trimmed.includes('amazonaws.com')) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }

  // 5. Relative local paths
  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  // 6. Raw S3 keys with explicit storage prefix, UUID, or valid media file extension
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    if (
      trimmed.startsWith('voicestudio/') ||
      trimmed.startsWith('studio-uploads/') ||
      trimmed.startsWith('uploads/') ||
      /^[a-f0-9-]{36}(\.[a-zA-Z0-9]+)?$/i.test(trimmed) ||
      /\.(mp4|webm|mov|mkv|avi|m4v|jpg|jpeg|png|webp|gif|svg|mp3|wav|m4a|aac|ogg|flac)$/i.test(trimmed.split('?')[0])
    ) {
      const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${trimmed.replace(/^\/+/, '')}`;
      const bufferedWasabi = getBufferedAssetUrl(fullWasabi);
      if (bufferedWasabi) return bufferedWasabi;
      return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
    }
    return '';
  }

  // 7. External HTTP/HTTPS URLs (Stock media CDNs, Pixabay, Unsplash, etc.)
  // Under COEP: require-corp, external media must be proxied through same-origin asset-proxy
  // to attach CORP headers and avoid CSP connect-src / media-src blocking.
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }

  return '';
}

// Module-level tracking of active video element slot leases
// Key: slotKey (e.g. `${resolvedUrl}__slot_0`), Value: layer.id currently claiming it
const activeSlotClaims = new Map<string, string>();

export const VideoLayerRenderer: React.FC<VideoLayerRendererProps> = ({
  layer,
  evaluated,
  isPlaying,
  playbackRate,
  videoPool,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const pendingSeekTimeRef = useRef<number | null>(null);
  const isSeekingRef = useRef<boolean>(false);
  const currentSlotKeyRef = useRef<string | null>(null);
  const seekGenRef = useRef<number>(0);
  const lastTargetTimeRef = useRef<number>(-1);
  const [isFrameReady, setIsFrameReady] = useState(false);

  const rawUrl = layer.source?.url || '';
  const resolvedUrl = useMemo(
    () => resolvePlayableMediaUrl(rawUrl),
    [rawUrl]
  );

  const isMuted = layer.audioData?.isMuted ?? false;
  const baseVolume = isMuted ? 0 : (layer.audioData?.volume ?? 1.0);

  // Apply Fade In / Fade Out envelope to video clip audio
  const fadeMultiplier = useMemo(() => {
    const fadeInFrames = layer.audioData?.fadeInFrames ?? 0;
    const fadeOutFrames = layer.audioData?.fadeOutFrames ?? 0;
    const localFrame = evaluated.localFrame ?? 0;
    const durationFrames = layer.durationFrames ?? 0;
    let mult = 1.0;
    if (fadeInFrames > 0 && localFrame < fadeInFrames) {
      mult *= Math.max(0, localFrame / fadeInFrames);
    }
    const remainingFrames = durationFrames - localFrame;
    if (fadeOutFrames > 0 && remainingFrames < fadeOutFrames) {
      mult *= Math.max(0, remainingFrames / fadeOutFrames);
    }
    return mult;
  }, [
    layer.audioData?.fadeInFrames,
    layer.audioData?.fadeOutFrames,
    evaluated.localFrame,
    layer.durationFrames,
  ]);

  const volume = Math.max(0, Math.min(3, baseVolume * fadeMultiplier));

  const filterStyle = useMemo(() => {
    const parts: string[] = [];
    if (layer.adjustments) {
      if (typeof layer.adjustments.brightness === 'number' && layer.adjustments.brightness !== 1) {
        parts.push(`brightness(${layer.adjustments.brightness})`);
      }
      if (typeof layer.adjustments.contrast === 'number' && layer.adjustments.contrast !== 1) {
        parts.push(`contrast(${layer.adjustments.contrast})`);
      }
      if (typeof layer.adjustments.saturation === 'number' && layer.adjustments.saturation !== 1) {
        parts.push(`saturate(${layer.adjustments.saturation})`);
      }
      if (typeof layer.adjustments.blur === 'number' && layer.adjustments.blur > 0) {
        parts.push(`blur(${layer.adjustments.blur}px)`);
      }
    }
    return parts.length ? parts.join(' ') : 'none';
  }, [layer.adjustments]);

  const clipPlaybackRate = layer.audioData?.playbackRate ?? 1.0;
  const effectivePlaybackRate = Math.max(
    0.25,
    Math.min(4.0, (Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1.0) * clipPlaybackRate)
  );

  const fitMode = layer.transform.fit || 'contain';
  const objectFitValue = fitMode === 'native' ? 'none' : fitMode;

  // 1. Acquire or reuse video element using persistent Slot Pooling
  // Preserves decoder state across splits and cuts while safely isolating independent video elements
  // when multiple clips from the same source are visible simultaneously during transitions.
  useEffect(() => {
    if (!resolvedUrl || !containerRef.current) return;

    // Find or claim an available slot for this resolvedUrl
    let assignedSlotKey: string | null = null;

    // Check if current layer already holds a slot for this URL
    for (const [sKey, lId] of activeSlotClaims.entries()) {
      if (lId === layer.id && sKey.startsWith(resolvedUrl)) {
        assignedSlotKey = sKey;
        break;
      }
    }

    if (!assignedSlotKey) {
      // Find the first free slot index
      let slotIdx = 0;
      while (true) {
        const candidateKey = `${resolvedUrl}__slot_${slotIdx}`;
        const claimant = activeSlotClaims.get(candidateKey);
        if (!claimant || claimant === layer.id) {
          assignedSlotKey = candidateKey;
          break;
        }
        slotIdx++;
      }
    }

    activeSlotClaims.set(assignedSlotKey, layer.id);
    currentSlotKeyRef.current = assignedSlotKey;

    let video: HTMLVideoElement;
    if (videoPool && videoPool.has(assignedSlotKey)) {
      video = videoPool.get(assignedSlotKey)!;
      // Re-apply src only if URL changed
      if (video.src !== resolvedUrl && !video.src.endsWith(resolvedUrl)) {
        video.src = resolvedUrl;
      }
    } else {
      video = document.createElement('video');
      video.src = resolvedUrl;
      video.playsInline = true;
      video.preload = 'auto';
      video.muted = isMuted;
      video.crossOrigin = 'anonymous';
      if (videoPool) {
        videoPool.set(assignedSlotKey, video);
      }
    }

    video.style.objectFit = objectFitValue as string;
    video.style.filter = filterStyle;
    video.style.display = 'block';
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.pointerEvents = 'none';

    videoElementRef.current = video;

    if (video.readyState >= 2) {
      setIsFrameReady(true);
    }

    // Attach to DOM container
    if (containerRef.current && containerRef.current.firstChild !== video) {
      containerRef.current.replaceChildren(video);
    }

    // Cleanup: release slot claim and pause, but PRESERVE element in pool for subsequent clips
    return () => {
      if (assignedSlotKey && activeSlotClaims.get(assignedSlotKey) === layer.id) {
        activeSlotClaims.delete(assignedSlotKey);
      }
      try {
        video.pause();
      } catch {
        // ignore
      }
    };
  }, [resolvedUrl, videoPool, objectFitValue, isMuted, layer.id]);

  // 2. Synchronize playhead, volume, mute & playback rate with frame-accuracy and seek coalescing
  useEffect(() => {
    const video = videoElementRef.current;
    if (!video || !resolvedUrl) return;

    const targetTime = Math.max(0, evaluated.sourceTimeSeconds);
    const syncOpts = DEFAULT_PLAYBACK_SYNC_OPTIONS;
    const currentGen = ++seekGenRef.current;

    // Sync Visual Filter & Fit Mode
    if (video.style.filter !== filterStyle) {
      video.style.filter = filterStyle;
    }
    if (video.style.objectFit !== objectFitValue) {
      video.style.objectFit = objectFitValue as string;
    }

    // Sync Audio Volume (supports up to 300% Web Audio boost) & Mute State
    if (video.muted !== isMuted) {
      video.muted = isMuted;
    }
    applyMediaGainBoost(video, isMuted ? 0 : volume);

    const applySeek = () => {
      if (seekGenRef.current !== currentGen) return;

      const safeTargetTime =
        video.duration && Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(targetTime, Math.max(0, video.duration - 0.001))
          : targetTime;

      if (isPlaying) {
        const drift = Math.abs(video.currentTime - safeTargetTime);

        // 1. Major desync (e.g. playhead scrub or jump): hard seek to target
        if (drift > 0.8) {
          if (!video.seeking && !isSeekingRef.current) {
            if (Math.abs(lastTargetTimeRef.current - safeTargetTime) > 0.02) {
              lastTargetTimeRef.current = safeTargetTime;
              isSeekingRef.current = true;
              video.currentTime = safeTargetTime;
            }
          } else {
            pendingSeekTimeRef.current = safeTargetTime;
          }
          if (video.playbackRate !== effectivePlaybackRate) {
            video.playbackRate = effectivePlaybackRate;
          }
        }
        // 2. Moderate drift (0.15s - 0.8s): gentle rate adjustment with hysteresis to prevent audio flutter/clicking
        else if (drift > 0.15) {
          const driftSign = video.currentTime < safeTargetTime ? 1 : -1;
          const targetRate = effectivePlaybackRate * (1 + driftSign * 0.03);
          if (Math.abs(video.playbackRate - targetRate) > 0.01) {
            video.playbackRate = targetRate;
          }
        }
        // 3. In sync or within deadband (< 0.08s): maintain nominal playback rate smoothly
        else if (drift < 0.08) {
          if (video.playbackRate !== effectivePlaybackRate) {
            video.playbackRate = effectivePlaybackRate;
          }
        }

        if (video.paused) {
          video.play().catch(() => {});
        }
      } else {
        // Paused state: sync directly to frame
        if (!video.paused) {
          video.pause();
        }

        const drift = Math.abs(video.currentTime - safeTargetTime);
        if (drift > 0.02) {
          if (!video.seeking && !isSeekingRef.current) {
            if (Math.abs(lastTargetTimeRef.current - safeTargetTime) > 0.02) {
              lastTargetTimeRef.current = safeTargetTime;
              isSeekingRef.current = true;
              video.currentTime = safeTargetTime;
            }
          } else {
            pendingSeekTimeRef.current = safeTargetTime;
          }
        }
      }
    };

    // Coalesce in-flight seeks so rapid scrubbing does not flood the network or decoders
    const onSeeked = () => {
      isSeekingRef.current = false;
      if (seekGenRef.current !== currentGen) return;
      setIsFrameReady(true);

      if (pendingSeekTimeRef.current !== null) {
        const nextTime = pendingSeekTimeRef.current;
        pendingSeekTimeRef.current = null;
        if (Math.abs(video.currentTime - nextTime) > 0.02) {
          lastTargetTimeRef.current = nextTime;
          isSeekingRef.current = true;
          // Guarded asynchronous scheduling to strictly prevent synchronous call stack recursion
          requestAnimationFrame(() => {
            if (seekGenRef.current === currentGen && videoElementRef.current === video) {
              video.currentTime = nextTime;
            } else {
              isSeekingRef.current = false;
            }
          });
        }
      }
    };

    const onFrameAvailable = () => {
      if (seekGenRef.current !== currentGen) return;
      setIsFrameReady(true);
    };

    const onError = () => {
      isSeekingRef.current = false;
      pendingSeekTimeRef.current = null;
      setIsFrameReady(true); // Don't blank out UI
    };

    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadeddata', onFrameAvailable);
    video.addEventListener('canplay', onFrameAvailable);
    video.addEventListener('error', onError);

    let onMetadata: (() => void) | null = null;
    if (video.readyState >= 1) {
      applySeek();
    } else {
      onMetadata = () => {
        if (seekGenRef.current !== currentGen) return;
        applySeek();
      };
      video.addEventListener('loadedmetadata', onMetadata, { once: true });
    }

    return () => {
      if (onMetadata) video.removeEventListener('loadedmetadata', onMetadata);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadeddata', onFrameAvailable);
      video.removeEventListener('canplay', onFrameAvailable);
      video.removeEventListener('error', onError);
    };
  }, [isPlaying, playbackRate, evaluated.sourceTimeSeconds, resolvedUrl, isMuted, volume]);

  if (!resolvedUrl) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gray-950/80 border border-gray-800 rounded-lg text-gray-400 p-3 text-center pointer-events-none">
        <span className="text-xs font-semibold text-gray-300 mb-1">{layer.name || 'أصل مرئي'}</span>
        <span className="text-[10px] text-gray-500 font-mono">في انتظار تحديد الفيديو أو استبداله</span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`w-full h-full pointer-events-none relative overflow-hidden transition-opacity duration-150 ${
        isFrameReady ? 'opacity-100' : 'opacity-90 bg-gray-900/30'
      }`}
    />
  );
};
