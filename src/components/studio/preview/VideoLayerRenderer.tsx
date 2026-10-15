import React, { useEffect, useRef, useMemo } from 'react';
import { CanonicalLayer, EvaluatedVisualLayer, DEFAULT_PLAYBACK_SYNC_OPTIONS } from '@/lib/composition';

export interface VideoLayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly videoPool?: Map<string, HTMLVideoElement>;
}

/**
 * Resolves raw media URL into a playable URL with S3/Wasabi authenticated proxy fallback.
 */
export function resolvePlayableMediaUrl(rawUrl?: string): string {
  if (!rawUrl) return '';

  // 1. Blob, Data, or already proxied API URLs pass through directly
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:') || rawUrl.startsWith('/api/')) {
    return rawUrl;
  }

  // 2. Wasabi / AWS S3 storage URLs require proxy for authentication & Range streaming
  if (rawUrl.includes('wasabisys.com') || rawUrl.includes('amazonaws.com')) {
    return `/api/asset-proxy?url=${encodeURIComponent(rawUrl)}`;
  }

  // 3. Relative local paths
  if (rawUrl.startsWith('/')) {
    return rawUrl;
  }

  // 4. Raw S3 keys (e.g. 'studio-uploads/...' or 'uploads/...' or 'filename.mp4')
  if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
    const fullWasabi = `https://s3.eu-south-1.wasabisys.com/voicestudio/${rawUrl.replace(/^\/+/, '')}`;
    return `/api/asset-proxy?url=${encodeURIComponent(fullWasabi)}`;
  }

  return rawUrl;
}

export const VideoLayerRenderer: React.FC<VideoLayerRendererProps> = ({
  layer,
  evaluated,
  isPlaying,
  playbackRate,
  videoPool,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const rawUrl = layer.source?.url || '';
  const resolvedUrl = useMemo(() => resolvePlayableMediaUrl(rawUrl), [rawUrl]);

  const isMuted = layer.audioData?.isMuted ?? false;
  const baseVolume = isMuted ? 0 : (layer.audioData?.volume ?? 1.0);
  const volume = Math.max(0, Math.min(1, baseVolume));

  const fitMode = layer.transform.fit || 'contain';
  const objectFitValue = fitMode === 'native' ? 'none' : fitMode;

  // 1. Acquire or reuse persistent video element from videoPool to preserve decoder across splits
  useEffect(() => {
    if (!resolvedUrl || !containerRef.current) return;

    let video: HTMLVideoElement;
    const poolKey = `${resolvedUrl}__${layer.id}`;

    if (videoPool && videoPool.has(poolKey)) {
      video = videoPool.get(poolKey)!;
    } else {
      video = document.createElement('video');
      video.src = resolvedUrl;
      video.playsInline = true;
      video.preload = 'auto';
      video.muted = isMuted;
      video.crossOrigin = 'anonymous';
      if (videoPool) {
        videoPool.set(poolKey, video);
      }
    }

    video.style.objectFit = objectFitValue as string;
    video.style.display = 'block';
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.pointerEvents = 'none';

    videoElementRef.current = video;

    // Attach to DOM container
    if (containerRef.current && containerRef.current.firstChild !== video) {
      containerRef.current.replaceChildren(video);
    }
  }, [resolvedUrl, videoPool, objectFitValue, isMuted, layer.id]);

  // 2. Synchronize playhead, volume, mute & playback rate with frame-accuracy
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
          video.currentTime = safeTargetTime;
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
          video.currentTime = safeTargetTime;
        }
      }
    };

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
      };
    }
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
      className="w-full h-full pointer-events-none relative overflow-hidden bg-black/20"
    />
  );
};
