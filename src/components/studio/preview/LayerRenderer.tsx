'use client';

import React from 'react';
import { CanonicalLayer, EvaluatedVisualLayer, evaluateLayerAnimation } from '@/lib/composition';
import { VideoLayerRenderer } from './VideoLayerRenderer';
import { ImageLayerRenderer } from './ImageLayerRenderer';
import { TextLayerRenderer } from './TextLayerRenderer';
import { MotionGraphicsLayerRenderer } from './MotionGraphicsLayerRenderer';
import { RemotionLayerRenderer } from './RemotionLayerRenderer';
import { TransitionRenderer } from '@/lib/transitions/TransitionRenderer';

// Helper to compute genuine fan sector polygon for radial reveal starting at 12 o'clock sweeping clockwise
const computeRadialSectorPolygon = (p: number): string | undefined => {
  if (p <= 0.001) return 'polygon(0% 0%, 0% 0%, 0% 0%)';
  if (p >= 0.999) return undefined;
  const theta = p * 360;
  const rad = (deg: number) => (deg * Math.PI) / 180;

  if (theta <= 45) {
    const x = 50 + 50 * Math.tan(rad(theta));
    return `polygon(50% 50%, 50% 0%, ${x.toFixed(2)}% 0%)`;
  } else if (theta <= 135) {
    const y = 50 + 50 * Math.tan(rad(theta - 90));
    return `polygon(50% 50%, 50% 0%, 100% 0%, 100% ${y.toFixed(2)}%)`;
  } else if (theta <= 225) {
    const x = 50 - 50 * Math.tan(rad(theta - 180));
    return `polygon(50% 50%, 50% 0%, 100% 0%, 100% 100%, ${x.toFixed(2)}% 100%)`;
  } else if (theta <= 315) {
    const y = 50 - 50 * Math.tan(rad(theta - 270));
    return `polygon(50% 50%, 50% 0%, 100% 0%, 100% 100%, 0% 100%, 0% ${y.toFixed(2)}%)`;
  } else {
    const x = 50 + 50 * Math.tan(rad(theta - 360));
    return `polygon(50% 50%, 50% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ${x.toFixed(2)}% 0%)`;
  }
};

// Helper to generate deterministic cell mask PNG data URL for pixel dissolve
const getPixelDissolveMaskUrl = (w: number, h: number, cellSize: number, p: number): string | undefined => {
  if (p <= 0.001 || p >= 0.999) return undefined;
  if (typeof document === 'undefined') return undefined;
  const cols = Math.max(4, Math.ceil(w / cellSize));
  const rows = Math.max(4, Math.ceil(h / cellSize));
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  const imgData = ctx.createImageData(cols, rows);
  const data = imgData.data;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = (r * cols + c) * 4;
      if (TransitionRenderer.cellThreshold(c, r) < p) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 255; // opaque -> reveals incoming
      } else {
        data[idx + 3] = 0;   // transparent -> reveals outgoing underneath
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
};

export interface LayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly videoPool: Map<string, HTMLVideoElement>;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly isSelected?: boolean;
  readonly onClick?: (e: React.MouseEvent) => void;
  readonly isPremounted?: boolean;
  readonly onBufferingChange?: (layerId: string, isBuffering: boolean) => void;
}

export const LayerRenderer: React.FC<LayerRendererProps> = ({
  layer,
  evaluated,
  isPlaying,
  playbackRate,
  videoPool,
  compositionWidth,
  compositionHeight,
  isSelected = false,
  onClick,
  isPremounted = false,
  onBufferingChange,
}) => {
  const tf = layer.transform;

  // Canonical CSS Transform in Composition Space
  let animatedOpacity = evaluated.effectiveOpacity;
  let animScale = 1;
  let animTranslateY = 0;
  let animTranslateX = 0;
  let animSkewX = 0;

  if (layer.animation) {
    const totalDurationSec = (layer.durationFrames || 30) / 30;
    const localTime = evaluated.localTimeSeconds ?? 0;
    const anim = evaluateLayerAnimation(layer.animation, localTime, totalDurationSec);
    animatedOpacity *= anim.opacityMultiplier;
    animScale *= anim.scaleMultiplier;
    animTranslateX += anim.translateX;
    animTranslateY += anim.translateY;
  }

  // Transitions: Visual effect evaluation across the exact boundary interval
  let clipPath: string | undefined = undefined;
  let maskImage: string | undefined = undefined;
  let customFilter: string | undefined = undefined;
  let flashOverlay: { color: string; opacity: number; mixBlendMode?: 'normal' | 'screen' | 'lighten' } | null = null;

  const transIn = (layer as any).transitions?.in;
  const transOut = (layer as any).transitions?.out;
  let activeTransition: any = null;

  const currentFrame = layer.startFrame + evaluated.localFrame;
  if (transIn && currentFrame >= transIn.transitionStartFrame && currentFrame <= transIn.transitionEndFrame) {
    activeTransition = transIn;
  } else if (transOut && currentFrame >= transOut.transitionStartFrame && currentFrame <= transOut.transitionEndFrame) {
    activeTransition = transOut;
  } else if (layer.transition) {
    const t = layer.transition;
    if (
      typeof t.transitionStartFrame === 'number' &&
      typeof t.transitionEndFrame === 'number'
    ) {
      if (currentFrame >= t.transitionStartFrame && currentFrame <= t.transitionEndFrame) {
        activeTransition = t;
      }
    } else {
      const transDuration = t.duration || 0.5;
      const transFrames = Math.max(1, Math.round(transDuration * 30));
      const totalFrames = layer.durationFrames || 30;
      if (t.role === 'out') {
        const startOutFrame = Math.max(0, totalFrames - transFrames);
        if (evaluated.localFrame >= startOutFrame && evaluated.localFrame <= totalFrames) {
          activeTransition = t;
        }
      } else {
        if (evaluated.localFrame >= 0 && evaluated.localFrame <= transFrames) {
          activeTransition = t;
        }
      }
    }
  }

  let effectiveZIndex = layer.zIndex;
  let isIncoming = false;
  let inTransition = false;
  let p = 0;
  let currentPresetId = '';

  if (activeTransition) {
    isIncoming = activeTransition.role !== 'out';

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
      const totalDurationSec = (layer.durationFrames || 30) / 30;
      if (activeTransition.role === 'out') {
        const startOutSec = Math.max(0, totalDurationSec - transDuration);
        if (localTime >= startOutSec && localTime <= totalDurationSec) {
          inTransition = true;
          p = Math.max(0, Math.min(1, (localTime - startOutSec) / Math.max(0.001, transDuration)));
        }
      } else {
        if (localTime >= 0 && localTime <= transDuration) {
          inTransition = true;
          p = Math.max(0, Math.min(1, localTime / Math.max(0.001, transDuration)));
        }
      }
    }

    if (inTransition) {
      currentPresetId = activeTransition.presetId || 'cross_dissolve';
      const presetId = currentPresetId;
      const params = activeTransition.params || {};

      // Dynamic Z-Index elevation: for presets where outgoing must stay on top to reveal incoming beneath
      const isOutgoingOnTop =
        presetId === 'iris_close' ||
        presetId.startsWith('reveal') ||
        presetId === 'zoom_out';

      if (isOutgoingOnTop) {
        effectiveZIndex = !isIncoming ? layer.zIndex + 2 : layer.zIndex - 1;
      }

      // Resolve Direction for Movement Variants
      const dir =
        activeTransition.direction ||
        params.direction ||
        (presetId.endsWith('right') ? 'right' : presetId.endsWith('up') ? 'up' : presetId.endsWith('down') ? 'down' : 'left');

      switch (presetId) {
        // --- A. Basic Transitions ---
        case 'hard_cut':
          if (isIncoming ? p < 0.5 : p >= 0.5) {
            animatedOpacity = 0;
          }
          break;

        case 'cross_dissolve':
          if (isIncoming) {
            animatedOpacity *= p;
          } else {
            animatedOpacity *= (1 - p);
          }
          break;

        case 'smooth_opacity': {
          const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          if (isIncoming) {
            animatedOpacity *= eased;
          } else {
            animatedOpacity *= (1 - eased);
          }
          break;
        }

        case 'fade_black':
        case 'fade_white':
        case 'dip_to_color':
        case 'film_fade': {
          const isWhite = presetId === 'fade_white';
          const isFilm = presetId === 'film_fade';
          const dipColor = isWhite ? '#ffffff' : isFilm ? '#100b08' : (params.color || '#000000');
          if (p <= 0.5) {
            if (isIncoming) {
              animatedOpacity = 0;
            } else {
              animatedOpacity *= (0.5 - p) * 2;
            }
            flashOverlay = {
              color: dipColor,
              opacity: p * 2,
              mixBlendMode: 'normal',
            };
          } else {
            if (isIncoming) {
              animatedOpacity *= (p - 0.5) * 2;
            } else {
              animatedOpacity = 0;
            }
            flashOverlay = {
              color: dipColor,
              opacity: (1 - p) * 2,
              mixBlendMode: 'normal',
            };
          }
          break;
        }

        case 'blur_dissolve':
        case 'soft_blur': {
          animatedOpacity *= isIncoming ? p : (1 - p);
          const maxBlur = params.blurAmount || (presetId === 'soft_blur' ? 22 : 16);
          const blur = Math.sin(p * Math.PI) * maxBlur;
          if (blur > 0.5) {
            customFilter = `blur(${blur.toFixed(1)}px)`;
          }
          break;
        }

        // --- B. Movement Transitions ---
        case 'push':
        case 'push_left':
        case 'push_right':
        case 'push_up':
        case 'push_down': {
          const easeP = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          if (dir === 'left') {
            if (isIncoming) animTranslateX += tf.width * (1 - easeP);
            else animTranslateX -= tf.width * easeP;
          } else if (dir === 'right') {
            if (isIncoming) animTranslateX -= tf.width * (1 - easeP);
            else animTranslateX += tf.width * easeP;
          } else if (dir === 'up') {
            if (isIncoming) animTranslateY += tf.height * (1 - easeP);
            else animTranslateY -= tf.height * easeP;
          } else if (dir === 'down') {
            if (isIncoming) animTranslateY -= tf.height * (1 - easeP);
            else animTranslateY += tf.height * easeP;
          }
          break;
        }

        case 'slide':
        case 'slide_left':
        case 'slide_right':
        case 'slide_up':
        case 'slide_down': {
          const easeP = 1 - (1 - p) * (1 - p);
          if (isIncoming) {
            if (dir === 'left') animTranslateX += tf.width * (1 - easeP);
            else if (dir === 'right') animTranslateX -= tf.width * (1 - easeP);
            else if (dir === 'up') animTranslateY += tf.height * (1 - easeP);
            else if (dir === 'down') animTranslateY -= tf.height * (1 - easeP);
          }
          break;
        }

        case 'reveal':
        case 'reveal_left':
        case 'reveal_right':
        case 'reveal_up':
        case 'reveal_down': {
          const easeP = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          if (!isIncoming) {
            if (dir === 'left') animTranslateX -= tf.width * easeP;
            else if (dir === 'right') animTranslateX += tf.width * easeP;
            else if (dir === 'up') animTranslateY -= tf.height * easeP;
            else if (dir === 'down') animTranslateY += tf.height * easeP;
          }
          break;
        }

        case 'whip_pan':
        case 'whip_pan_left':
        case 'whip_pan_right': {
          const easeP = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          const isLeft = dir === 'left';
          if (isLeft) {
            if (isIncoming) animTranslateX += tf.width * (1 - easeP);
            else animTranslateX -= tf.width * easeP;
          } else {
            if (isIncoming) animTranslateX -= tf.width * (1 - easeP);
            else animTranslateX += tf.width * easeP;
          }
          const blur = Math.sin(p * Math.PI) * (params.blurAmount || 20);
          if (blur > 0.5) customFilter = `blur(${blur.toFixed(1)}px)`;
          break;
        }

        // --- C. Zoom Transitions ---
        case 'zoom_in':
          if (isIncoming) {
            animScale *= (0.2 + 0.8 * p);
            animatedOpacity *= Math.min(1, p * 1.5);
          } else {
            animScale *= (1.0 + 0.3 * p);
            animatedOpacity *= Math.max(0, 1 - p * 1.2);
          }
          break;

        case 'zoom_out':
          if (isIncoming) {
            animScale *= (1.1 - 0.1 * p);
            animatedOpacity *= p;
          } else {
            animScale *= (1.0 - 0.7 * p);
            animatedOpacity *= Math.max(0, 1 - p);
          }
          break;

        case 'zoom_through':
          if (p < 0.5) {
            const t = p * 2;
            if (!isIncoming) {
              animScale *= (1.0 + 2.5 * t);
              animatedOpacity *= (1 - t);
            } else {
              animatedOpacity = 0;
            }
          } else {
            const t = (p - 0.5) * 2;
            if (isIncoming) {
              animScale *= (0.2 + 0.8 * t);
              animatedOpacity *= t;
            } else {
              animatedOpacity = 0;
            }
          }
          break;

        case 'smooth_scale': {
          const easeP = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          if (isIncoming) {
            animScale *= (0.85 + 0.15 * easeP);
            animatedOpacity *= easeP;
          } else {
            animScale *= (1.0 + 0.15 * Math.sin(easeP * Math.PI));
            animatedOpacity *= (1 - easeP);
          }
          break;
        }

        case 'zoom_blur': {
          const easeP = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          if (isIncoming) {
            animScale *= (0.85 + 0.15 * easeP);
            animatedOpacity *= easeP;
          } else {
            animScale *= (1.0 - 0.15 * easeP);
            animatedOpacity *= (1 - easeP);
          }
          const blur = Math.sin(p * Math.PI) * (params.blurAmount || 18);
          if (blur > 0.5) customFilter = `blur(${blur.toFixed(1)}px)`;
          break;
        }

        case 'center_zoom':
          if (isIncoming) {
            animScale *= (1.5 - 0.5 * p);
            animatedOpacity *= p;
          } else {
            animScale *= (1.0 + 0.5 * p);
            animatedOpacity *= (1 - p);
          }
          break;

        // --- D. Cinematic Transitions ---
        case 'cinematic_dissolve': {
          const pEase = p * p * (3 - 2 * p);
          animatedOpacity *= isIncoming ? pEase : (1 - pEase);
          break;
        }

        case 'light_leak':
          animatedOpacity *= isIncoming ? p : (1 - p);
          flashOverlay = {
            color: '#ffaa33',
            opacity: Math.sin(p * Math.PI) * (params.intensity || 0.85),
            mixBlendMode: 'screen',
          };
          break;

        case 'film_burn':
          animatedOpacity *= isIncoming ? p : (1 - p);
          flashOverlay = {
            color: '#ff6622',
            opacity: Math.sin(p * Math.PI) * (params.intensity || 0.9),
            mixBlendMode: 'screen',
          };
          break;

        case 'iris_open':
          if (isIncoming) {
            clipPath = `circle(${(p * 150).toFixed(1)}% at 50% 50%)`;
          }
          break;

        case 'iris_close':
          if (!isIncoming) {
            clipPath = `circle(${((1 - p) * 150).toFixed(1)}% at 50% 50%)`;
          }
          break;

        // --- E. Light & Flash Transitions ---
        case 'white_flash':
          animatedOpacity *= isIncoming ? (p < 0.5 ? 0 : 1) : (p < 0.5 ? 1 : 0);
          flashOverlay = {
            color: '#ffffff',
            opacity: Math.sin(p * Math.PI) * (params.intensity || 1.0),
            mixBlendMode: 'screen',
          };
          break;

        case 'soft_flash':
          animatedOpacity *= isIncoming ? p : (1 - p);
          flashOverlay = {
            color: '#ffffff',
            opacity: Math.sin(p * Math.PI) * (params.intensity || 0.65),
            mixBlendMode: 'screen',
          };
          break;

        case 'exposure_flash': {
          const flash = Math.pow(Math.sin(p * Math.PI), 2) * (params.intensity || 0.95);
          animatedOpacity *= isIncoming ? p : (1 - p);
          customFilter = `brightness(${(1 + flash * 2.2).toFixed(2)}) contrast(${(1 + flash * 0.4).toFixed(2)}) saturate(${Math.max(0.6, 1 - flash * 0.3).toFixed(2)})`;
          flashOverlay = {
            color: '#ffffff',
            opacity: flash * 0.8,
            mixBlendMode: 'screen',
          };
          break;
        }

        case 'brightness_dip': {
          const dip = Math.sin(p * Math.PI) * (params.intensity || 0.85);
          animatedOpacity *= isIncoming ? p : (1 - p);
          customFilter = `brightness(${Math.max(0, 1 - dip * 0.95).toFixed(2)}) contrast(${(1 + dip * 0.3).toFixed(2)})`;
          flashOverlay = {
            color: '#000000',
            opacity: dip * 0.95,
            mixBlendMode: 'normal',
          };
          break;
        }

        case 'color_flash': {
          const intensity = Math.sin(p * Math.PI) * (params.intensity || 0.85);
          const flashColor = params.color || '#3b82f6';
          animatedOpacity *= isIncoming ? p : (1 - p);
          flashOverlay = {
            color: flashColor,
            opacity: intensity,
            mixBlendMode: 'screen',
          };
          break;
        }

        // --- F. Glitch & Digital Transitions ---
        case 'digital_glitch': {
          const intensity = Math.sin(p * Math.PI) * (params.intensity || 1.0);
          if (isIncoming ? p < 0.5 : p >= 0.5) animatedOpacity = 0;
          const jitterX = Math.sin(p * 75) * 35 * intensity;
          animTranslateX += jitterX;
          animSkewX = Math.sin(p * 45) * 8 * intensity;
          customFilter = `contrast(${(1 + intensity * 0.8).toFixed(2)}) hue-rotate(${(intensity * 50).toFixed(0)}deg)`;
          flashOverlay = {
            color: '#ffffff',
            opacity: intensity * 0.25,
            mixBlendMode: 'screen',
          };
          break;
        }

        case 'rgb_split': {
          const intensity = Math.sin(p * Math.PI) * (params.intensity || 1.0);
          animatedOpacity *= isIncoming ? p : (1 - p);
          const offset = Math.round(intensity * 18);
          if (offset >= 1) {
            customFilter = `url(#rgb-split-filter-${layer.id})`;
          }
          break;
        }

        case 'horizontal_glitch': {
          const intensity = Math.sin(p * Math.PI) * (params.intensity || 1.0);
          if (isIncoming ? p < 0.5 : p >= 0.5) animatedOpacity = 0;
          const jitter = (Math.sin(p * 90) > 0 ? 1 : -1) * (20 * intensity);
          animTranslateX += jitter;
          customFilter = `contrast(${(1 + intensity * 0.7).toFixed(2)}) brightness(${(1 + intensity * 0.2).toFixed(2)})`;
          break;
        }

        case 'pixel_dissolve': {
          if (isIncoming) {
            if (p <= 0.001) {
              animatedOpacity = 0;
            } else if (p < 0.999) {
              const maskUrl = getPixelDissolveMaskUrl(tf.width, tf.height, params.pixelSize || 24, p);
              if (maskUrl) {
                maskImage = `url(${maskUrl})`;
              }
            }
          }
          break;
        }

        case 'signal_distortion': {
          const intensity = Math.sin(p * Math.PI) * (params.intensity || 1.0);
          if (isIncoming ? p < 0.5 : p >= 0.5) animatedOpacity = 0;
          const jitterY = Math.sin(p * 45) * 16 * intensity;
          const jitterX = Math.sin(p * 90) * 8 * intensity;
          animTranslateY += jitterY;
          animTranslateX += jitterX;
          customFilter = `contrast(${(1 + intensity * 0.5).toFixed(2)})`;
          break;
        }

        // --- G. Creative & Shape Transitions ---
        case 'circular_wipe':
          if (isIncoming) {
            if (p <= 0.001) {
              animatedOpacity = 0;
            } else if (p < 0.999) {
              const centerPos =
                dir === 'left' ? '0% 50%' :
                dir === 'right' ? '100% 50%' :
                dir === 'up' ? '50% 0%' :
                dir === 'down' ? '50% 100%' : '50% 50%';
              clipPath = `circle(${(p * 150).toFixed(1)}% at ${centerPos})`;
            }
          }
          break;

        case 'diagonal_wipe':
          if (isIncoming) {
            if (p <= 0.001) {
              animatedOpacity = 0;
            } else if (p < 0.999) {
              const diagPos = (p * 140 - 20).toFixed(1);
              const diagEnd = (Number(diagPos) + 0.5).toFixed(1);
              maskImage = `linear-gradient(135deg, #000 0%, #000 ${diagPos}%, transparent ${diagEnd}%, transparent 100%)`;
            }
          }
          break;

        case 'radial_reveal':
          if (isIncoming) {
            if (p <= 0.001) {
              animatedOpacity = 0;
            } else if (p < 0.999) {
              clipPath = computeRadialSectorPolygon(p);
            }
          }
          break;

        case 'geometric_wipe':
          if (isIncoming) {
            if (p <= 0.001) {
              animatedOpacity = 0;
            } else if (p < 0.999) {
              const d = (p * 120).toFixed(1);
              clipPath = `polygon(50% ${(50 - Number(d)).toFixed(1)}%, ${(50 + Number(d)).toFixed(1)}% 50%, 50% ${(50 + Number(d)).toFixed(1)}%, ${(50 - Number(d)).toFixed(1)}% 50%)`;
            }
          }
          break;

        case 'soft_mask_reveal':
          if (isIncoming) {
            if (p <= 0.001) {
              animatedOpacity = 0;
            } else if (p < 0.999) {
              const featherW = 18;
              const softStart = (p * (100 + featherW * 2) - featherW * 2).toFixed(1);
              const softEnd = (Number(softStart) + featherW).toFixed(1);
              maskImage = `linear-gradient(to right, #000 0%, #000 ${softStart}%, transparent ${softEnd}%, transparent 100%)`;
            }
          }
          break;

        default:
          animatedOpacity *= isIncoming ? p : (1 - p);
          break;
      }
    }
  }

  const isMotionScene = Boolean(layer.motionGraphics || (layer as any).remotionScene);
  const anchorXPercent = tf.anchorX * 100;
  const anchorYPercent = tf.anchorY * 100;
  const transformString = `translate(-${anchorXPercent}%, -${anchorYPercent}%) translate(${animTranslateX}px, ${animTranslateY}px) scale(${tf.scaleX * animScale}, ${tf.scaleY * animScale}) rotate(${tf.rotation}deg)${animSkewX ? ` skewX(${animSkewX.toFixed(1)}deg)` : ''}`;

  // Apply crop rectangle (if no transition clipPath is active)
  let effectiveClipPath = clipPath;
  if (!effectiveClipPath && layer.crop) {
    const cropLeft = Math.max(0, Math.min(90, layer.crop.x || 0));
    const cropTop = Math.max(0, Math.min(90, layer.crop.y || 0));
    const cropWidth = Math.max(5, Math.min(100, layer.crop.width ?? 100));
    const cropHeight = Math.max(5, Math.min(100, layer.crop.height ?? 100));
    const cropRight = Math.max(0, 100 - cropLeft - cropWidth);
    const cropBottom = Math.max(0, 100 - cropTop - cropHeight);
    if (cropLeft > 0 || cropTop > 0 || cropRight > 0 || cropBottom > 0) {
      effectiveClipPath = `inset(${cropTop}% ${cropRight}% ${cropBottom}% ${cropLeft}%)`;
    }
  }

  // Programmatic Motion Graphics / Remotion scenes span canonical composition (1920x1080) at (0, 0)
  const containerStyle: React.CSSProperties = isMotionScene ? {
    position: 'absolute',
    left: 0,
    top: 0,
    width: `${compositionWidth}px`,
    height: `${compositionHeight}px`,
    transform: 'none',
    opacity: animatedOpacity,
    zIndex: effectiveZIndex,
  } : {
    position: 'absolute',
    left: `${tf.x}px`,
    top: `${tf.y}px`,
    width: `${tf.width}px`,
    height: `${tf.height}px`,
    transform: transformString,
    transformOrigin: 'center center',
    opacity: animatedOpacity,
    zIndex: effectiveZIndex,
    WebkitClipPath: effectiveClipPath,
    clipPath: effectiveClipPath,
    WebkitMaskImage: maskImage,
    maskImage,
    WebkitMaskSize: maskImage ? '100% 100%' : undefined,
    maskSize: maskImage ? '100% 100%' : undefined,
    WebkitMaskRepeat: maskImage ? 'no-repeat' : undefined,
    maskRepeat: maskImage ? 'no-repeat' : undefined,
    imageRendering: currentPresetId === 'pixel_dissolve' ? 'pixelated' : undefined,
    filter: customFilter,
  };

  const isGlitchActive = inTransition && Math.sin(p * Math.PI) > 0.05;
  const rgbOffset = inTransition && currentPresetId === 'rgb_split' ? Math.round(Math.sin(p * Math.PI) * ((activeTransition?.params?.intensity ?? 1.0)) * 18) : 0;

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
      {/* 1. Flash Overlay (Screen for lights, Normal for dark/color dips) */}
      {flashOverlay && flashOverlay.opacity > 0.01 && (
        <div
          className="absolute inset-0 pointer-events-none z-50"
          style={{
            backgroundColor: flashOverlay.color,
            opacity: flashOverlay.opacity,
            mixBlendMode: flashOverlay.mixBlendMode || (flashOverlay.color === '#000000' || flashOverlay.color.startsWith('#0') ? 'normal' : 'screen'),
          }}
        />
      )}

      {/* 2. Genuine Image Channel Separation SVG Filter for RGB Split */}
      {rgbOffset >= 1 && (
        <svg className="absolute w-0 h-0 pointer-events-none" style={{ position: 'absolute', width: 0, height: 0 }} aria-hidden="true">
          <filter id={`rgb-split-filter-${layer.id}`} x="-20%" y="-20%" width="140%" height="140%">
            <feOffset in="SourceGraphic" dx={-rgbOffset} dy="0" result="redShift" />
            <feColorMatrix in="redShift" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red" />
            <feOffset in="SourceGraphic" dx={rgbOffset} dy="0" result="cyanShift" />
            <feColorMatrix in="cyanShift" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" result="cyan" />
            <feBlend in="red" in2="cyan" mode="screen" result="blend1" />
            <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="greenCenter" />
            <feBlend in="blend1" in2="greenCenter" mode="screen" />
          </filter>
        </svg>
      )}

      {/* 3. Specialized Glitch Overlays */}
      {isGlitchActive && currentPresetId === 'digital_glitch' && (
        <div
          className="absolute inset-0 pointer-events-none z-40 overflow-hidden"
          style={{ opacity: Math.sin(p * Math.PI) }}
        >
          <div
            className="absolute w-full bg-white/20"
            style={{
              top: `${((Math.sin(p * 90) * 0.5 + 0.5) * 80).toFixed(1)}%`,
              height: '14%',
              transform: `translateX(${(Math.sin(p * 45) * 40).toFixed(0)}px)`,
              mixBlendMode: 'exclusion',
            }}
          />
          <div
            className="absolute w-full bg-[#00ffff]/30"
            style={{
              top: `${((Math.cos(p * 70) * 0.5 + 0.5) * 85).toFixed(1)}%`,
              height: '10%',
              transform: `translateX(${(-Math.cos(p * 35) * 30).toFixed(0)}px)`,
              mixBlendMode: 'screen',
            }}
          />
          <div
            className="absolute w-full bg-[#ff0055]/30"
            style={{
              top: `${((Math.sin(p * 110) * 0.5 + 0.5) * 90).toFixed(1)}%`,
              height: '8%',
              transform: `translateX(${(Math.sin(p * 60) * 25).toFixed(0)}px)`,
              mixBlendMode: 'screen',
            }}
          />
        </div>
      )}

      {isGlitchActive && currentPresetId === 'horizontal_glitch' && (
        <div
          className="absolute inset-0 pointer-events-none z-40"
          style={{
            opacity: Math.sin(p * Math.PI) * 0.75,
            backgroundImage: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.25) 0px, rgba(255,255,255,0.25) 2px, transparent 2px, transparent 6px)',
            mixBlendMode: 'screen',
          }}
        />
      )}

      {isGlitchActive && currentPresetId === 'signal_distortion' && (
        <div className="absolute inset-0 pointer-events-none z-40 overflow-hidden">
          <div
            className="absolute left-0 right-0"
            style={{
              top: `${((p * 260) % 100).toFixed(1)}%`,
              height: '36px',
              background: 'linear-gradient(180deg, transparent 0%, rgba(255,255,255,0.45) 50%, transparent 100%)',
              mixBlendMode: 'screen',
              boxShadow: '0 0 20px rgba(255,255,255,0.4)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              opacity: Math.sin(p * Math.PI) * 0.45,
              backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.5) 0px, rgba(0,0,0,0.5) 2px, transparent 2px, transparent 4px)',
            }}
          />
        </div>
      )}

      {/* 3. Programmatic Scenes (Remotion PoC / Motion Graphics) / Video / Scene Layers */}
      {(layer as any).remotionScene ? (
        <RemotionLayerRenderer
          layer={layer}
          evaluated={evaluated}
          isPlaying={isPlaying}
          compositionWidth={compositionWidth}
          compositionHeight={compositionHeight}
        />
      ) : layer.motionGraphics ? (
        <MotionGraphicsLayerRenderer
          layer={layer}
          evaluated={evaluated}
          isPlaying={isPlaying}
          compositionWidth={compositionWidth}
          compositionHeight={compositionHeight}
        />
      ) : (layer.type === 'video' || layer.type === 'scene') ? (
        <VideoLayerRenderer
          layer={layer}
          evaluated={evaluated}
          isPlaying={isPlaying}
          playbackRate={playbackRate}
          videoPool={videoPool}
        />
      ) : null}

      {/* 4. Image Layers */}
      {layer.type === 'image' && (
        <ImageLayerRenderer
          layer={layer}
          evaluated={evaluated}
        />
      )}

      {/* 5. Text / Subtitle Layers */}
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
