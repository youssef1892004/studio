'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { CanonicalTransform } from '@/lib/composition/types';
import { AdaptiveViewportState } from '@/lib/composition/adaptive-viewport';
import { HandleType } from './PreviewTransformHandles';
import { PreviewCoordinateMapper } from './preview-coordinate-mapper';

export interface UsePreviewInteractionOptions {
  readonly selectedTransform?: CanonicalTransform;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
  readonly viewportState: AdaptiveViewportState;
  readonly onTransformCommit?: (committedTransform: any) => void;
  readonly onTransformChange?: (transientTransform: any) => void;
}

export interface InteractionSession {
  readonly handle: HandleType;
  readonly startPointer: { readonly x: number; readonly y: number };
  readonly startTransform: CanonicalTransform;
  readonly centerPointViewport: { readonly x: number; readonly y: number };
}

export function usePreviewInteraction({
  selectedTransform,
  compositionWidth,
  compositionHeight,
  viewportState,
  onTransformCommit,
  onTransformChange,
}: UsePreviewInteractionOptions) {
  const [activeSession, setActiveSession] = useState<InteractionSession | null>(null);
  const sessionRef = useRef<InteractionSession | null>(null);
  const currentTransformRef = useRef<any>(null);

  const startInteraction = useCallback(
    (e: React.PointerEvent, handle: HandleType) => {
      if (!selectedTransform) return;
      e.stopPropagation();

      const startPointer = { x: e.clientX, y: e.clientY };

      const centerComp = {
        x: selectedTransform.x,
        y: selectedTransform.y,
      };
      const centerViewport = PreviewCoordinateMapper.compositionToViewport(centerComp, viewportState);

      const session: InteractionSession = {
        handle,
        startPointer,
        startTransform: { ...selectedTransform },
        centerPointViewport: centerViewport,
      };

      sessionRef.current = session;
      setActiveSession(session);

      // Capture pointer on target element
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [selectedTransform, viewportState]
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const session = sessionRef.current;
      if (!session) return;

      const viewportDelta = {
        x: e.clientX - session.startPointer.x,
        y: e.clientY - session.startPointer.y,
      };

      const { handle, startTransform, centerPointViewport } = session;

      if (handle === 'drag') {
        const deltaResult = PreviewCoordinateMapper.mapPointerDelta(
          viewportDelta,
          startTransform,
          { width: compositionWidth, height: compositionHeight },
          viewportState
        );

        const updatedLegacy = {
          x: deltaResult.legacyPercentX,
          y: deltaResult.legacyPercentY,
          scale: startTransform.scaleX,
          rotation: startTransform.rotation,
          fit: startTransform.fit,
        };

        currentTransformRef.current = updatedLegacy;
        onTransformChange?.(updatedLegacy);
      } else if (handle === 'rotate') {
        // Calculate angle from center pivot in viewport
        const initialAngle = Math.atan2(
          session.startPointer.y - centerPointViewport.y,
          session.startPointer.x - centerPointViewport.x
        );
        const currentAngle = Math.atan2(
          e.clientY - centerPointViewport.y,
          e.clientX - centerPointViewport.x
        );
        const deltaDeg = ((currentAngle - initialAngle) * 180) / Math.PI;
        let newRot = Math.round((startTransform.rotation + deltaDeg) % 360);
        if (newRot < 0) newRot += 360;

        const legacyX = Number(((startTransform.x / compositionWidth) * 100).toFixed(4));
        const legacyY = Number(((startTransform.y / compositionHeight) * 100).toFixed(4));

        const updatedLegacy = {
          x: legacyX,
          y: legacyY,
          scale: startTransform.scaleX,
          rotation: newRot,
          fit: startTransform.fit,
        };

        currentTransformRef.current = updatedLegacy;
        onTransformChange?.(updatedLegacy);
      } else {
        // Resize handles (corner / edge)
        const scaleFactor = viewportState.effectiveScale;
        const compDx = viewportDelta.x / scaleFactor;
        const compDy = viewportDelta.y / scaleFactor;

        let scaleMultiplier = 1.0;
        if (handle === 'br' || handle === 'r') {
          scaleMultiplier = Math.max(0.1, (startTransform.width * startTransform.scaleX + compDx) / (startTransform.width * startTransform.scaleX));
        } else if (handle === 'tl' || handle === 'l') {
          scaleMultiplier = Math.max(0.1, (startTransform.width * startTransform.scaleX - compDx) / (startTransform.width * startTransform.scaleX));
        } else if (handle === 'b' || handle === 'tr') {
          scaleMultiplier = Math.max(0.1, (startTransform.height * startTransform.scaleY + compDy) / (startTransform.height * startTransform.scaleY));
        }

        const newScale = Number((startTransform.scaleX * scaleMultiplier).toFixed(3));
        const legacyX = Number(((startTransform.x / compositionWidth) * 100).toFixed(4));
        const legacyY = Number(((startTransform.y / compositionHeight) * 100).toFixed(4));

        const updatedLegacy = {
          x: legacyX,
          y: legacyY,
          scale: newScale,
          rotation: startTransform.rotation,
          fit: startTransform.fit,
        };

        currentTransformRef.current = updatedLegacy;
        onTransformChange?.(updatedLegacy);
      }
    };

    const handlePointerUp = () => {
      if (sessionRef.current && currentTransformRef.current) {
        // Commit single transaction to Timeline
        onTransformCommit?.(currentTransformRef.current);
      }
      sessionRef.current = null;
      currentTransformRef.current = null;
      setActiveSession(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [compositionWidth, compositionHeight, viewportState, onTransformChange, onTransformCommit]);

  return {
    isInteracting: activeSession !== null,
    startInteraction,
  };
}
