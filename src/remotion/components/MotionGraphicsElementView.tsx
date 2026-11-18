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

  // Check element visibility window
  if (currentFrame < startFrame || currentFrame > endFrame) {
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
        const p = interpolate(currentFrame, [tfStartFrame, tfEndFrame], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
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
  let computedOpacity = element.opacity;
  let transform = '';
  let transformOrigin = 'center center';

  const anim = rawElement.animation;

  // 2A. Entrance Animation
  if (anim?.entrance) {
    const entDurationFrames = Math.max(1, Math.round((anim.entrance.duration || 0.5) * fps));
    const entStartFrame = Math.round((anim.entrance.startTime || 0) * fps);
    const entEndFrame = entStartFrame + entDurationFrames;

    if (localFrame < entEndFrame) {
      const progress = interpolate(localFrame, [entStartFrame, entEndFrame], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });

      switch (anim.entrance.type) {
        case 'fade':
        case 'fade_in':
        case 'text_highlight_sweep':
          computedOpacity *= progress;
          break;
        case 'slideUp':
        case 'slide_in_up':
          computedOpacity *= progress;
          const translateY = (1 - progress) * 60;
          transform += ` translateY(${translateY}px)`;
          break;
        case 'slideDown':
        case 'slide_in_down':
          computedOpacity *= progress;
          transform += ` translateY(${-(1 - progress) * 60}px)`;
          break;
        case 'pop':
        case 'pop_in':
        case 'scale_up':
        case 'bounce_in':
        case 'overshoot_in':
          computedOpacity *= progress;
          const scale = 0.5 + progress * 0.5;
          transform += ` scale(${scale})`;
          break;
        case 'slideRight':
        case 'slide_in_right':
          computedOpacity *= progress;
          transform += ` translateX(${-(1 - progress) * 80}px)`;
          break;
        case 'slideLeft':
        case 'slide_in_left':
          computedOpacity *= progress;
          transform += ` translateX(${(1 - progress) * 80}px)`;
          break;
        case 'divider_draw':
        case 'wipe_reveal_left':
        case 'scaleX':
        case 'scalex':
          computedOpacity *= progress;
          transformOrigin = 'left center';
          transform += ` scaleX(${progress})`;
          break;
        case 'wipe_reveal_right':
          computedOpacity *= progress;
          transformOrigin = 'right center';
          transform += ` scaleX(${progress})`;
          break;
        case 'wipe_reveal_down':
        case 'scaleY':
        case 'scaley':
          computedOpacity *= progress;
          transformOrigin = 'center top';
          transform += ` scaleY(${progress})`;
          break;
        case 'wipe_reveal_up':
          computedOpacity *= progress;
          transformOrigin = 'center bottom';
          transform += ` scaleY(${progress})`;
          break;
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
      const exitProgress = interpolate(localFrame, [exitStartFrame, exitEndFrame], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });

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
        case 'pop_out':
          computedOpacity *= (1 - exitProgress);
          const sc = 1 - exitProgress * 0.5;
          transform += ` scale(${sc})`;
          break;
      }
    }
  }

  // 2C. Continuous Animation (Float, Pulse, Pan/Zoom)
  if (anim?.continuous) {
    const durationFrames = Math.max(1, Math.round((anim.continuous.duration || 3.0) * fps));
    const cycle = (localFrame % durationFrames) / durationFrames;

    if (anim.continuous.type === 'float') {
      const floatY = Math.sin(cycle * Math.PI * 2) * (anim.continuous.intensity || 6);
      transform += ` translateY(${floatY}px)`;
    } else if (anim.continuous.type === 'pulse') {
      const pulseScale = 1 + Math.sin(cycle * Math.PI * 2) * 0.03 * (anim.continuous.intensity || 1);
      transform += ` scale(${pulseScale})`;
    }
  }

  // 2D. Pan & Zoom
  if (rawElement.panZoom) {
    const pzStart = rawElement.panZoom.startScale || 1.0;
    const pzEnd = rawElement.panZoom.endScale || 1.0;
    const pzProgress = interpolate(localFrame, [0, element.durationInFrames], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const pzScale = pzStart + pzProgress * (pzEnd - pzStart);
    transform += ` scale(${pzScale})`;
  }

  // 2E. Base element rotation / scale overrides
  if (rawElement.rotation !== undefined && rawElement.rotation !== 0) {
    transform += ` rotate(${rawElement.rotation}deg)`;
  }
  if (rawElement.scale !== undefined && rawElement.scale !== 1) {
    transform += ` scale(${rawElement.scale})`;
  }

  // Combine element styles with dynamic coordinates, transform and opacity
  const mergedStyle: React.CSSProperties = {
    ...style,
    left: `${currentX}px`,
    top: `${currentY}px`,
    width: `${currentWidth}px`,
    height: `${currentHeight}px`,
    borderRadius: currentBorderRadius !== undefined ? `${currentBorderRadius}px` : style.borderRadius,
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
                trimBefore={vidAny.trimBefore ?? vidAny.mediaStartOffset ?? 0}
                playbackRate={vidAny.playbackRate ?? 1.0}
                muted={vidAny.muted ?? true}
                volume={vidAny.volume ?? 0}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: (rawElement.mediaFit as any) || 'cover',
                  borderRadius: mergedStyle.borderRadius,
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
      const counterProgress = interpolate(localFrame, [0, Math.max(1, element.durationInFrames * 0.55)], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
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
      const fillProgress = interpolate(localFrame, [0, Math.max(1, element.durationInFrames * 0.6)], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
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

    case 'card':
    case 'shape':
    case 'container':
    case 'badge':
    case 'divider':
    case 'text':
    default: {
      const highlightWords = rawElement.highlightWords;
      const highlightBg = rawElement.highlightColor;
      let renderedText: React.ReactNode = rawText;

      if (rawText && Array.isArray(highlightWords) && highlightWords.length > 0 && highlightBg) {
        const escaped = highlightWords.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        if (escaped.length > 0) {
          const pattern = new RegExp(`(${escaped.join('|')})`, 'gi');
          const parts = rawText.split(pattern);
          renderedText = parts.map((part, idx) => {
            const isMatch = escaped.some((w) => new RegExp(`^${w}$`, 'i').test(part));
            if (isMatch) {
              return (
                <span
                  key={idx}
                  style={{
                    backgroundColor: highlightBg,
                    padding: '2px 10px',
                    borderRadius: '8px',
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
          {rawText ? (
            <span style={{ width: rawElement.type === 'badge' ? 'auto' : '100%', display: 'inline-block' }}>
              {renderedText}
            </span>
          ) : null}
        </div>
      );
    }
  }
};
