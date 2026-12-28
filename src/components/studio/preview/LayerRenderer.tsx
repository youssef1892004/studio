'use client';

import React from 'react';
import { CanonicalLayer, EvaluatedVisualLayer, evaluateLayerAnimation } from '@/lib/composition';
import { evaluateLayerTransition } from '@/lib/composition/transition-evaluator';
import { evaluateCameraRigAtTime } from '@/lib/motion-graphics/evaluator';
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

  // Transitions: Unified deterministic evaluation (100% Preview <-> Export parity)
  const isMotionScene = Boolean(layer.motionGraphics || (layer as any).remotionScene);
  const compFps = 30;
  const localTimeSec = evaluated.localTimeSeconds ?? evaluated.localFrame / compFps;
  const transWidth = isMotionScene ? compositionWidth : tf.width;
  const transHeight = isMotionScene ? compositionHeight : tf.height;

  const evalTrans = evaluateLayerTransition({
    layer,
    localFrame: evaluated.localFrame,
    localTimeSeconds: localTimeSec,
    fps: compFps,
    width: transWidth,
    height: transHeight,
  });

  const inTransition = evalTrans.active;
  const p = evalTrans.progress;
  const currentPresetId = evalTrans.presetId;
  const effectiveZIndex = layer.zIndex + evalTrans.zIndexDelta;

  let clipPath: string | undefined = undefined;
  let maskImage: string | undefined = undefined;
  let customFilter: string | undefined = undefined;
  let flashOverlay: { color: string; opacity: number; mixBlendMode?: 'normal' | 'screen' | 'lighten' } | null = null;

  if (evalTrans.active) {
    animatedOpacity *= evalTrans.opacityMultiplier;
    animTranslateX += evalTrans.translateX;
    animTranslateY += evalTrans.translateY;
    animScale *= evalTrans.scaleMultiplier;
    animSkewX += evalTrans.skewXDeg;
    if (evalTrans.filterCss) customFilter = evalTrans.filterCss;
    if (evalTrans.flashOverlay) flashOverlay = evalTrans.flashOverlay;
    if (evalTrans.rgbSplitOffsetPx && evalTrans.rgbSplitOffsetPx >= 1) {
      customFilter = `url(#rgb-split-filter-${layer.id})`;
    }
    if (evalTrans.clip) {
      const c = evalTrans.clip;
      switch (c.kind) {
        case 'rect': {
          const tPct = ((c.insetTop ?? 0) * 100).toFixed(2);
          const rPct = ((c.insetRight ?? 0) * 100).toFixed(2);
          const bPct = ((c.insetBottom ?? 0) * 100).toFixed(2);
          const lPct = ((c.insetLeft ?? 0) * 100).toFixed(2);
          clipPath = `inset(${tPct}% ${rPct}% ${bPct}% ${lPct}%)`;
          break;
        }
        case 'circle': {
          const dir = c.direction || 'center';
          const centerPos =
            dir === 'left'
              ? '0% 50%'
              : dir === 'right'
                ? '100% 50%'
                : dir === 'up'
                  ? '50% 0%'
                  : dir === 'down'
                    ? '50% 100%'
                    : '50% 50%';
          clipPath = `circle(${(c.progress * 150).toFixed(1)}% at ${centerPos})`;
          break;
        }
        case 'diagonal': {
          const diagPos = (c.progress * 140 - 20).toFixed(1);
          const diagEnd = (Number(diagPos) + 0.5).toFixed(1);
          maskImage = `linear-gradient(135deg, #000 0%, #000 ${diagPos}%, transparent ${diagEnd}%, transparent 100%)`;
          break;
        }
        case 'diamond': {
          const d = (c.progress * 120).toFixed(1);
          clipPath = `polygon(50% ${(50 - Number(d)).toFixed(1)}%, ${(50 + Number(d)).toFixed(1)}% 50%, 50% ${(50 + Number(d)).toFixed(1)}%, ${(50 - Number(d)).toFixed(1)}% 50%)`;
          break;
        }
        case 'radial_sector':
          clipPath = computeRadialSectorPolygon(c.progress);
          break;
        case 'soft_mask_right': {
          const featherW = 18;
          const softStart = (c.progress * (100 + featherW * 2) - featherW * 2).toFixed(1);
          const softEnd = (Number(softStart) + featherW).toFixed(1);
          maskImage = `linear-gradient(to right, #000 0%, #000 ${softStart}%, transparent ${softEnd}%, transparent 100%)`;
          break;
        }
        case 'pixel_dissolve': {
          const maskUrl = getPixelDissolveMaskUrl(transWidth, transHeight, c.pixelSize || 24, c.progress);
          if (maskUrl) maskImage = `url(${maskUrl})`;
          break;
        }
      }
    }
  }

  // Optional Scene Camera Rig for extracted base video/image layers (multi-plane parallax parity with Canvas overlays)
  let cameraCssTransform: string | undefined;
  let cameraOriginCss: string | undefined;
  if (
    !isMotionScene &&
    (layer.type === 'video' || layer.type === 'image') &&
    layer.cameraRig &&
    layer.cameraRig.enabled !== false
  ) {
    const totalDurationSec = Math.max(0.1, (layer.durationFrames || compFps) / compFps);
    const cam = evaluateCameraRigAtTime(layer.cameraRig, localTimeSec, totalDurationSec, compFps);
    const depthWeight = 0.85;
    const effectiveDepth = layer.cameraRig.parallaxByLayer === false ? 1 : depthWeight;
    const overscanBase = 1.14;
    const planeScale = overscanBase * (1 + (cam.scale - 1) * effectiveDepth);
    const txPx = (cam.txPercent / 100) * compositionWidth * effectiveDepth + cam.jitterX * effectiveDepth;
    const tyPx = (cam.tyPercent / 100) * compositionHeight * effectiveDepth + cam.jitterY * effectiveDepth;
    const rotDeg = cam.rotateDeg * Math.min(1.2, effectiveDepth);
    cameraOriginCss = `${cam.originXPercent}% ${cam.originYPercent}%`;
    cameraCssTransform = `translate(${txPx.toFixed(2)}px, ${tyPx.toFixed(2)}px) rotate(${rotDeg.toFixed(3)}deg) scale(${planeScale.toFixed(5)})`;
  }

  const anchorXPercent = tf.anchorX * 100;
  const anchorYPercent = tf.anchorY * 100;
  const transformString = `translate(-${anchorXPercent}%, -${anchorYPercent}%) translate(${animTranslateX}px, ${animTranslateY}px) scale(${tf.scaleX * animScale}, ${tf.scaleY * animScale}) rotate(${tf.rotation}deg)${animSkewX ? ` skewX(${animSkewX.toFixed(1)}deg)` : ''}`;
  const hasMotionSceneTransform =
    Math.abs(animTranslateX) > 0.01 ||
    Math.abs(animTranslateY) > 0.01 ||
    Math.abs(animScale - 1) > 0.0001 ||
    Math.abs(animSkewX) > 0.01;
  const motionSceneTransform = hasMotionSceneTransform
    ? `translate(${animTranslateX}px, ${animTranslateY}px) scale(${animScale})${animSkewX ? ` skewX(${animSkewX.toFixed(1)}deg)` : ''}`
    : 'none';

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

  // Programmatic Motion Graphics / Remotion scenes span canonical composition at (0, 0)
  // AND now honor transition transforms, clips, masks, and filters identically to WebGPUCompositor
  const containerStyle: React.CSSProperties = isMotionScene ? {
    position: 'absolute',
    left: 0,
    top: 0,
    width: `${compositionWidth}px`,
    height: `${compositionHeight}px`,
    transform: motionSceneTransform,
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
    overflow: cameraCssTransform ? 'hidden' : undefined,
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
  const rgbOffset = evalTrans.rgbSplitOffsetPx || 0;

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
        cameraCssTransform ? (
          <div
            className="w-full h-full"
            style={{
              transform: cameraCssTransform,
              transformOrigin: cameraOriginCss || '50% 50%',
              willChange: 'transform',
            }}
          >
            <VideoLayerRenderer
              layer={layer}
              evaluated={evaluated}
              isPlaying={isPlaying}
              playbackRate={playbackRate}
              videoPool={videoPool}
            />
          </div>
        ) : (
          <VideoLayerRenderer
            layer={layer}
            evaluated={evaluated}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            videoPool={videoPool}
          />
        )
      ) : null}

      {/* 4. Image Layers */}
      {layer.type === 'image' && (
        cameraCssTransform ? (
          <div
            className="w-full h-full"
            style={{
              transform: cameraCssTransform,
              transformOrigin: cameraOriginCss || '50% 50%',
              willChange: 'transform',
            }}
          >
            <ImageLayerRenderer
              layer={layer}
              evaluated={evaluated}
            />
          </div>
        ) : (
          <ImageLayerRenderer
            layer={layer}
            evaluated={evaluated}
          />
        )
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
