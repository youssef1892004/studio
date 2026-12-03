/**
 * Muejam Studio — Remotion Element View (Phase 1 POC)
 *
 * Frame-by-frame deterministic rendering of individual MotionElement using official Remotion primitives.
 * Accurately calculates dynamic transforms, transform animations, entrance/exit/continuous choreography,
 * and preserves exact design-space bounding boxes on the 1920x1080 canvas.
 */

import React from 'react';
import { interpolate, Img, Sequence } from 'remotion';
import { Video } from '@remotion/media';
import { AdaptedRemotionElement } from '../types';
import { evaluateEasing } from '../../lib/motion-graphics/evaluator';
import {
  deterministicSignedNoise,
  evaluateElementKeyframes,
} from '../motion/cameraAndKeyframeEvaluator';
import { ProceduralMotionLayerView } from './ProceduralMotionLayerView';

export interface MotionGraphicsElementViewProps {
  element: AdaptedRemotionElement;
  currentFrame: number;
  fps: number;
}

export const MotionGraphicsElementView: React.FC<MotionGraphicsElementViewProps> = ({
  element,
  currentFrame,
  fps,
}) => {
  const { startFrame, endFrame, rawElement, style } = element;

  // Check element visibility window & editor visibility flag
  if (rawElement.hidden || currentFrame < startFrame || currentFrame > endFrame) {
    return null;
  }

  // 1. Resolve Dynamic Position and Dimensions (support transformAnimation)
  let currentX = element.x;
  let currentY = element.y;
  let currentWidth = element.width;
  let currentHeight = element.height;
  let currentBorderRadius = rawElement.borderRadius;

  const tfAnim = rawElement.transformAnimation;
  if (tfAnim) {
    const tfStartSec = tfAnim.startTime || 0;
    const tfDurSec = tfAnim.duration || 0.5;
    const tfStartFrame = Math.round(tfStartSec * fps);
    const tfDurFrames = Math.max(1, Math.round(tfDurSec * fps));
    const tfEndFrame = tfStartFrame + tfDurFrames;

    const from = tfAnim.from;
    const to = tfAnim.to;

    if (from && to) {
      const fromX = from.x ?? currentX;
      const fromY = from.y ?? currentY;
      const fromW = from.width ?? currentWidth;
      const fromH = from.height ?? currentHeight;
      const toX = to.x ?? currentX;
      const toY = to.y ?? currentY;
      const toW = to.width ?? currentWidth;
      const toH = to.height ?? currentHeight;

      if (currentFrame <= tfStartFrame) {
        currentX = fromX;
        currentY = fromY;
        currentWidth = fromW;
        currentHeight = fromH;
        if (from.borderRadius !== undefined) currentBorderRadius = from.borderRadius;
      } else if (currentFrame >= tfEndFrame) {
        currentX = toX;
        currentY = toY;
        currentWidth = toW;
        currentHeight = toH;
        if (to.borderRadius !== undefined) currentBorderRadius = to.borderRadius;
      } else {
        const rawP = interpolate(currentFrame, [tfStartFrame, tfEndFrame], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        const p = evaluateEasing(tfAnim.easing || 'easeOutCubic', rawP);
        currentX = fromX + p * (toX - fromX);
        currentY = fromY + p * (toY - fromY);
        currentWidth = fromW + p * (toW - fromW);
        currentHeight = fromH + p * (toH - fromH);
        const fromR = from.borderRadius !== undefined ? from.borderRadius : 0;
        const toR = to.borderRadius !== undefined ? to.borderRadius : 0;
        currentBorderRadius = fromR + p * (toR - fromR);
      }
    }
  }

  // 2. Animation progress calculations
  const localFrame = currentFrame - startFrame;
  const sceneTimeSec = currentFrame / Math.max(1, fps);
  const localTimeSec = localFrame / Math.max(1, fps);

  // 1B. Keyframe Choreography Overrides
  const kfState = evaluateElementKeyframes(rawElement.keyframes, sceneTimeSec, localTimeSec);
  if (kfState.x !== undefined) currentX = kfState.x;
  if (kfState.y !== undefined) currentY = kfState.y;
  if (kfState.width !== undefined) currentWidth = kfState.width;
  if (kfState.height !== undefined) currentHeight = kfState.height;
  if (kfState.borderRadius !== undefined) currentBorderRadius = kfState.borderRadius;

  let computedOpacity = kfState.opacity !== undefined ? kfState.opacity : element.opacity;
  let transform = '';
  let transformOrigin = (rawElement as any).transformOrigin || 'center center';
  let dynamicClipPath: string | undefined = style.clipPath as string | undefined;
  let typewriterOverrideText: string | null = null;
  let showTypewriterCursor = false;

  if (kfState.dx || kfState.dy) {
    transform += ` translate(${kfState.dx ?? 0}px, ${kfState.dy ?? 0}px)`;
  }

  const anim = rawElement.animation;

  // 2A. Entrance Animation
  if (anim?.entrance) {
    const entDurationFrames = Math.max(1, Math.round((anim.entrance.duration || 0.5) * fps));
    const entStartFrame = Math.round((anim.entrance.startTime || 0) * fps);
    const entEndFrame = entStartFrame + entDurationFrames;
    const initialOpacity =
      typeof (anim.entrance as any).initialOpacity === 'number'
        ? Math.max(0, Math.min(1, (anim.entrance as any).initialOpacity))
        : 0;
    const defaultEasing =
      anim.entrance.type === 'overshoot_in' || anim.entrance.type === 'bounce_in'
        ? 'easeOutBack'
        : 'easeOutCubic';
    const entEasing = anim.entrance.easing || defaultEasing;
    const dist = (anim.entrance as any).distance ?? 60;

    if (anim.entrance.type === 'typewriter_reveal') {
      const rawProgress = interpolate(localFrame, [entStartFrame, entEndFrame], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      const progress = evaluateEasing(anim.entrance.easing || 'linear', rawProgress);
      const rawTypewriterText = String(rawElement.content ?? rawElement.text ?? '');
      const hasArabicChars = /[\u0600-\u06FF]/.test(rawTypewriterText);
      if ((rawElement.type === 'text' || rawElement.type === 'badge') && rawTypewriterText.length > 0 && rawTypewriterText.length <= 96) {
        if (rawProgress < 1) {
          if (hasArabicChars) {
            const wordTokens = rawTypewriterText.match(/\S+\s*/g) || [rawTypewriterText];
            const visibleWords = Math.max(0, Math.round(progress * wordTokens.length));
            typewriterOverrideText = wordTokens.slice(0, visibleWords).join('');
          } else {
            const chars = Math.max(0, Math.round(progress * rawTypewriterText.length));
            typewriterOverrideText = rawTypewriterText.slice(0, chars);
          }
        }
        const cursorHoldFrames = Math.round(((anim.entrance as any).cursorHoldSec ?? 0.55) * fps);
        const blinkOn = Math.floor(localFrame / Math.max(2, Math.round(fps / 4))) % 2 === 0;
        showTypewriterCursor = localFrame >= entStartFrame && localFrame <= entEndFrame + cursorHoldFrames && blinkOn;
      } else {
        const pct = (1 - progress) * 100;
        dynamicClipPath = hasArabicChars
          ? `inset(0 0 0 ${pct.toFixed(2)}%)`
          : `inset(0 ${pct.toFixed(2)}% 0 0)`;
      }
    } else if (localFrame < entEndFrame) {
      const rawProgress = interpolate(localFrame, [entStartFrame, entEndFrame], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      const progress = evaluateEasing(entEasing, rawProgress);
      const opFactor = initialOpacity + Math.max(0, Math.min(1, progress)) * (1 - initialOpacity);

      switch (anim.entrance.type) {
        case 'fade':
        case 'fade_in':
        case 'text_highlight_sweep':
          computedOpacity *= opFactor;
          break;
        case 'slideUp':
        case 'slide_in_up':
          computedOpacity *= opFactor;
          transform += ` translateY(${(1 - progress) * dist}px)`;
          break;
        case 'slideDown':
        case 'slide_in_down':
          computedOpacity *= opFactor;
          transform += ` translateY(${-(1 - progress) * dist}px)`;
          break;
        case 'pop':
        case 'pop_in':
        case 'scale_up':
        case 'bounce_in':
        case 'overshoot_in': {
          computedOpacity *= opFactor;
          const minScale = (anim.entrance as any).scaleStart ?? (anim.entrance.type === 'overshoot_in' ? 0.78 : 0.55);
          const scale = minScale + progress * (1 - minScale);
          transform += ` scale(${scale})`;
          break;
        }
        case 'glow_expand':
        case 'radial_expand': {
          computedOpacity *= opFactor;
          const scale = 0.9 + progress * 0.1;
          transform += ` scale(${scale})`;
          break;
        }
        case 'badge_drop': {
          computedOpacity *= opFactor;
          transform += ` translateY(${-(1 - progress) * 40}px) scale(${0.92 + progress * 0.08})`;
          break;
        }
        case 'curtain_reveal': {
          computedOpacity *= Math.max(initialOpacity, Math.min(1, opFactor * 1.15));
          const insetPct = (1 - Math.max(0, Math.min(1, progress))) * 50;
          dynamicClipPath = `inset(0 ${insetPct.toFixed(2)}% 0 ${insetPct.toFixed(2)}%)`;
          break;
        }
        case 'slideRight':
        case 'slide_in_right':
          computedOpacity *= opFactor;
          transform += ` translateX(${-(1 - progress) * Math.max(dist, 72)}px)`;
          break;
        case 'slideLeft':
        case 'slide_in_left':
          computedOpacity *= opFactor;
          transform += ` translateX(${(1 - progress) * Math.max(dist, 72)}px)`;
          break;
        case 'divider_draw':
        case 'scaleX':
        case 'scalex':
          computedOpacity *= opFactor;
          transformOrigin = 'left center';
          transform += ` scaleX(${Math.max(0.001, progress)})`;
          break;
        case 'wipe_reveal_left': {
          computedOpacity *= Math.max(0.25, opFactor);
          const clipRight = (1 - Math.max(0, Math.min(1, progress))) * 100;
          dynamicClipPath = `inset(0 ${clipRight.toFixed(2)}% 0 0)`;
          break;
        }
        case 'wipe_reveal_right': {
          if (rawElement.type === 'divider') {
            computedOpacity *= opFactor;
            transformOrigin = 'right center';
            transform += ` scaleX(${Math.max(0.001, progress)})`;
          } else {
            computedOpacity *= Math.max(0.25, opFactor);
            const clipLeft = (1 - Math.max(0, Math.min(1, progress))) * 100;
            dynamicClipPath = `inset(0 0 0 ${clipLeft.toFixed(2)}%)`;
          }
          break;
        }
        case 'wipe_reveal_down': {
          computedOpacity *= Math.max(0.25, opFactor);
          const clipBottom = (1 - Math.max(0, Math.min(1, progress))) * 100;
          dynamicClipPath = `inset(0 0 ${clipBottom.toFixed(2)}% 0)`;
          break;
        }
        case 'scaleY':
        case 'scaley':
          computedOpacity *= opFactor;
          transformOrigin = 'center top';
          transform += ` scaleY(${Math.max(0.001, progress)})`;
          break;
        case 'wipe_reveal_up': {
          computedOpacity *= Math.max(0.25, opFactor);
          const clipTop = (1 - Math.max(0, Math.min(1, progress))) * 100;
          dynamicClipPath = `inset(${clipTop.toFixed(2)}% 0 0 0)`;
          break;
        }
      }
    }
  }

  // 2B. Exit Animation
  if (anim?.exit) {
    const exitDurSec = anim.exit.duration || 0.4;
    const exitDurFrames = Math.max(1, Math.round(exitDurSec * fps));
    const totalElFrames = element.durationInFrames;
    const exitStartFrame = anim.exit.startTime !== undefined
      ? Math.round(anim.exit.startTime * fps)
      : Math.max(0, totalElFrames - exitDurFrames);
    const exitEndFrame = exitStartFrame + exitDurFrames;

    if (localFrame >= exitStartFrame) {
      const rawExitProgress = interpolate(localFrame, [exitStartFrame, exitEndFrame], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      const exitProgress = evaluateEasing(anim.exit.easing || 'easeInOutQuad', rawExitProgress);

      switch (anim.exit.type) {
        case 'fade':
        case 'fade_out':
          computedOpacity *= (1 - exitProgress);
          break;
        case 'slideDown':
        case 'slide_out_down':
          computedOpacity *= (1 - exitProgress);
          transform += ` translateY(${exitProgress * 60}px)`;
          break;
        case 'slideUp':
        case 'slide_out_up':
          computedOpacity *= (1 - exitProgress);
          transform += ` translateY(${-exitProgress * 60}px)`;
          break;
        case 'slideLeft':
        case 'slide_out_left':
          computedOpacity *= (1 - exitProgress);
          transform += ` translateX(${-exitProgress * 80}px)`;
          break;
        case 'slideRight':
        case 'slide_out_right':
          computedOpacity *= (1 - exitProgress);
          transform += ` translateX(${exitProgress * 80}px)`;
          break;
        case 'scale_down':
        case 'pop_out': {
          computedOpacity *= (1 - exitProgress);
          const sc = 1 - exitProgress * 0.5;
          transform += ` scale(${sc})`;
          break;
        }
        case 'zoom_out': {
          computedOpacity *= (1 - exitProgress * 0.85);
          transform += ` scale(${1 - exitProgress * 0.14})`;
          break;
        }
        case 'wipe_out': {
          dynamicClipPath = `inset(0 0 0 ${(exitProgress * 100).toFixed(2)}%)`;
          break;
        }
        case 'glitch_out': {
          const snapX = deterministicSignedNoise(currentFrame, 19) * 28 * exitProgress;
          const snapY = deterministicSignedNoise(currentFrame, 37) * 6 * exitProgress;
          transform += ` translate(${snapX.toFixed(1)}px, ${snapY.toFixed(1)}px) scaleX(${1 + exitProgress * 0.08})`;
          const flicker = deterministicSignedNoise(currentFrame, 53) > 0.35 ? 0.45 : 1;
          computedOpacity *= Math.max(0, (1 - Math.pow(exitProgress, 1.8)) * flicker);
          break;
        }
      }
    }
  }

  // 2C. Continuous Animation (Float, Pulse, Glitch Jitter, Strobe Flash, Scanline Sweep)
  if (anim?.continuous) {
    const durationFrames = Math.max(1, Math.round((anim.continuous.duration || 3.0) * fps));
    const cycle = (localFrame % durationFrames) / durationFrames;
    const intensity = anim.continuous.intensity ?? 1;

    if (anim.continuous.type === 'float') {
      const floatY = Math.sin(cycle * Math.PI * 2) * (anim.continuous.intensity || 6);
      const swayPx = (anim.continuous as any).swayPx || 0;
      const floatX = swayPx ? Math.cos(cycle * Math.PI * 2) * swayPx : 0;
      transform += ` translate(${floatX}px, ${floatY}px)`;
    } else if (anim.continuous.type === 'pulse' || anim.continuous.type === 'breathing_glow') {
      const pulseScale = 1 + Math.sin(cycle * Math.PI * 2) * 0.028 * intensity;
      transform += ` scale(${pulseScale})`;
      if (anim.continuous.type === 'breathing_glow') {
        const minOp = (anim.continuous as any).minOpacity ?? 0.72;
        const maxOp = (anim.continuous as any).maxOpacity ?? 1.0;
        const wave = 0.5 + 0.5 * Math.sin(cycle * Math.PI * 2);
        computedOpacity *= minOp + wave * (maxOp - minOp);
      }
    } else if (anim.continuous.type === 'glitch_jitter') {
      const beats: number[] | undefined = (anim.continuous as any).beatTimesSec;
      const inBeatWindow = Array.isArray(beats)
        ? beats.some((b) => sceneTimeSec >= b - 0.04 && sceneTimeSec <= b + 0.28)
        : cycle < 0.16;
      if (inBeatWindow) {
        const gx = deterministicSignedNoise(currentFrame, 7) * (anim.continuous.intensity || 10);
        const gy = deterministicSignedNoise(currentFrame, 11) * Math.max(2, (anim.continuous.intensity || 10) * 0.25);
        transform += ` translate(${gx.toFixed(1)}px, ${gy.toFixed(1)}px)`;
        computedOpacity *= deterministicSignedNoise(currentFrame, 29) > 0.6 ? 0.72 : 1;
      }
    } else if (anim.continuous.type === 'strobe_flash') {
      const winStart = (anim.continuous as any).windowStartSec ?? 0;
      const winEnd = (anim.continuous as any).windowEndSec ?? Number.POSITIVE_INFINITY;
      if (sceneTimeSec >= winStart && sceneTimeSec <= winEnd) {
        const freq = (anim.continuous as any).frequencyHz ?? 7.5;
        const step = Math.floor(sceneTimeSec * freq * 2);
        const minOp = (anim.continuous as any).minOpacity ?? 0.08;
        const maxOp = (anim.continuous as any).maxOpacity ?? 0.9;
        computedOpacity *= step % 2 === 0 ? maxOp : minOp;
      } else {
        computedOpacity *= (anim.continuous as any).idleOpacity ?? 0;
      }
    } else if (anim.continuous.type === 'scanline_sweep') {
      const sweepRange = (anim.continuous as any).sweepRangePx ?? 980;
      transform += ` translateY(${Math.round(cycle * sweepRange)}px)`;
    }
  }

  // 2D. Pan & Zoom (image/video inner transform keeps box bounded; shape fallback transforms element)
  let mediaInnerTransform: string | undefined;
  if (rawElement.panZoom) {
    const pzStart = rawElement.panZoom.startScale ?? 1.0;
    const pzEnd = rawElement.panZoom.endScale ?? 1.0;
    const pzStartX = rawElement.panZoom.startX ?? 0;
    const pzEndX = rawElement.panZoom.endX ?? pzStartX;
    const pzStartY = rawElement.panZoom.startY ?? 0;
    const pzEndY = rawElement.panZoom.endY ?? pzStartY;

    const pzRaw = interpolate(localFrame, [0, Math.max(1, element.durationInFrames)], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const pzProgress = evaluateEasing(rawElement.panZoom.easing || 'easeInOut', pzRaw);
    const pzScale = pzStart + pzProgress * (pzEnd - pzStart);
    const pzX = pzStartX + pzProgress * (pzEndX - pzStartX);
    const pzY = pzStartY + pzProgress * (pzEndY - pzStartY);

    if (rawElement.type === 'image' || rawElement.type === 'video') {
      // Ensure sufficient overscan so lateral panning inside the media box never reveals edges
      const safeScale = Math.max(pzScale, 1 + Math.abs(pzX) * 0.022 + Math.abs(pzY) * 0.022);
      mediaInnerTransform = `translate(${pzX.toFixed(3)}%, ${pzY.toFixed(3)}%) scale(${safeScale.toFixed(4)})`;
    } else {
      transform += ` translate(${pzX.toFixed(2)}%, ${pzY.toFixed(2)}%) scale(${pzScale.toFixed(4)})`;
    }
  }

  // 2E. Base & Keyframed element rotation / scale overrides
  const effectiveRotation = kfState.rotation !== undefined ? kfState.rotation : rawElement.rotation;
  if (effectiveRotation !== undefined && effectiveRotation !== 0) {
    transform += ` rotate(${effectiveRotation}deg)`;
  }
  const effectiveScale = kfState.scale !== undefined ? kfState.scale : rawElement.scale;
  if (effectiveScale !== undefined && effectiveScale !== 1) {
    transform += ` scale(${effectiveScale})`;
  }
  const effectiveScaleX = kfState.scaleX !== undefined ? kfState.scaleX : rawElement.scaleX;
  const effectiveScaleY = kfState.scaleY !== undefined ? kfState.scaleY : rawElement.scaleY;
  if ((effectiveScaleX !== undefined && effectiveScaleX !== 1) || (effectiveScaleY !== undefined && effectiveScaleY !== 1)) {
    transform += ` scale(${effectiveScaleX ?? 1}, ${effectiveScaleY ?? 1})`;
  }

  // Combine element styles with dynamic coordinates, transform and opacity
  const mergedStyle: React.CSSProperties = {
    ...style,
    left: `${currentX}px`,
    top: `${currentY}px`,
    width: `${currentWidth}px`,
    height: `${currentHeight}px`,
    borderRadius: currentBorderRadius !== undefined ? `${currentBorderRadius}px` : style.borderRadius,
    clipPath: dynamicClipPath || style.clipPath,
    opacity: Math.max(0, Math.min(1, computedOpacity)),
    transform: transform.trim() || undefined,
    transformOrigin,
  };

  const rawText = rawElement.content ?? rawElement.text ?? '';
  const isArabic =
    rawElement.direction === 'rtl' ||
    (rawElement.direction !== 'ltr' && typeof rawText === 'string' && /[\u0600-\u06FF]/.test(rawText));

  // Render element content by type
  switch (rawElement.type) {
    case 'image': {
      const imgSrc = rawElement.src || rawElement.mediaUrl || rawElement.url;
      return (
        <div style={mergedStyle}>
          {imgSrc ? (
            <Img
              src={imgSrc}
              alt={rawElement.name || rawElement.id}
              style={{
                width: '100%',
                height: '100%',
                objectFit: (rawElement.mediaFit as any) || 'cover',
                borderRadius: mergedStyle.borderRadius,
                transform: mediaInnerTransform,
                transformOrigin: 'center center',
              }}
            />
          ) : (
            <div style={{ width: '100%', height: '100%', backgroundColor: 'rgba(255,255,255,0.05)' }} />
          )}
        </div>
      );
    }

    case 'video': {
      const videoSrc = rawElement.src || rawElement.mediaUrl || rawElement.url;
      const vidAny = rawElement as any;
      return (
        <div style={mergedStyle}>
          {videoSrc ? (
            <Sequence from={startFrame} durationInFrames={element.durationInFrames} layout="none">
              <Video
                src={videoSrc}
                trimBefore={Math.round((vidAny.trimBefore ?? vidAny.mediaStartOffset ?? 0) * fps)}
                loop
                playbackRate={vidAny.playbackRate ?? 1.0}
                muted={vidAny.muted ?? true}
                volume={vidAny.volume ?? 0}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: (rawElement.mediaFit as any) || 'cover',
                  borderRadius: mergedStyle.borderRadius,
                  transform: mediaInnerTransform,
                  transformOrigin: 'center center',
                }}
                disallowFallbackToOffthreadVideo
              />
            </Sequence>
          ) : (
            <div style={{ width: '100%', height: '100%', backgroundColor: 'rgba(255,255,255,0.05)' }} />
          )}
        </div>
      );
    }

    case 'counter': {
      const startVal = rawElement.startValue ?? rawElement.counterStart ?? 0;
      const endVal = rawElement.endValue ?? rawElement.counterEnd ?? 100;
      const decimals = rawElement.decimals ?? rawElement.counterDecimals ?? 0;
      const delayFrames = Math.round(((rawElement as any).counterDelaySec || 0) * fps);
      const countDurFrames = (rawElement as any).counterDurationSec
        ? Math.max(1, Math.round((rawElement as any).counterDurationSec * fps))
        : Math.max(1, Math.round(element.durationInFrames * 0.55));
      const rawCounterProgress = interpolate(localFrame - delayFrames, [0, countDurFrames], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      const counterProgress = evaluateEasing((rawElement as any).counterEasing || 'easeOutCubic', rawCounterProgress);
      const rawVal = startVal + counterProgress * (endVal - startVal);
      const currentVal = decimals > 0 ? rawVal.toFixed(decimals) : Math.round(rawVal);
      const prefix = rawElement.prefix ?? rawElement.counterPrefix ?? '';
      const suffix = rawElement.suffix ?? rawElement.counterSuffix ?? '';
      return (
        <div style={{ ...mergedStyle, direction: 'ltr' }}>
          <span>
            {prefix}
            {currentVal}
            {suffix}
          </span>
        </div>
      );
    }

    case 'progress_bar':
    case 'progressBar': {
      const targetPercent = Math.max(0, Math.min(100, rawElement.progressValue ?? rawElement.progressPercent ?? 100));
      const delayFrames = Math.round(((rawElement as any).progressDelaySec || 0) * fps);
      const fillDurFrames = (rawElement as any).progressDurationSec
        ? Math.max(1, Math.round((rawElement as any).progressDurationSec * fps))
        : Math.max(1, Math.round(element.durationInFrames * 0.6));
      const rawFillProgress = interpolate(localFrame - delayFrames, [0, fillDurFrames], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      const fillProgress = evaluateEasing((rawElement as any).progressEasing || 'easeOutCubic', rawFillProgress);
      return (
        <div style={mergedStyle}>
          <div
            style={{
              height: '100%',
              width: `${fillProgress * targetPercent}%`,
              backgroundColor: rawElement.fillColor || rawElement.textColor || '#00B4D8',
              borderRadius: mergedStyle.borderRadius,
            }}
          />
        </div>
      );
    }

    case 'procedural_fx': {
      return (
        <div
          style={{
            ...mergedStyle,
            pointerEvents: 'none',
          }}
        >
          <ProceduralMotionLayerView
            fxKind={rawElement.fxKind || 'particle_field'}
            fxConfig={rawElement.fxConfig}
            width={Math.max(1, currentWidth)}
            height={Math.max(1, currentHeight)}
            localFrame={localFrame}
            totalFrames={element.durationInFrames}
            fps={fps}
            sceneTimeSec={sceneTimeSec}
            primaryColor={rawElement.fxConfig?.primaryColor || rawElement.fillColor || rawElement.color}
            secondaryColor={rawElement.fxConfig?.secondaryColor || rawElement.strokeColor}
            accentColor={rawElement.fxConfig?.accentColor || rawElement.highlightColor}
          />
        </div>
      );
    }

    case 'card':
    case 'shape':
    case 'container':
    case 'badge':
    case 'divider':
    case 'text':
    default: {
      const highlightWords = rawElement.highlightWords;
      const highlightBg = rawElement.highlightColor;
      const displayedText =
        typewriterOverrideText !== null ? typewriterOverrideText : rawText;
      let renderedText: React.ReactNode = displayedText;

      if (displayedText && typewriterOverrideText === null && Array.isArray(highlightWords) && highlightWords.length > 0 && highlightBg) {
        const escaped = highlightWords.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        if (escaped.length > 0) {
          const pattern = new RegExp(`(${escaped.join('|')})`, 'gi');
          const parts = displayedText.split(pattern);
          renderedText = parts.map((part, idx) => {
            const isMatch = escaped.some((w) => new RegExp(`^${w}$`, 'i').test(part));
            if (isMatch) {
              return (
                <span
                  key={idx}
                  style={{
                    color: highlightBg,
                    borderBottom: `3px solid ${highlightBg}`,
                    paddingBottom: '2px',
                  }}
                >
                  {part}
                </span>
              );
            }
            return <React.Fragment key={idx}>{part}</React.Fragment>;
          });
        }
      }

      return (
        <div
          style={{
            ...mergedStyle,
            direction: isArabic ? 'rtl' : 'ltr',
          }}
        >
          {displayedText || showTypewriterCursor ? (
            <span style={{ width: rawElement.type === 'badge' ? 'auto' : '100%', display: 'inline-block' }}>
              {renderedText}
              {showTypewriterCursor ? (
                <span style={{ opacity: 0.9, marginLeft: '2px' }}>▌</span>
              ) : null}
            </span>
          ) : null}
        </div>
      );
    }
  }
};
