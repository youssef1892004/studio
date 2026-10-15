'use client';

import React from 'react';
import { CanonicalLayer, EvaluatedVisualLayer } from '@/lib/composition';
import { VideoLayerRenderer } from './VideoLayerRenderer';
import { ImageLayerRenderer } from './ImageLayerRenderer';
import { TextLayerRenderer } from './TextLayerRenderer';

export interface LayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly videoPool: Map<string, HTMLVideoElement>;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly isSelected: boolean;
  readonly onClick?: (e: React.MouseEvent) => void;
}

export const LayerRenderer: React.FC<LayerRendererProps> = ({
  layer,
  evaluated,
  isPlaying,
  playbackRate,
  videoPool,
  compositionWidth,
  compositionHeight,
  isSelected,
  onClick,
}) => {
  const tf = layer.transform;

  // Canonical CSS Transform in Composition Space
  let animatedOpacity = evaluated.effectiveOpacity;
  let animScale = 1;
  let animTranslateY = 0;
  let animTranslateX = 0;

  if (layer.animation) {
    const totalDurationSec = (layer.durationFrames || 30) / 30;
    const localTime = evaluated.localTimeSeconds ?? 0;
    const animIn = layer.animation.in;
    const animOut = layer.animation.out;

    // Entrance animation
    if (animIn && animIn.type && animIn.type !== 'none' && animIn.duration > 0) {
      if (localTime < animIn.duration) {
        const t = Math.max(0, Math.min(1, localTime / animIn.duration));
        if (animIn.type === 'fade') {
          animatedOpacity *= t;
        } else if (animIn.type === 'scale') {
          animScale *= (0.6 + 0.4 * t);
        } else if (animIn.type === 'pop') {
          animScale *= t < 0.65 ? (t / 0.65) * 1.15 : 1.15 - ((t - 0.65) / 0.35) * 0.15;
        } else if (animIn.type === 'slide') {
          const dist = 35 * (1 - t);
          if (animIn.direction === 'up') animTranslateY += dist;
          else if (animIn.direction === 'down') animTranslateY -= dist;
          else if (animIn.direction === 'left') animTranslateX += dist;
          else if (animIn.direction === 'right') animTranslateX -= dist;
          animatedOpacity *= t;
        }
      }
    }

    // Exit animation
    if (animOut && animOut.type && animOut.type !== 'none' && animOut.duration > 0) {
      const timeLeft = totalDurationSec - localTime;
      if (timeLeft < animOut.duration && timeLeft >= 0) {
        const t = Math.max(0, Math.min(1, timeLeft / animOut.duration));
        if (animOut.type === 'fade') {
          animatedOpacity *= t;
        } else if (animOut.type === 'scale') {
          animScale *= (0.6 + 0.4 * t);
        } else if (animOut.type === 'slide') {
          const dist = 35 * (1 - t);
          if (animOut.direction === 'up') animTranslateY -= dist;
          else if (animOut.direction === 'down') animTranslateY += dist;
          animatedOpacity *= t;
        }
      }
    }
  }

  // Phase 12 Transition Presets Support
  let clipPath: string | undefined = undefined;
  let customFilter: string | undefined = undefined;
  let flashOverlay: { color: string; opacity: number } | null = null;

  const transIn = (layer as any).transitions?.in;
  const transOut = (layer as any).transitions?.out;
  let activeTransition = layer.transition;

  if (transIn || transOut) {
    const currentFrame = layer.startFrame + evaluated.localFrame;
    if (transIn && currentFrame >= transIn.transitionStartFrame && currentFrame <= transIn.transitionEndFrame) {
      activeTransition = transIn;
    } else if (transOut && currentFrame >= transOut.transitionStartFrame && currentFrame <= transOut.transitionEndFrame) {
      activeTransition = transOut;
    } else {
      activeTransition = transIn || transOut;
    }
  }

  if (activeTransition) {
    const isIncoming = activeTransition.role !== 'out';
    let inTransition = false;
    let p = 0;

    if (
      typeof activeTransition.transitionStartFrame === 'number' &&
      typeof activeTransition.transitionEndFrame === 'number'
    ) {
      const globalFrame = layer.startFrame + evaluated.localFrame;
      if (
        globalFrame >= activeTransition.transitionStartFrame &&
        globalFrame <= activeTransition.transitionEndFrame
      ) {
        inTransition = true;
        const totalFrames = Math.max(1, activeTransition.transitionEndFrame - activeTransition.transitionStartFrame);
        p = Math.max(0, Math.min(1, (globalFrame - activeTransition.transitionStartFrame) / totalFrames));
      }
    } else {
      const transDuration = activeTransition.duration || 0.5;
      const localTime = evaluated.localTimeSeconds ?? 0;
      if (localTime >= 0 && localTime < transDuration) {
        inTransition = true;
        p = Math.max(0, Math.min(1, localTime / Math.max(0.001, transDuration)));
      }
    }

    if (inTransition) {
      const presetId = activeTransition.presetId;
      const params = activeTransition.params || {};

      switch (presetId) {
        case 'cross_dissolve':
          if (isIncoming) {
            animatedOpacity *= p;
          }
          break;
        case 'smooth_opacity': {
          const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          if (isIncoming) {
            animatedOpacity *= eased;
          }
          break;
        }
        case 'hard_cut':
          if (isIncoming ? p < 0.5 : p >= 0.5) animatedOpacity = 0;
          break;
        case 'fade_black':
        case 'fade_white':
        case 'dip_to_color':
          if (p <= 0.5) {
            if (isIncoming) {
              animatedOpacity = 0;
            } else {
              animatedOpacity *= (0.5 - p) * 2;
            }
            flashOverlay = {
              color: presetId === 'fade_white' ? '#ffffff' : (params.color || '#000000'),
              opacity: p * 2,
            };
          } else {
            if (isIncoming) {
              animatedOpacity *= (p - 0.5) * 2;
            } else {
              animatedOpacity = 0;
            }
            flashOverlay = {
              color: presetId === 'fade_white' ? '#ffffff' : (params.color || '#000000'),
              opacity: (1 - p) * 2,
            };
          }
          break;
        case 'blur_dissolve':
        case 'soft_blur': {
          animatedOpacity *= isIncoming ? p : (1 - p);
          const blur = Math.sin(p * Math.PI) * (params.blurAmount || 16);
          if (blur > 0.5) customFilter = `blur(${blur.toFixed(1)}px)`;
          break;
        }
        case 'push_left':
        case 'slide_left':
          if (isIncoming) {
            animTranslateX += tf.width * (1 - p);
          } else {
            animTranslateX -= tf.width * p;
          }
          break;
        case 'push_right':
        case 'slide_right':
          if (isIncoming) {
            animTranslateX -= tf.width * (1 - p);
          } else {
            animTranslateX += tf.width * p;
          }
          break;
        case 'push_up':
        case 'slide_up':
          if (isIncoming) {
            animTranslateY += tf.height * (1 - p);
          } else {
            animTranslateY -= tf.height * p;
          }
          break;
        case 'push_down':
        case 'slide_down':
          if (isIncoming) {
            animTranslateY -= tf.height * (1 - p);
          } else {
            animTranslateY += tf.height * p;
          }
          break;
        case 'whip_pan_left':
          if (isIncoming) {
            animTranslateX += tf.width * (1 - p);
          } else {
            animTranslateX -= tf.width * p;
          }
          customFilter = `blur(${(Math.sin(p * Math.PI) * 20).toFixed(1)}px)`;
          break;
        case 'whip_pan_right':
          if (isIncoming) {
            animTranslateX -= tf.width * (1 - p);
          } else {
            animTranslateX += tf.width * p;
          }
          customFilter = `blur(${(Math.sin(p * Math.PI) * 20).toFixed(1)}px)`;
          break;
        case 'zoom_in':
        case 'zoom_through':
          if (isIncoming) {
            animScale *= (0.2 + 0.8 * p);
            animatedOpacity *= Math.min(1, p * 1.5);
          } else {
            animScale *= (1.0 + 0.8 * p);
            animatedOpacity *= Math.max(0, 1 - p * 1.5);
          }
          break;
        case 'zoom_out':
        case 'center_zoom':
          if (isIncoming) {
            animScale *= (1.5 - 0.5 * p);
            animatedOpacity *= p;
          } else {
            animScale *= (1.0 - 0.5 * p);
            animatedOpacity *= (1 - p);
          }
          break;
        case 'smooth_scale':
          if (isIncoming) {
            animScale *= (0.85 + 0.15 * p);
            animatedOpacity *= p;
          } else {
            animScale *= (1.0 + 0.15 * p);
            animatedOpacity *= (1 - p);
          }
          break;
        case 'zoom_blur':
          if (isIncoming) {
            animScale *= (0.85 + 0.15 * p);
            animatedOpacity *= p;
          } else {
            animScale *= (1.0 - 0.15 * p);
            animatedOpacity *= (1 - p);
          }
          customFilter = `blur(${(Math.sin(p * Math.PI) * 18).toFixed(1)}px)`;
          break;
        case 'cinematic_dissolve':
          animatedOpacity *= isIncoming ? (p * p * (3 - 2 * p)) : (1 - (p * p * (3 - 2 * p)));
          break;
        case 'film_fade':
          if (p <= 0.5) {
            animatedOpacity = isIncoming ? 0 : (0.5 - p) * 2;
          } else {
            animatedOpacity = isIncoming ? (p - 0.5) * 2 : 0;
          }
          break;
        case 'light_leak':
        case 'film_burn':
          animatedOpacity *= isIncoming ? p : (1 - p);
          flashOverlay = {
            color: presetId === 'light_leak' ? '#ff9933' : '#ff4400',
            opacity: Math.sin(p * Math.PI) * (params.intensity || 0.8),
          };
          break;
        case 'white_flash':
        case 'soft_flash':
        case 'exposure_flash':
        case 'brightness_dip':
          animatedOpacity *= isIncoming ? p : (1 - p);
          flashOverlay = {
            color: '#ffffff',
            opacity: Math.sin(p * Math.PI) * (params.intensity || 0.9),
          };
          break;
        case 'color_flash':
          animatedOpacity *= isIncoming ? p : (1 - p);
          flashOverlay = {
            color: params.color || '#3b82f6',
            opacity: Math.sin(p * Math.PI) * (params.intensity || 0.85),
          };
          break;
        case 'circular_wipe':
        case 'iris_open':
          if (isIncoming) {
            clipPath = `circle(${(p * 100).toFixed(1)}% at 50% 50%)`;
          }
          break;
        case 'iris_close':
          if (isIncoming) {
            clipPath = `circle(${((1 - p) * 100).toFixed(1)}% at 50% 50%)`;
          }
          break;
        case 'diagonal_wipe':
          if (isIncoming) {
            clipPath = `polygon(0 0, ${(p * 200).toFixed(1)}% 0, 0 ${(p * 200).toFixed(1)}%)`;
          }
          break;
        case 'geometric_wipe': {
          if (isIncoming) {
            const d = (p * 150).toFixed(1);
            clipPath = `polygon(50% calc(50% - ${d}%), calc(50% + ${d}%) 50%, 50% calc(50% + ${d}%), calc(50% - ${d}%) 50%)`;
          }
          break;
        }
        case 'soft_mask_reveal':
          if (isIncoming) {
            clipPath = `inset(0 calc(${(1 - p) * 100}% ) 0 0)`;
          }
          break;
        case 'radial_reveal':
          if (isIncoming) {
            clipPath = `circle(${(p * 100).toFixed(1)}% at 50% 50%)`;
          }
          break;
        case 'reveal_left':
          if (isIncoming) {
            animTranslateX += tf.width * (1 - p);
          } else {
            clipPath = `inset(0 ${(p * 100).toFixed(1)}% 0 0)`;
          }
          break;
        case 'reveal_right':
          if (isIncoming) {
            animTranslateX -= tf.width * (1 - p);
          } else {
            clipPath = `inset(0 0 0 ${(p * 100).toFixed(1)}%)`;
          }
          break;
        case 'rgb_split':
          customFilter = `drop-shadow(-${(Math.sin(p * Math.PI) * 10).toFixed(0)}px 0 0 rgba(255,0,0,0.6)) drop-shadow(${(Math.sin(p * Math.PI) * 10).toFixed(0)}px 0 0 rgba(0,255,255,0.6))`;
          break;
        case 'digital_glitch':
        case 'horizontal_glitch':
        case 'signal_distortion':
          animatedOpacity *= isIncoming ? p : (1 - p);
          flashOverlay = {
            color: '#ffffff',
            opacity: Math.sin(p * Math.PI) * 0.2,
          };
          break;
        case 'pixel_dissolve':
          animatedOpacity *= isIncoming ? p : (1 - p);
          break;
        default:
          animatedOpacity *= isIncoming ? p : (1 - p);
          break;
      }
    }
  }

  const anchorXPercent = tf.anchorX * 100;
  const anchorYPercent = tf.anchorY * 100;
  const transformString = `translate(-${anchorXPercent}%, -${anchorYPercent}%) translate(${animTranslateX}px, ${animTranslateY}px) scale(${tf.scaleX * animScale}, ${tf.scaleY * animScale}) rotate(${tf.rotation}deg)`;

  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${tf.x}px`,
    top: `${tf.y}px`,
    width: `${tf.width}px`,
    height: `${tf.height}px`,
    transform: transformString,
    transformOrigin: 'center center',
    opacity: animatedOpacity,
    zIndex: layer.zIndex,
    clipPath,
    filter: customFilter,
  };

  return (
    <div
      id={`canonical-layer-${layer.id}`}
      data-layer-id={layer.id}
      data-layer-type={layer.type}
      className={`absolute select-none cursor-pointer ${
        isSelected ? 'ring-2 ring-[#00B4D8] ring-offset-1 ring-offset-transparent' : ''
      }`}
      style={containerStyle}
      onClick={onClick}
    >
      {flashOverlay && flashOverlay.opacity > 0.01 && (
        <div
          className="absolute inset-0 pointer-events-none z-50"
          style={{
            backgroundColor: flashOverlay.color,
            opacity: flashOverlay.opacity,
            mixBlendMode: 'screen',
          }}
        />
      )}
      {/* 1. Video / Scene Layers */}
      {(layer.type === 'video' || layer.type === 'scene') && (
        <VideoLayerRenderer
          layer={layer}
          evaluated={evaluated}
          isPlaying={isPlaying}
          playbackRate={playbackRate}
          videoPool={videoPool}
        />
      )}

      {/* 2. Image Layers */}
      {layer.type === 'image' && (
        <ImageLayerRenderer
          layer={layer}
          evaluated={evaluated}
        />
      )}

      {/* 3. Text / Subtitle Layers */}
      {(layer.type === 'text' || layer.type === 'subtitle') && (
        <TextLayerRenderer
          layer={layer}
          evaluated={evaluated}
          compositionWidth={compositionWidth}
          compositionHeight={compositionHeight}
        />
      )}
    </div>
  );
};
