/**
 * Muejam Studio — Official Remotion Project Composition
 *
 * Full project-level Remotion Composition component used by both
 * @remotion/player and @remotion/web-renderer.
 *
 * Renders:
 * - Visual sequences (<Video>, <Img>, styled text overlays, MotionGraphicsDocuments)
 * - Audio sequences (<Audio> with volume curves, ElevenLabs voiceover, background music, SFX)
 * - Strict LTR stage canvas coordinate isolation with RTL text typography support
 */

import React from 'react';
import {
  AbsoluteFill,
  Sequence,
  Video,
  Audio,
  Img,
  useCurrentFrame,
  interpolate,
} from 'remotion';
import {
  RemotionProjectCompositionProps,
  RemotionVisualItem,
  RemotionAudioItem,
} from '../types/project-render.types';
import { MotionGraphicsRemotionComposition } from './MotionGraphicsRemotionComposition';
import { MotionGraphicsToRemotionAdapter } from '../adapters/MotionGraphicsToRemotionAdapter';

/**
 * Individual Audio Sequence Component with automated volume curve (Fades & Ducking)
 */
const RemotionAudioSequenceItem: React.FC<{ item: RemotionAudioItem }> = ({ item }) => {
  const frame = useCurrentFrame();

  if (item.isMuted) return null;

  let effectiveVolume = item.baseVolume;

  // Apply Fade In
  if (item.fadeInFrames > 0 && frame < item.fadeInFrames) {
    effectiveVolume = interpolate(frame, [0, item.fadeInFrames], [0, item.baseVolume], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
  }

  // Apply Fade Out
  if (item.fadeOutFrames > 0 && frame > item.durationInFrames - item.fadeOutFrames) {
    effectiveVolume = interpolate(
      frame,
      [item.durationInFrames - item.fadeOutFrames, item.durationInFrames],
      [item.baseVolume, 0],
      {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      }
    );
  }

  return (
    <Sequence
      from={item.startFrame}
      durationInFrames={item.durationInFrames}
      name={`Audio: ${item.type} (${item.id})`}
    >
      <Audio
        src={item.src}
        startFrom={item.startFromFrame || 0}
        playbackRate={item.playbackRate || 1.0}
        volume={effectiveVolume}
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
            startFrom={item.startFromFrame || 0}
            playbackRate={item.playbackRate || 1.0}
            style={{
              maxWidth: '100vw',
              maxHeight: '100vh',
              objectFit: transform.fit === 'cover' ? 'cover' : 'contain',
            }}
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
    background = '#070D18',
    visualItems = [],
    audioItems = [],
  } = effectiveProps;

  return (
    <AbsoluteFill
      style={{
        width: `${width}px`,
        height: `${height}px`,
        left: 0,
        top: 0,
        backgroundColor: background,
        overflow: 'hidden',
        userSelect: 'none',
        direction: 'ltr', // Explicit LTR coordinate stage
      }}
    >
      {/* 1. Visual Tracks (sorted by z-index ascending) */}
      {visualItems.map((visualItem) => (
        <RemotionVisualSequenceItem key={visualItem.id} item={visualItem} />
      ))}

      {/* 2. Audio Tracks (Voiceover, Music, SFX, Video Soundtracks) */}
      {audioItems.map((audioItem) => (
        <RemotionAudioSequenceItem key={audioItem.id} item={audioItem} />
      ))}
    </AbsoluteFill>
  );
};
