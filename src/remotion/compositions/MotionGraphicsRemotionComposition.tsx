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

  const { elements = [], background = '#0B0F19', config } = effectiveProps;
  const fps = config?.fps || 30;
  const width = config?.width || 1920;
  const height = config?.height || 1080;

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
      {elements.map((el) => (
        <MotionGraphicsElementView
          key={el.id}
          element={el}
          currentFrame={frame}
          fps={fps}
        />
      ))}
    </AbsoluteFill>
  );
};
