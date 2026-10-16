import React, { useEffect, useRef, useMemo, useState } from 'react';
import { CanonicalLayer, EvaluatedVisualLayer, DEFAULT_PLAYBACK_SYNC_OPTIONS } from '@/lib/composition';
import { getBufferedAssetUrl, useAssetBuffer } from '@/components/studio/hooks/useAssetBuffer';

export interface VideoLayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly videoPool?: Map<string, HTMLVideoElement>;
}

/**
 * Resolves raw media URL into a playable URL with local blob cache prioritization
 * and S3/Wasabi authenticated proxy fallback.
 */
export function resolvePlayableMediaUrl(rawUrl?: string, overrideBlob?: string): string {
  if (overrideBlob && overrideBlob.startsWith('blob:')) {
    return overrideBlob;
  }
  if (!rawUrl) return '';

  // 1. Direct local Blob, Data, or already proxied API URLs pass through
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:') || rawUrl.startsWith('/api/')) {
    return rawUrl;
  }

  // 2. Prioritize in-memory buffered asset blob if already buffered by useAssetBuffer
  const buffered = getBufferedAssetUrl(rawUrl);
  if (buffered) {
    return buffered;
  }

  // 3. Wasabi / AWS S3 storage URLs require proxy for authentication & Range streaming
  if (rawUrl.includes('wasabisys.com') || rawUrl.includes('amazonaws.com')) {
    return `/api/asset-proxy?url=${encodeURIComponent(rawUrl)}`;
  }

  // 4. Relative local paths
  if (rawUrl.startsWith('/')) {
    return rawUrl;
  }

  // 5. Raw S3 keys (e.g. 'studio-uploads/...' or 'uploads/...' or 'filename.mp4')
  if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
    const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${rawUrl.replace(/^\/+/, '')}`;
    const bufferedWasabi = getBufferedAssetUrl(fullWasabi);
    if (bufferedWasabi) return bufferedWasabi;
    return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
  }

  return rawUrl;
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
  const currentSlotKeyRef = useRef<string | null>(null);
  const [isFrameReady, setIsFrameReady] = useState(false);

  const rawUrl = layer.source?.url || '';
  // Hook background asset buffer so if the asset finishes buffering, we adopt the blob URL
  const bufferedBlob = useAssetBuffer(rawUrl);
  const resolvedUrl = useMemo(
    () => resolvePlayableMediaUrl(rawUrl, bufferedBlob),
    [rawUrl, bufferedBlob]
  );

  const isMuted = layer.audioData?.isMuted ?? false;
  const baseVolume = isMuted ? 0 : (layer.audioData?.volume ?? 1.0);
  const volume = Math.max(0, Math.min(1, baseVolume));

  const fitMode = layer.transform.fit || 'contain';
  const objectFitValue = fitMode === 'native' ? 'none' : fitMode;

  // 1. Acquire or reuse video element using persistent Slot Pooling
  // This preserves decoder state across splits and cuts (0ms connection, no re-downloading moov header),
  // while safely isolating independent video elements when two clips from the same source
  // are visible simultaneously during transitions.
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

    // Sync Audio Volume & Mute State
    if (video.muted !== isMuted) {
      video.muted = isMuted;
    }
    if (Math.abs(video.volume - volume) > 0.01) {
      video.volume = volume;
    }

    const applySeek = () => {
      const safeTargetTime =
        video.duration && Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(targetTime, Math.max(0, video.duration - 0.001))
          : targetTime;

      if (isPlaying) {
        const drift = Math.abs(video.currentTime - safeTargetTime);

        if (drift > syncOpts.hardSeekThreshold) {
          if (!video.seeking) {
            video.currentTime = safeTargetTime;
          } else {
            pendingSeekTimeRef.current = safeTargetTime;
          }
          video.playbackRate = playbackRate;
        } else if (drift > syncOpts.toleranceThreshold) {
          const driftSign = video.currentTime < safeTargetTime ? 1 : -1;
          video.playbackRate = playbackRate * (1 + driftSign * 0.05);
        } else {
          if (video.playbackRate !== playbackRate) {
            video.playbackRate = playbackRate;
          }
        }

        if (video.paused) {
          video.play().catch(() => {});
        }
      } else {
        if (!video.paused) {
          video.pause();
        }

        const drift = Math.abs(video.currentTime - safeTargetTime);
        if (drift > 0.02) {
          if (!video.seeking) {
            video.currentTime = safeTargetTime;
          } else {
            pendingSeekTimeRef.current = safeTargetTime;
          }
        }
      }
    };

    // Coalesce in-flight seeks so rapid scrubbing does not flood the network
    const onSeeked = () => {
      setIsFrameReady(true);
      if (pendingSeekTimeRef.current !== null) {
        const nextTime = pendingSeekTimeRef.current;
        pendingSeekTimeRef.current = null;
        if (Math.abs(video.currentTime - nextTime) > 0.02) {
          video.currentTime = nextTime;
        }
      }
    };

    const onLoadedData = () => {
      setIsFrameReady(true);
    };

    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadeddata', onLoadedData);
    video.addEventListener('canplay', onLoadedData);

    if (video.readyState >= 1) {
      applySeek();
    } else {
      const onReady = () => {
        applySeek();
        video.removeEventListener('loadedmetadata', onReady);
      };
      video.addEventListener('loadedmetadata', onReady);
      return () => {
        video.removeEventListener('loadedmetadata', onReady);
        video.removeEventListener('seeked', onSeeked);
        video.removeEventListener('loadeddata', onLoadedData);
        video.removeEventListener('canplay', onLoadedData);
      };
    }

    return () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('canplay', onLoadedData);
    };
  }, [isPlaying, playbackRate, evaluated.sourceTimeSeconds, resolvedUrl, isMuted, volume]);

  if (!resolvedUrl) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gray-900/60 border border-gray-700/50 rounded text-gray-400 p-2 text-center pointer-events-none">
        <span className="text-[10px] font-mono truncate max-w-full">{layer.name || 'Video'}</span>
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
