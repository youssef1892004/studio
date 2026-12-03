/**
 * Muejam Studio — Official Remotion Project Composition
 *
 * Full project-level Remotion Composition component used by both
 * @remotion/player and @remotion/web-renderer.
 *
 * Official Remotion Media Guidance Compliance:
 * - Uses `<Video>` and `<Audio>` from `@remotion/media` for WebCodecs-level hardware decoding
 * - Uses `<Img>` from `remotion`
 * - Guarantees zero fallback to unsupported HTML5 media tags in Web Renderer
 * - Frame-accurate audio mapping with dynamic Auto-Ducking for Background Music during Voiceover
 * - Strict LTR stage canvas coordinate isolation with RTL text typography support
 */

import React, { useMemo } from 'react';
import {
  AbsoluteFill,
  Sequence,
  Img,
  useCurrentFrame,
  interpolate,
} from 'remotion';
import { Video, Audio } from '@remotion/media';
import {
  RemotionProjectCompositionProps,
  RemotionVisualItem,
  RemotionAudioItem,
} from '../types/project-render.types';
import { MotionGraphicsRemotionComposition } from './MotionGraphicsRemotionComposition';
import { MotionGraphicsToRemotionAdapter } from '../adapters/MotionGraphicsToRemotionAdapter';

interface VoiceInterval {
  startFrame: number;
  endFrame: number;
}

/**
 * Pure deterministic volume curve calculator for Remotion audio clips.
 * Converts global composition `frame` to clip-local `localFrame = globalFrame - item.startFrame`
 * so fade-in and fade-out work accurately on every scene (not just Scene 1),
 * and uses `globalFrame` directly for voiceover auto-ducking.
 */
export function computeAudioEffectiveVolume(params: {
  item: Pick<
    RemotionAudioItem,
    'type' | 'startFrame' | 'durationInFrames' | 'baseVolume' | 'fadeInFrames' | 'fadeOutFrames' | 'isMuted'
  >;
  globalFrame: number;
  voiceIntervals?: VoiceInterval[];
  fps: number;
}): number {
  const { item, globalFrame, voiceIntervals = [], fps } = params;
  if (item.isMuted) return 0;

  const localFrame = globalFrame - item.startFrame;
  if (localFrame < 0 || localFrame >= item.durationInFrames) {
    return 0;
  }

  let effectiveVolume = item.baseVolume;

  // 1. Apply Fade In (clip-local frame)
  if (item.fadeInFrames > 0 && localFrame < item.fadeInFrames) {
    effectiveVolume = interpolate(localFrame, [0, item.fadeInFrames], [0, item.baseVolume], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
  }

  // 2. Apply Fade Out (clip-local frame)
  if (item.fadeOutFrames > 0 && localFrame > item.durationInFrames - item.fadeOutFrames) {
    effectiveVolume = interpolate(
      localFrame,
      [item.durationInFrames - item.fadeOutFrames, item.durationInFrames],
      [effectiveVolume, 0],
      {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      }
    );
  }

  // 3. Dynamic Auto-Ducking for Background Music during Voiceover (global composition frame)
  if (item.type === 'music' && voiceIntervals.length > 0) {
    const rampFrames = Math.max(1, Math.round(0.26 * fps)); // 260ms smooth transition ramp
    let duckFactor = 1.0;

    for (const v of voiceIntervals) {
      if (globalFrame >= v.startFrame && globalFrame <= v.endFrame) {
        duckFactor = 0.36;
        break;
      } else if (globalFrame >= v.startFrame - rampFrames && globalFrame < v.startFrame) {
        const factor = interpolate(
          globalFrame,
          [v.startFrame - rampFrames, v.startFrame],
          [1.0, 0.36],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
        );
        duckFactor = Math.min(duckFactor, factor);
      } else if (globalFrame > v.endFrame && globalFrame <= v.endFrame + rampFrames) {
        const factor = interpolate(
          globalFrame,
          [v.endFrame, v.endFrame + rampFrames],
          [0.36, 1.0],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
        );
        duckFactor = Math.min(duckFactor, factor);
      }
    }

    effectiveVolume *= duckFactor;
  }

  return Math.max(0, Math.min(2, effectiveVolume));
}

/**
 * Individual Audio Sequence Component with automated volume curve (Fades & Dynamic Auto-Ducking)
 */
const RemotionAudioSequenceItem: React.FC<{
  item: RemotionAudioItem;
  voiceIntervals?: VoiceInterval[];
  fps: number;
}> = ({ item, voiceIntervals = [], fps }) => {
  const globalFrame = useCurrentFrame();

  if (item.isMuted) return null;

  const effectiveVolume = computeAudioEffectiveVolume({
    item,
    globalFrame,
    voiceIntervals,
    fps,
  });

  return (
    <Sequence
      from={item.startFrame}
      durationInFrames={item.durationInFrames}
      name={`Audio: ${item.type} (${item.id})`}
    >
      <Audio
        src={item.src}
        trimBefore={item.startFromFrame || 0}
        playbackRate={item.playbackRate || 1.0}
        volume={effectiveVolume}
        preservePitch
        loop={item.type === 'music'}
        disallowFallbackToHtml5Audio
      />
    </Sequence>
  );
};

/**
 * Individual Visual Sequence Component
 */
const RemotionVisualSequenceItem: React.FC<{ item: RemotionVisualItem }> = ({ item }) => {
  const { transform, opacity } = item;
  const isArabic = item.textContent ? /[\u0600-\u06FF]/.test(item.textContent) : false;

  return (
    <Sequence
      from={item.startFrame}
      durationInFrames={item.durationInFrames}
      name={`Visual: ${item.type} (${item.id})`}
    >
      <div
        style={{
          position: 'absolute',
          left: `${transform.xPercent}%`,
          top: `${transform.yPercent}%`,
          transform: `translate(-50%, -50%) scale(${transform.scale}) rotate(${transform.rotation}deg)`,
          opacity,
          zIndex: item.zIndex,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        {item.type === 'image' && item.src && (
          <Img
            src={item.src}
            style={{
              maxWidth: '100vw',
              maxHeight: '100vh',
              objectFit: transform.fit === 'cover' ? 'cover' : 'contain',
            }}
          />
        )}

        {item.type === 'video' && item.src && (
          <Video
            src={item.src}
            trimBefore={item.startFromFrame || 0}
            playbackRate={item.playbackRate || 1.0}
            style={{
              maxWidth: '100vw',
              maxHeight: '100vh',
              objectFit: (transform.fit === 'cover' ? 'cover' : 'contain') as any,
            }}
            disallowFallbackToOffthreadVideo
          />
        )}

        {item.type === 'text' && (
          <div
            style={{
              fontSize: `${item.textStyle?.fontSize || 36}px`,
              color: item.textStyle?.color || '#ffffff',
              backgroundColor: item.textStyle?.backgroundColor || 'transparent',
              fontFamily: item.textStyle?.fontFamily || 'Cairo, sans-serif',
              fontWeight: item.textStyle?.fontWeight || '700',
              textAlign: (item.textStyle?.textAlign as any) || (isArabic ? 'right' : 'center'),
              lineHeight: item.textStyle?.lineHeight || 1.3,
              letterSpacing: `${item.textStyle?.letterSpacing || 0}px`,
              direction: isArabic ? 'rtl' : 'ltr',
              whiteSpace: 'pre-wrap',
              textShadow: item.textStyle?.textShadow
                ? `${item.textStyle.textShadow.x}px ${item.textStyle.textShadow.y}px ${item.textStyle.textShadow.blur}px ${item.textStyle.textShadow.color}`
                : undefined,
              WebkitTextStroke: item.textStyle?.textStroke
                ? `${item.textStyle.textStroke.width}px ${item.textStyle.textStroke.color}`
                : undefined,
            }}
          >
            {item.textContent}
          </div>
        )}

        {item.type === 'motion' && item.motionDoc && (
          <div
            style={{
              width: `${item.motionDoc.width || 1920}px`,
              height: `${item.motionDoc.height || 1080}px`,
              position: 'relative',
            }}
          >
            <MotionGraphicsRemotionComposition
              {...MotionGraphicsToRemotionAdapter.adapt(item.motionDoc).props}
            />
          </div>
        )}
      </div>
    </Sequence>
  );
};

/**
 * Root Muejam Project Remotion Composition
 */
export const MuejamRemotionComposition: React.FC<RemotionProjectCompositionProps> = (rawProps) => {
  // Support both direct props and nested props
  const effectiveProps: RemotionProjectCompositionProps = (rawProps as any)?.props || rawProps;

  const {
    width = 1920,
    height = 1080,
    fps = 30,
    background = '#070D18',
    visualItems = [],
    audioItems = [],
    audioDuckingEnabled = true,
  } = effectiveProps;

  // Extract all voice intervals for dynamic Auto Ducking
  const voiceIntervals: VoiceInterval[] = useMemo(() => {
    if (!audioDuckingEnabled) return [];
    return audioItems
      .filter((a) => a.type === 'voice' && !a.isMuted)
      .map((a) => ({
        startFrame: a.startFrame,
        endFrame: a.startFrame + a.durationInFrames,
      }));
  }, [audioItems, audioDuckingEnabled]);

  return (
    <AbsoluteFill
      style={{
        width: `${width}px`,
        height: `${height}px`,
        left: 0,
        top: 0,
        background,
        overflow: 'hidden',
        userSelect: 'none',
        direction: 'ltr', // Explicit LTR coordinate stage
      }}
    >
      {/* 1. Visual Tracks (sorted by z-index ascending) */}
      {visualItems.map((visualItem) => (
        <RemotionVisualSequenceItem key={visualItem.id} item={visualItem} />
      ))}

      {/* 2. Audio Tracks (Voiceover, Music, SFX, Video Soundtracks) with Auto-Ducking */}
      {audioItems.map((audioItem) => (
        <RemotionAudioSequenceItem
          key={audioItem.id}
          item={audioItem}
          voiceIntervals={voiceIntervals}
          fps={fps}
        />
      ))}
    </AbsoluteFill>
  );
};
