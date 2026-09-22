import React, { useEffect, useRef, useMemo, useState } from 'react';
import { CanonicalLayer, EvaluatedVisualLayer, DEFAULT_PLAYBACK_SYNC_OPTIONS } from '@/lib/composition';
import { AlertCircle } from 'lucide-react';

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
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasDecodeError, setHasDecodeError] = useState(false);
  const rawUrl = layer.source?.url || '';
  const resolvedUrl = useMemo(() => resolvePlayableMediaUrl(rawUrl), [rawUrl]);

  const isMuted = layer.audioData?.isMuted ?? false;
  const baseVolume = isMuted ? 0 : (layer.audioData?.volume ?? 1.0);
  const volume = Math.max(0, Math.min(1, baseVolume));

  // Deterministic resource disposal on unmount
  useEffect(() => {
    return () => {
      const video = videoRef.current;
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
    };
  }, []);

  // Synchronize playhead, volume, mute & playback rate with frame-accuracy
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !resolvedUrl || hasDecodeError) return;

    const targetTime = Math.max(0, Number.isFinite(evaluated.sourceTimeSeconds) ? evaluated.sourceTimeSeconds : 0);
    const syncOpts = DEFAULT_PLAYBACK_SYNC_OPTIONS;

    // 1. Sync Audio Volume & Mute State
    if (video.muted !== isMuted) {
      video.muted = isMuted;
    }
    if (Math.abs(video.volume - volume) > 0.01) {
      video.volume = volume;
    }

    // 2. Duration Safety
    const safeTargetTime =
      video.duration && Number.isFinite(video.duration) && video.duration > 0
        ? Math.min(targetTime, Math.max(0, video.duration - 0.001))
        : targetTime;

    // 3. Playback State Synchronization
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
        video.play().catch(() => {
          // Autoplay policy or pending user interaction
        });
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
  }, [isPlaying, playbackRate, evaluated.sourceTimeSeconds, resolvedUrl, isMuted, volume, hasDecodeError]);

  if (!resolvedUrl || hasDecodeError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gray-900/80 border border-red-500/30 rounded text-gray-400 p-2 text-center pointer-events-none">
        <AlertCircle className="w-4 h-4 mb-1 text-red-400/80" />
        <span className="text-[10px] font-mono truncate max-w-full text-red-300">
          {layer.name || 'Unavailable Media'}
        </span>
      </div>
    );
  }

  const fitMode = layer.transform.fit || 'contain';
  const objectFitValue = fitMode === 'native' ? 'none' : fitMode;

  return (
    <div className="w-full h-full pointer-events-none relative overflow-hidden bg-black/20">
      <video
        ref={videoRef}
        src={resolvedUrl}
        muted={isMuted}
        playsInline
        preload="auto"
        onError={() => setHasDecodeError(true)}
        onLoadedMetadata={(e) => {
          const video = e.currentTarget;
          const targetTime = Math.max(0, Number.isFinite(evaluated.sourceTimeSeconds) ? evaluated.sourceTimeSeconds : 0);
          video.muted = isMuted;
          video.volume = volume;
          if (video.duration && Number.isFinite(video.duration) && video.duration > 0) {
            video.currentTime = Math.min(targetTime, Math.max(0, video.duration - 0.001));
          } else {
            video.currentTime = targetTime;
          }
        }}
        className="w-full h-full pointer-events-none"
        style={{
          objectFit: objectFitValue as any,
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />
    </div>
  );
};
