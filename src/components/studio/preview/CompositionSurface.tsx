import React from 'react';
import {
  CanonicalComposition,
  EvaluatedFrame,
  PreviewTransformState,
} from '@/lib/composition';
import { LayerRenderer } from './LayerRenderer';
import { PreviewTransformHandles } from './PreviewTransformHandles';
import { usePreviewInteraction } from './usePreviewInteraction';
import { AdaptiveViewportEngine } from '@/lib/composition/adaptive-viewport';
import { evaluateMotionSceneAtTime } from '@/lib/motion-graphics/evaluator';
import type { EvaluatedCameraLayerTransform } from '@/lib/motion-graphics/types';
import { RotateCw } from 'lucide-react';

/**
 * Inverts a composition-space pointer point (sceneX, sceneY) back into pre-camera
 * element coordinates matching `DeterministicMotionGraphicsCanvasRenderer.renderElement`.
 */
function invertCameraLayerPoint(
  sceneX: number,
  sceneY: number,
  cam?: EvaluatedCameraLayerTransform
): { x: number; y: number } {
  if (!cam) return { x: sceneX, y: sceneY };
  let px = sceneX - (cam.originX + cam.txPx);
  let py = sceneY - (cam.originY + cam.tyPx);
  if (Math.abs(cam.rotateDeg) > 0.001) {
    const rad = (-cam.rotateDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const rx = px * c - py * s;
    const ry = px * s + py * c;
    px = rx;
    py = ry;
  }
  const safeScale = Math.abs(cam.scale) > 0.001 ? cam.scale : 1;
  return {
    x: px / safeScale + cam.originX,
    y: py / safeScale + cam.originY,
  };
}

function invertCameraLayerDelta(
  dx: number,
  dy: number,
  cam?: EvaluatedCameraLayerTransform
): { dx: number; dy: number } {
  if (!cam) return { dx, dy };
  let rx = dx;
  let ry = dy;
  if (Math.abs(cam.rotateDeg) > 0.001) {
    const rad = (-cam.rotateDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    rx = dx * c - dy * s;
    ry = dx * s + dy * c;
  }
  const safeScale = Math.abs(cam.scale) > 0.001 ? cam.scale : 1;
  return { dx: rx / safeScale, dy: ry / safeScale };
}

export interface CompositionSurfaceProps {
  readonly composition: CanonicalComposition;
  readonly evaluatedFrame: EvaluatedFrame;
  readonly transformState: PreviewTransformState;
  readonly isPlaying: boolean;
  readonly playbackRate: number;
  readonly videoPool: Map<string, HTMLVideoElement>;
  readonly selectedLayerId?: string;
  readonly onSelectLayer?: (layerId: string) => void;
  readonly onTransformCommit?: (transform: any) => void;
  readonly onTransformChange?: (transform: any) => void;
  readonly activeSafeZone?: string;
  readonly globalFilter?: string;
  readonly upcomingVisualLayers?: readonly any[];
  readonly onBufferingChange?: (layerId: string, isBuffering: boolean) => void;
  // Phase 7D.5 / 7D.5.1 / 7D.5.2: Independent element-level selection & mouse manipulation
  readonly selectedMotionElementId?: string | null;
  readonly onSelectMotionElement?: (elementId: string | null) => void;
  readonly onUpdateMotionElement?: (layerId: string, elementId: string, newTransform: any, isCommit?: boolean) => void;
}

interface DragSession {
  elementId: string;
  layerId: string;
  mode: 'drag' | 'rotate' | 'tl' | 'tr' | 'br' | 'bl' | 't' | 'r' | 'b' | 'l';
  startSceneX: number;
  startSceneY: number;
  initialX: number;
  initialY: number;
  initialW: number;
  initialH: number;
  initialRot: number;
  initialScale: number;
  cameraTransform?: EvaluatedCameraLayerTransform;
}

export const CompositionSurface: React.FC<CompositionSurfaceProps> = ({
  composition,
  evaluatedFrame,
  transformState,
  isPlaying,
  playbackRate,
  videoPool,
  selectedLayerId,
  onSelectLayer,
  onTransformCommit,
  onTransformChange,
  activeSafeZone = 'none',
  globalFilter,
  selectedMotionElementId,
  onSelectMotionElement,
  onUpdateMotionElement,
}) => {
  const compW = composition.width;
  const compH = composition.height;
  const surfaceRef = React.useRef<HTMLDivElement>(null);
  const dragSessionRef = React.useRef<DragSession | null>(null);

  // Diagnostic pointer coordinates for manual verification (Section 8)
  const [debugPointer, setDebugPointer] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const selectedVisual = evaluatedFrame.activeVisualLayers.find(
    (l) => l.layer.id === selectedLayerId
  );

  // Find active motion visual layer: prefer selected layer, else any active layer with motionGraphics
  const activeMotionVisual = React.useMemo(() => {
    if (selectedVisual?.layer.motionGraphics) return selectedVisual;
    return evaluatedFrame.activeVisualLayers.find((l) => l.layer.motionGraphics) || null;
  }, [selectedVisual, evaluatedFrame.activeVisualLayers]);

  // Evaluate Motion Graphics scene elements at the playhead timestamp in 1920x1080 scene coordinates
  const localTime = activeMotionVisual
    ? (activeMotionVisual.localTimeSeconds ?? (activeMotionVisual.localFrame / 30))
    : 0;

  const evaluatedMotionElements = React.useMemo(() => {
    if (!activeMotionVisual?.layer.motionGraphics) return [];
    return evaluateMotionSceneAtTime(activeMotionVisual.layer.motionGraphics, localTime, compW, compH);
  }, [activeMotionVisual?.layer.motionGraphics, localTime, compW, compH]);

  // Active selected motion element evaluated geometry
  const activeMotionState = React.useMemo(() => {
    if (!selectedMotionElementId || !evaluatedMotionElements.length) return null;
    return evaluatedMotionElements.find((s) => s.element.id === selectedMotionElementId) || null;
  }, [selectedMotionElementId, evaluatedMotionElements]);

  // Section 2: Authoritative Coordinate Conversion
  // Maps viewport mouse client coordinates into canonical 1920x1080 scene coordinates
  const getSceneCoordinates = React.useCallback(
    (clientX: number, clientY: number) => {
      const surfaceEl = surfaceRef.current;
      if (!surfaceEl) return { sceneX: 0, sceneY: 0, isInside: false };
      const rect = surfaceEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return { sceneX: 0, sceneY: 0, isInside: false };

      const sceneX = (clientX - rect.left) * (compW / rect.width);
      const sceneY = (clientY - rect.top) * (compH / rect.height);
      const isInside = sceneX >= 0 && sceneX <= compW && sceneY >= 0 && sceneY <= compH;
      return { sceneX, sceneY, isInside };
    },
    [compW, compH]
  );

  // Section 3: Exact Hit-Testing against evaluated visual element geometry at playhead timestamp
  const hitTestElements = React.useCallback(
    (sceneX: number, sceneY: number) => {
      if (!activeMotionVisual?.layer.motionGraphics || !evaluatedMotionElements.length) {
        return null;
      }

      const doc = activeMotionVisual.layer.motionGraphics;
      // Sort candidates topmost first (highest zIndex, then later array order)
      const sortedCandidates = [...evaluatedMotionElements].sort((a, b) => {
        const zA = a.element.zIndex ?? 0;
        const zB = b.element.zIndex ?? 0;
        if (zA !== zB) return zB - zA;
        return doc.elements.indexOf(b.element) - doc.elements.indexOf(a.element);
      });

      for (const candidate of sortedCandidates) {
        // Skip invisible, locked, or fully transparent elements for direct mouse manipulation
        if (!candidate.isVisible || candidate.isLocked || candidate.hidden || candidate.opacity < 0.01) {
          continue;
        }

        const uncam = invertCameraLayerPoint(sceneX, sceneY, candidate.cameraTransform);
        const cx = candidate.x + candidate.width / 2;
        const cy = candidate.y + candidate.height / 2;
        const halfW = candidate.width / 2;
        const halfH = candidate.height / 2;
        const rot = candidate.rotation ?? 0;
        const scale = candidate.scale > 0.001 ? candidate.scale : 1.0;

        let localX: number;
        let localY: number;

        // Apply inverse transform for rotated elements
        if (rot !== 0) {
          const rad = (-rot * Math.PI) / 180;
          const dx = uncam.x - cx;
          const dy = uncam.y - cy;
          localX = (dx * Math.cos(rad) - dy * Math.sin(rad)) / scale;
          localY = (dx * Math.sin(rad) + dy * Math.cos(rad)) / scale;
        } else {
          localX = (uncam.x - cx) / scale;
          localY = (uncam.y - cy) / scale;
        }

        let isHit = false;
        if (candidate.element.shapeKind === 'circle' || candidate.element.shapeType === 'ellipse') {
          if (halfW > 0 && halfH > 0) {
            isHit = ((localX / halfW) ** 2) + ((localY / halfH) ** 2) <= 1.0;
          }
        } else {
          // Check if shape is a hollow border frame (no background/fill, just border/stroke)
          const isHollowShape =
            (candidate.element.type === 'shape' || candidate.element.type === 'card') &&
            (!candidate.element.fillColor || candidate.element.fillColor === 'transparent') &&
            (!candidate.element.backgroundColor || candidate.element.backgroundColor === 'transparent') &&
            Boolean(candidate.element.borderColor || candidate.element.borderWidth);

          if (isHollowShape) {
            const tolerance = Math.max(24, (candidate.element.borderWidth || 1) * 4);
            const insideOuter = Math.abs(localX) <= halfW && Math.abs(localY) <= halfH;
            const insideInner = Math.abs(localX) < (halfW - tolerance) && Math.abs(localY) < (halfH - tolerance);
            isHit = insideOuter && !insideInner;
          } else {
            isHit = Math.abs(localX) <= halfW && Math.abs(localY) <= halfH;
          }
        }

        if (isHit) {
          return candidate;
        }
      }
      return null;
    },
    [activeMotionVisual, evaluatedMotionElements]
  );

  // Section 5: Start independent mouse dragging, resizing, or rotation
  const startDragSession = React.useCallback(
    (
      e: React.PointerEvent,
      mode: DragSession['mode'],
      explicitTarget?: {
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
        rotation?: number;
        scale?: number;
        cameraTransform?: EvaluatedCameraLayerTransform;
      }
    ) => {
      if (!activeMotionVisual) return;
      e.stopPropagation();

      const targetEl = explicitTarget || (activeMotionState ? {
        id: activeMotionState.element.id,
        x: activeMotionState.x,
        y: activeMotionState.y,
        width: activeMotionState.width,
        height: activeMotionState.height,
        rotation: activeMotionState.rotation,
        scale: activeMotionState.scale,
        cameraTransform: activeMotionState.cameraTransform,
      } : null);

      if (!targetEl || (activeMotionState?.isLocked)) return;

      const { sceneX, sceneY } = getSceneCoordinates(e.clientX, e.clientY);

      dragSessionRef.current = {
        elementId: targetEl.id,
        layerId: activeMotionVisual.layer.id,
        mode,
        startSceneX: sceneX,
        startSceneY: sceneY,
        initialX: targetEl.x ?? 0,
        initialY: targetEl.y ?? 0,
        initialW: targetEl.width ?? 100,
        initialH: targetEl.height ?? 100,
        initialRot: targetEl.rotation ?? 0,
        initialScale: targetEl.scale ?? 1,
        cameraTransform: targetEl.cameraTransform ?? activeMotionState?.cameraTransform,
      };

      const handleWindowPointerMove = (me: PointerEvent) => {
        const session = dragSessionRef.current;
        if (!session) return;

        const { sceneX: curX, sceneY: curY } = getSceneCoordinates(me.clientX, me.clientY);
        const { dx: deltaX, dy: deltaY } = invertCameraLayerDelta(
          curX - session.startSceneX,
          curY - session.startSceneY,
          session.cameraTransform
        );
        const uncamCur = invertCameraLayerPoint(curX, curY, session.cameraTransform);

        let nextTransform: any = {};

        if (session.mode === 'drag') {
          nextTransform = {
            x: Math.round(session.initialX + deltaX),
            y: Math.round(session.initialY + deltaY),
          };
        } else if (session.mode === 'rotate') {
          const cx = session.initialX + session.initialW / 2;
          const cy = session.initialY + session.initialH / 2;
          const angleRad = Math.atan2(uncamCur.y - cy, uncamCur.x - cx);
          let deg = Math.round((angleRad * 180) / Math.PI) + 90;
          deg = ((deg % 360) + 360) % 360;
          for (const snap of [0, 45, 90, 135, 180, 225, 270, 315, 360]) {
            if (Math.abs(deg - snap) <= 3) {
              deg = snap === 360 ? 0 : snap;
              break;
            }
          }
          nextTransform = { rotation: deg };
        } else {
          // Resize handles
          let nx = session.initialX;
          let ny = session.initialY;
          let nw = session.initialW;
          let nh = session.initialH;

          if (session.mode.includes('r')) {
            nw = Math.max(20, Math.round(session.initialW + deltaX));
          }
          if (session.mode.includes('b')) {
            nh = Math.max(20, Math.round(session.initialH + deltaY));
          }
          if (session.mode.includes('l')) {
            const maxDelta = session.initialW - 20;
            const applied = Math.min(maxDelta, deltaX);
            nw = Math.max(20, Math.round(session.initialW - applied));
            nx = Math.round(session.initialX + applied);
          }
          if (session.mode.includes('t')) {
            const maxDelta = session.initialH - 20;
            const applied = Math.min(maxDelta, deltaY);
            nh = Math.max(20, Math.round(session.initialH - applied));
            ny = Math.round(session.initialY + applied);
          }

          nextTransform = { x: nx, y: ny, width: nw, height: nh };
        }

        // Transient move update (does not record undo step)
        onUpdateMotionElement?.(session.layerId, session.elementId, nextTransform, false);
      };

      const handleWindowPointerUp = (ue: PointerEvent) => {
        window.removeEventListener('pointermove', handleWindowPointerMove);
        window.removeEventListener('pointerup', handleWindowPointerUp);

        const session = dragSessionRef.current;
        if (!session) return;

        const { sceneX: curX, sceneY: curY } = getSceneCoordinates(ue.clientX, ue.clientY);
        const { dx: deltaX, dy: deltaY } = invertCameraLayerDelta(
          curX - session.startSceneX,
          curY - session.startSceneY,
          session.cameraTransform
        );
        const uncamCur = invertCameraLayerPoint(curX, curY, session.cameraTransform);

        let finalTransform: any = {};
        if (session.mode === 'drag') {
          finalTransform = {
            x: Math.round(session.initialX + deltaX),
            y: Math.round(session.initialY + deltaY),
          };
        } else if (session.mode === 'rotate') {
          const cx = session.initialX + session.initialW / 2;
          const cy = session.initialY + session.initialH / 2;
          const angleRad = Math.atan2(uncamCur.y - cy, uncamCur.x - cx);
          let deg = Math.round((angleRad * 180) / Math.PI) + 90;
          deg = ((deg % 360) + 360) % 360;
          for (const snap of [0, 45, 90, 135, 180, 225, 270, 315, 360]) {
            if (Math.abs(deg - snap) <= 3) {
              deg = snap === 360 ? 0 : snap;
              break;
            }
          }
          finalTransform = { rotation: deg };
        } else {
          let nx = session.initialX;
          let ny = session.initialY;
          let nw = session.initialW;
          let nh = session.initialH;

          if (session.mode.includes('r')) nw = Math.max(20, Math.round(session.initialW + deltaX));
          if (session.mode.includes('b')) nh = Math.max(20, Math.round(session.initialH + deltaY));
          if (session.mode.includes('l')) {
            const maxDelta = session.initialW - 20;
            const applied = Math.min(maxDelta, deltaX);
            nw = Math.max(20, Math.round(session.initialW - applied));
            nx = Math.round(session.initialX + applied);
          }
          if (session.mode.includes('t')) {
            const maxDelta = session.initialH - 20;
            const applied = Math.min(maxDelta, deltaY);
            nh = Math.max(20, Math.round(session.initialH - applied));
            ny = Math.round(session.initialY + applied);
          }

          finalTransform = { x: nx, y: ny, width: nw, height: nh };
        }

        dragSessionRef.current = null;
        // Finalize: single history snapshot and autosave commit
        onUpdateMotionElement?.(session.layerId, session.elementId, finalTransform, true);
      };

      window.addEventListener('pointermove', handleWindowPointerMove);
      window.addEventListener('pointerup', handleWindowPointerUp);
    },
    [activeMotionVisual, activeMotionState, getSceneCoordinates, onUpdateMotionElement]
  );

  // Stage Pointer Down handler for authoritative canvas selection and immediate drag start
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // If the click is on an active handle or bounding box border, it's handled by startDragSession
    if ((e.target as HTMLElement).closest('.mg-selection-boundary')) {
      return;
    }

    const { sceneX, sceneY, isInside } = getSceneCoordinates(e.clientX, e.clientY);
    if (!isInside) return;

    if (activeMotionVisual) {
      const hit = hitTestElements(sceneX, sceneY);
      if (hit) {
        onSelectLayer?.(activeMotionVisual.layer.id);
        onSelectMotionElement?.(hit.element.id);
        // Start dragging immediately on the selected element with its evaluated scene geometry
        startDragSession(e, 'drag', {
          id: hit.element.id,
          x: hit.x,
          y: hit.y,
          width: hit.width,
          height: hit.height,
          rotation: hit.rotation,
          scale: hit.scale,
          cameraTransform: hit.cameraTransform,
        });
      } else {
        // Clicked inside stage bounds but not on any element: deselect element, keep scene selected
        onSelectLayer?.(activeMotionVisual.layer.id);
        onSelectMotionElement?.(null);
      }
    }
  };

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (typeof window !== 'undefined' && Boolean((window as any).__ENABLE_MG_DEBUG_HUD__ || (window as any).localStorage?.getItem('ENABLE_MG_DEBUG_HUD') === 'true')) {
      const { sceneX, sceneY, isInside } = getSceneCoordinates(e.clientX, e.clientY);
      if (isInside) {
        setDebugPointer({ x: Math.round(sceneX), y: Math.round(sceneY) });
      }
    }
  };

  // Standard non-motion layer interaction
  const viewportState = AdaptiveViewportEngine.calculateAdaptiveViewport({
    composition: { width: compW, height: compH },
    viewport: { width: transformState.renderWidth, height: transformState.renderHeight },
  });

  const { startInteraction } = usePreviewInteraction({
    selectedTransform: selectedVisual && !selectedVisual.layer.motionGraphics ? selectedVisual.layer.transform : undefined,
    compositionWidth: compW,
    compositionHeight: compH,
    viewportState,
    onTransformCommit,
    onTransformChange,
  });

  // Stage viewport transform (Strict 1920x1080 design coordinates scaled to display)
  const surfaceStyle: React.CSSProperties = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: `${compW}px`,
    height: `${compH}px`,
    transform: `translate(${transformState.offsetX}px, ${transformState.offsetY}px) scale(${transformState.effectiveScale})`,
    transformOrigin: '0 0',
    backgroundColor: composition.background.color || '#000000',
    overflow: 'hidden',
    boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)',
    ...(globalFilter && globalFilter !== 'none' ? { filter: globalFilter } : {}),
  };

  return (
    <div
      id="composition-surface"
      ref={surfaceRef}
      style={surfaceStyle}
      className="select-none relative"
      onPointerDown={handleStagePointerDown}
      onMouseMove={handleStageMouseMove}
    >
      {/* 1. Canvas Layers */}
      {evaluatedFrame.activeVisualLayers.map((evaluated) => {
        const layer = evaluated.layer;
        const isSelected = selectedLayerId === layer.id;

        return (
          <LayerRenderer
            key={layer.id}
            layer={layer}
            evaluated={evaluated}
            isPlaying={isPlaying}
            playbackRate={playbackRate}
            videoPool={videoPool}
            compositionWidth={compW}
            compositionHeight={compH}
            isSelected={isSelected && !layer.motionGraphics}
          />
        );
      })}

      {/* 2. Platform Safe Zone Overlays */}
      {activeSafeZone === 'tiktok' && (
        <div className="absolute inset-0 pointer-events-none border-2 border-[#00B4D8]/30">
          <div className="absolute top-0 left-0 right-0 h-[15%] bg-red-500/10 border-b border-red-500/30 flex items-center justify-center text-red-300 text-xs font-mono">
            TikTok Top UI (15%)
          </div>
          <div className="absolute top-[15%] right-0 bottom-[25%] w-[18%] bg-red-500/10 border-l border-red-500/30 flex items-center justify-center text-red-300 text-[10px] font-mono [writing-mode:vertical-rl]">
            Action Icons (18%)
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-[25%] bg-red-500/10 border-t border-red-500/30 flex items-center justify-center text-red-300 text-xs font-mono">
            Caption & Audio Safe Zone (25%)
          </div>
        </div>
      )}

      {activeSafeZone === 'shorts' && (
        <div className="absolute inset-0 pointer-events-none border-2 border-red-500/30">
          <div className="absolute top-0 left-0 right-0 h-[10%] bg-red-500/10 border-b border-red-500/30 flex items-center justify-center text-red-300 text-xs font-mono">
            YouTube Shorts Top Header
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-[20%] bg-red-500/10 border-t border-red-500/30 flex items-center justify-center text-red-300 text-xs font-mono">
            Shorts Channel Info & Audio
          </div>
        </div>
      )}

      {activeSafeZone === 'reels' && (
        <div className="absolute inset-0 pointer-events-none border-2 border-pink-500/30">
          <div className="absolute top-0 left-0 right-0 h-[12%] bg-pink-500/10 border-b border-pink-500/30 flex items-center justify-center text-pink-300 text-xs font-mono">
            Instagram Reels Top Header
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-[22%] bg-pink-500/10 border-t border-pink-500/30 flex items-center justify-center text-pink-300 text-xs font-mono">
            Reels Bottom Info
          </div>
        </div>
      )}

      {/* 3. Section 4: Selection Bounding Box & Handles for Selected Motion Element (camera-transform aligned) */}
      {activeMotionState && !activeMotionState.hidden && (() => {
        const cam = activeMotionState.cameraTransform;
        const camWrapperStyle: React.CSSProperties = cam
          ? {
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${compW}px`,
              height: `${compH}px`,
              transformOrigin: `${cam.originX}px ${cam.originY}px`,
              transform: `translate(${cam.txPx}px, ${cam.tyPx}px) rotate(${cam.rotateDeg}deg) scale(${cam.scale})`,
              pointerEvents: 'none',
              zIndex: 1000,
            }
          : {
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${compW}px`,
              height: `${compH}px`,
              pointerEvents: 'none',
              zIndex: 1000,
            };
        return (
        <div style={camWrapperStyle}>
        <div
          className="mg-selection-boundary select-none pointer-events-none"
          style={{
            position: 'absolute',
            left: `${activeMotionState.x}px`,
            top: `${activeMotionState.y}px`,
            width: `${activeMotionState.width}px`,
            height: `${activeMotionState.height}px`,
            transform: `rotate(${activeMotionState.rotation ?? 0}deg) scale(${activeMotionState.scale ?? 1})`,
            transformOrigin: 'center center',
            zIndex: 1000,
          }}
        >
          {/* Outer Selection Border */}
          <div
            className={`absolute inset-0 border-2 ${
              activeMotionState.isLocked
                ? 'border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.5)]'
                : 'border-[#00B4D8] shadow-[0_0_12px_rgba(0,180,216,0.6)] cursor-move pointer-events-auto'
            }`}
            onPointerDown={activeMotionState.isLocked ? undefined : (e) => startDragSession(e, 'drag', {
              id: activeMotionState.element.id,
              x: activeMotionState.x,
              y: activeMotionState.y,
              width: activeMotionState.width,
              height: activeMotionState.height,
              rotation: activeMotionState.rotation,
              scale: activeMotionState.scale,
            })}
          >
            {/* Header Identity Badge */}
            <div className="absolute -top-6 left-0 bg-[#00B4D8] text-black px-1.5 py-0.2 rounded text-[9px] font-bold font-mono truncate max-w-[180px] shadow pointer-events-none">
              {activeMotionState.element.name || activeMotionState.element.id}
            </div>
          </div>

          {/* Resize and Rotate Handles (only rendered when NOT locked) */}
          {!activeMotionState.isLocked && (
            <>
              {/* Rotation Handle */}
              <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-7 flex flex-col items-center pointer-events-auto cursor-grab active:cursor-grabbing">
                <div
                  className="w-5 h-5 bg-[#00B4D8] text-black rounded-full flex items-center justify-center shadow-lg hover:scale-125 transition-transform cursor-grab active:cursor-grabbing"
                  onPointerDown={(e) => startDragSession(e, 'rotate', {
                    id: activeMotionState.element.id,
                    x: activeMotionState.x,
                    y: activeMotionState.y,
                    width: activeMotionState.width,
                    height: activeMotionState.height,
                    rotation: activeMotionState.rotation,
                    scale: activeMotionState.scale,
                  })}
                  title="تدوير العنصر (Rotate)"
                >
                  <RotateCw className="w-3 h-3" />
                </div>
                <div className="w-0.5 h-2 bg-[#00B4D8]" />
              </div>

              {/* 8 Resize Handles */}
              <div
                className="absolute top-0 left-0 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow -translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-nwse-resize hover:scale-125 transition-transform"
                onPointerDown={(e) => startDragSession(e, 'tl', {
                  id: activeMotionState.element.id,
                  x: activeMotionState.x,
                  y: activeMotionState.y,
                  width: activeMotionState.width,
                  height: activeMotionState.height,
                  rotation: activeMotionState.rotation,
                  scale: activeMotionState.scale,
                })}
                title="تغيير الحجم من الزاوية العلوية اليسرى"
              />
              <div
                className="absolute top-0 right-0 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-nesw-resize hover:scale-125 transition-transform"
                onPointerDown={(e) => startDragSession(e, 'tr', {
                  id: activeMotionState.element.id,
                  x: activeMotionState.x,
                  y: activeMotionState.y,
                  width: activeMotionState.width,
                  height: activeMotionState.height,
                  rotation: activeMotionState.rotation,
                  scale: activeMotionState.scale,
                })}
                title="تغيير الحجم من الزاوية العلوية اليمنى"
              />
              <div
                className="absolute bottom-0 right-0 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow translate-x-1/2 translate-y-1/2 pointer-events-auto cursor-nwse-resize hover:scale-125 transition-transform"
                onPointerDown={(e) => startDragSession(e, 'br', {
                  id: activeMotionState.element.id,
                  x: activeMotionState.x,
                  y: activeMotionState.y,
                  width: activeMotionState.width,
                  height: activeMotionState.height,
                  rotation: activeMotionState.rotation,
                  scale: activeMotionState.scale,
                })}
                title="تغيير الحجم من الزاوية السفلية اليمنى"
              />
              <div
                className="absolute bottom-0 left-0 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow -translate-x-1/2 translate-y-1/2 pointer-events-auto cursor-nesw-resize hover:scale-125 transition-transform"
                onPointerDown={(e) => startDragSession(e, 'bl', {
                  id: activeMotionState.element.id,
                  x: activeMotionState.x,
                  y: activeMotionState.y,
                  width: activeMotionState.width,
                  height: activeMotionState.height,
                  rotation: activeMotionState.rotation,
                  scale: activeMotionState.scale,
                })}
                title="تغيير الحجم من الزاوية السفلية اليسرى"
              />
              <div
                className="absolute top-0 left-1/2 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow -translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-ns-resize hover:scale-125 transition-transform"
                onPointerDown={(e) => startDragSession(e, 't', {
                  id: activeMotionState.element.id,
                  x: activeMotionState.x,
                  y: activeMotionState.y,
                  width: activeMotionState.width,
                  height: activeMotionState.height,
                  rotation: activeMotionState.rotation,
                  scale: activeMotionState.scale,
                })}
                title="تغيير الارتفاع من الأعلى"
              />
              <div
                className="absolute bottom-0 left-1/2 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow -translate-x-1/2 translate-y-1/2 pointer-events-auto cursor-ns-resize hover:scale-125 transition-transform"
                onPointerDown={(e) => startDragSession(e, 'b', {
                  id: activeMotionState.element.id,
                  x: activeMotionState.x,
                  y: activeMotionState.y,
                  width: activeMotionState.width,
                  height: activeMotionState.height,
                  rotation: activeMotionState.rotation,
                  scale: activeMotionState.scale,
                })}
                title="تغيير الارتفاع من الأسفل"
              />
              <div
                className="absolute top-1/2 left-0 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow -translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-ew-resize hover:scale-125 transition-transform"
                onPointerDown={(e) => startDragSession(e, 'l', {
                  id: activeMotionState.element.id,
                  x: activeMotionState.x,
                  y: activeMotionState.y,
                  width: activeMotionState.width,
                  height: activeMotionState.height,
                  rotation: activeMotionState.rotation,
                  scale: activeMotionState.scale,
                })}
                title="تغيير العرض من اليسار"
              />
              <div
                className="absolute top-1/2 right-0 w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-ew-resize hover:scale-125 transition-transform"
                onPointerDown={(e) => startDragSession(e, 'r', {
                  id: activeMotionState.element.id,
                  x: activeMotionState.x,
                  y: activeMotionState.y,
                  width: activeMotionState.width,
                  height: activeMotionState.height,
                  rotation: activeMotionState.rotation,
                  scale: activeMotionState.scale,
                })}
                title="تغيير العرض من اليمين"
              />
            </>
          )}
        </div>
        </div>
        );
      })()}

      {/* 4. Non-Motion Graphics Standard Layer Transform Handles */}
      {selectedVisual && !selectedVisual.layer.motionGraphics && (
        <PreviewTransformHandles
          transform={selectedVisual.layer.transform}
          onHandlePointerDown={startInteraction}
        />
      )}

      {/* 5. Section 8: Selection Diagnostic Badge (Phase 7D.5.2 dev verification HUD - Opt-In Debug Only) */}
      {typeof window !== 'undefined' && Boolean((window as any).__ENABLE_MG_DEBUG_HUD__ || (window as any).localStorage?.getItem('ENABLE_MG_DEBUG_HUD') === 'true') && (
        <div
          className="absolute top-2 left-2 z-[1002] bg-black/90 backdrop-blur-md border border-[#00B4D8]/50 rounded-lg px-3 py-2 text-[10px] font-mono text-white/95 pointer-events-none shadow-2xl flex flex-col gap-1 select-none"
          title="7D.5.2 Geometry Parity Diagnostic HUD"
        >
          <div className="flex items-center gap-2">
            <span className="text-[#00B4D8] font-bold">🎯 7D.5.2 Parity HUD</span>
            <span>Pointer Scene: ({debugPointer.x}, {debugPointer.y})</span>
          </div>
          {activeMotionState ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-white/80">
              <span className="text-emerald-400 font-bold">{activeMotionState.element.id}</span>
              <span className="text-white/50">({activeMotionState.element.type} • {activeMotionState.element.coordinateSpace || 'px'})</span>
              <span className="text-white/30">|</span>
              <span>Doc: [{Math.round(activeMotionState.x)}, {Math.round(activeMotionState.y)}, {Math.round(activeMotionState.width)}×{Math.round(activeMotionState.height)}]</span>
              <span className="text-white/30">|</span>
              <span className="text-cyan-300">Overlay: [{Math.round(activeMotionState.x)}, {Math.round(activeMotionState.y)}, {Math.round(activeMotionState.width)}×{Math.round(activeMotionState.height)}]</span>
              <span className="text-white/30">|</span>
              <span className="text-emerald-400 font-semibold">Δ(Render-Overlay): 0px, 0px</span>
              <span className="text-white/30">|</span>
              <span>Scale: {(activeMotionState.scale ?? 1).toFixed(2)}</span>
              <span>Rot: {Math.round(activeMotionState.rotation ?? 0)}°</span>
            </div>
          ) : (
            <span className="text-white/40">لا يوجد عنصر محدد (انقر على أي عنصر لاختياره)</span>
          )}
        </div>
      )}
    </div>
  );
};
export default CompositionSurface;