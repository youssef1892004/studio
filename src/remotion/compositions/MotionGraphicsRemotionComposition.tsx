/**
 * Muejam Studio — Remotion Composition (Phase 1 POC)
 *
 * Core Remotion Composition for MotionGraphicsDocument.
 * Executes the entire document frame-by-frame with full visual fidelity using official Remotion hooks.
 */

import React from 'react';
import { useCurrentFrame, AbsoluteFill } from 'remotion';
import { RemotionMotionGraphicsProps } from '../types';
import { MotionGraphicsElementView } from '../components/MotionGraphicsElementView';
import {
  CinematicCameraRig,
  evaluateCameraRigAtFrame,
  getLayerDepthWeight,
} from '../motion/cameraAndKeyframeEvaluator';

export type MotionGraphicsRemotionCompositionProps = RemotionMotionGraphicsProps & {
  props?: RemotionMotionGraphicsProps;
};

export const MotionGraphicsRemotionComposition: React.FC<MotionGraphicsRemotionCompositionProps> = (rawProps) => {
  // Support both direct inputProps={remotionProps} and nested inputProps={{ props: remotionProps }}
  const effectiveProps: RemotionMotionGraphicsProps = (rawProps as any)?.props || rawProps;

  // Use official Remotion current frame hook
  let frame = 0;
  try {
    frame = useCurrentFrame();
  } catch {
    frame = 0;
  }

  const { elements = [], background = '#0B0F19', config, metadata, document } = effectiveProps;
  const fps = config?.fps || 30;
  const width = config?.width || 1920;
  const height = config?.height || 1080;
  const docWidth = document?.width || width;
  const docHeight = document?.height || height;
  const stageScaleX = width / Math.max(1, docWidth);
  const stageScaleY = height / Math.max(1, docHeight);
  const needsStageScale = Math.abs(stageScaleX - 1) > 0.005 || Math.abs(stageScaleY - 1) > 0.005;
  const durationInFrames = config?.durationInFrames || Math.max(1, Math.round((document?.duration || 5) * fps));

  const cameraRig: CinematicCameraRig | undefined =
    (metadata?.cameraRig as CinematicCameraRig | undefined) ||
    (document?.metadata?.cameraRig as CinematicCameraRig | undefined);
  const cam = evaluateCameraRigAtFrame(cameraRig, frame, durationInFrames, fps);
  const hasCameraMotion = Boolean(cameraRig && cameraRig.enabled !== false);

  const stageChildren = elements.map((el) => {
    if (!hasCameraMotion) {
      return (
        <MotionGraphicsElementView
          key={el.id}
          element={el}
          currentFrame={frame}
          fps={fps}
        />
      );
    }

    const rawAny = el.rawElement as any;
    const depthWeight = getLayerDepthWeight(
      el.zIndex,
      rawAny.role,
      el.rawElement.groupId,
      rawAny.depthFactor
    );

    if (depthWeight === 0) {
      return (
        <MotionGraphicsElementView
          key={el.id}
          element={el}
          currentFrame={frame}
          fps={fps}
        />
      );
    }

    const effectiveDepth = cameraRig?.parallaxByLayer === false ? 1 : depthWeight;
    const isBackgroundPlate = el.zIndex <= 2 && (el.type === 'image' || el.type === 'video');
    // Generous overscan bleed keeps edges sealed during lateral tracking pans & 3D perspective tilt
    const overscanBase = isBackgroundPlate ? 1.14 : 1.0;
    const planeScale = overscanBase * (1 + (cam.scale - 1) * effectiveDepth);
    const txPx = (cam.txPercent / 100) * docWidth * effectiveDepth + cam.jitterX * effectiveDepth;
    const tyPx = (cam.tyPercent / 100) * docHeight * effectiveDepth + cam.jitterY * effectiveDepth;
    const rotDeg = cam.rotateDeg * Math.min(1.2, effectiveDepth);
    const rotXDeg = cam.rotateXDeg * Math.min(1.15, effectiveDepth);
    const rotYDeg = cam.rotateYDeg * Math.min(1.15, effectiveDepth);
    const perspectivePart =
      Math.abs(rotXDeg) > 0.01 || Math.abs(rotYDeg) > 0.01
        ? `perspective(${Math.round(cam.perspectivePx)}px) rotateX(${rotXDeg.toFixed(3)}deg) rotateY(${rotYDeg.toFixed(3)}deg) `
        : '';
    const rotatePart = Math.abs(rotDeg) > 0.01 ? ` rotate(${rotDeg.toFixed(3)}deg)` : '';
    const elMixBlend =
      ((rawAny.mixBlendMode || el.style?.mixBlendMode) as React.CSSProperties['mixBlendMode']) ||
      undefined;
    const childElement = elMixBlend
      ? { ...el, style: { ...el.style, mixBlendMode: undefined } }
      : el;

    return (
      <div
        key={el.id}
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: el.zIndex,
          pointerEvents: 'none',
          mixBlendMode: elMixBlend,
          transform: `${perspectivePart}translate3d(${txPx.toFixed(2)}px, ${tyPx.toFixed(2)}px, 0) scale(${planeScale.toFixed(4)})${rotatePart}`,
          transformOrigin: `${cam.originXPercent}% ${cam.originYPercent}%`,
        }}
      >
        <MotionGraphicsElementView
          element={childElement}
          currentFrame={frame}
          fps={fps}
        />
      </div>
    );
  });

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
        direction: 'ltr',
      }}
    >
      {needsStageScale ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: `${docWidth}px`,
            height: `${docHeight}px`,
            transform: `scale(${stageScaleX.toFixed(6)}, ${stageScaleY.toFixed(6)})`,
            transformOrigin: 'top left',
          }}
        >
          {stageChildren}
        </div>
      ) : (
        stageChildren
      )}
    </AbsoluteFill>
  );
};
