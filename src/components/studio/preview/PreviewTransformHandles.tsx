'use client';

import React, { useRef } from 'react';
import { CanonicalTransform } from '@/lib/composition/types';
import { RotateCw } from 'lucide-react';

export type HandleType =
  | 'drag'
  | 'rotate'
  | 'tl'
  | 't'
  | 'tr'
  | 'r'
  | 'br'
  | 'b'
  | 'bl'
  | 'l';

export interface PreviewTransformHandlesProps {
  readonly transform: CanonicalTransform;
  readonly isLocked?: boolean;
  readonly onHandlePointerDown: (e: React.PointerEvent, handle: HandleType) => void;
}

export const PreviewTransformHandles: React.FC<PreviewTransformHandlesProps> = ({
  transform,
  isLocked = false,
  onHandlePointerDown,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  if (isLocked) return null;

  const { x, y, width, height, scaleX, scaleY, rotation, anchorX, anchorY } = transform;

  const anchorXPct = anchorX * 100;
  const anchorYPct = anchorY * 100;

  // Selection bounding box in Composition World Space
  const boxStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: `translate(-${anchorXPct}%, -${anchorYPct}%) scale(${scaleX}, ${scaleY}) rotate(${rotation}deg)`,
    transformOrigin: `${anchorXPct}% ${anchorYPct}%`,
    pointerEvents: 'none',
    zIndex: 1000,
  };

  const handleBaseClasses =
    'absolute w-3 h-3 bg-white border-2 border-[#00B4D8] rounded-full shadow-md pointer-events-auto transform -translate-x-1/2 -translate-y-1/2 hover:scale-125 transition-transform';

  return (
    <div ref={containerRef} style={boxStyle} className="select-none">
      {/* Outer Selection Border */}
      <div
        className="absolute inset-0 border-2 border-[#00B4D8] pointer-events-auto cursor-move"
        onPointerDown={(e) => onHandlePointerDown(e, 'drag')}
      />

      {/* Rotation Handle (Top Center Offset) */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-7 flex flex-col items-center pointer-events-auto cursor-grab active:cursor-grabbing">
        <div
          className="w-4 h-4 bg-[#00B4D8] text-white rounded-full flex items-center justify-center shadow-lg hover:scale-125 transition-transform"
          onPointerDown={(e) => onHandlePointerDown(e, 'rotate')}
        >
          <RotateCw className="w-2.5 h-2.5" />
        </div>
        <div className="w-0.5 h-3 bg-[#00B4D8]" />
      </div>

      {/* Corner Handles */}
      <div
        className={`${handleBaseClasses} top-0 left-0 cursor-nwse-resize`}
        onPointerDown={(e) => onHandlePointerDown(e, 'tl')}
      />
      <div
        className={`${handleBaseClasses} top-0 right-0 cursor-nesw-resize`}
        onPointerDown={(e) => onHandlePointerDown(e, 'tr')}
      />
      <div
        className={`${handleBaseClasses} bottom-0 right-0 cursor-nwse-resize`}
        onPointerDown={(e) => onHandlePointerDown(e, 'br')}
      />
      <div
        className={`${handleBaseClasses} bottom-0 left-0 cursor-nesw-resize`}
        onPointerDown={(e) => onHandlePointerDown(e, 'bl')}
      />

      {/* Edge Midpoint Handles */}
      <div
        className={`${handleBaseClasses} top-0 left-1/2 cursor-ns-resize`}
        onPointerDown={(e) => onHandlePointerDown(e, 't')}
      />
      <div
        className={`${handleBaseClasses} top-1/2 right-0 cursor-ew-resize`}
        onPointerDown={(e) => onHandlePointerDown(e, 'r')}
      />
      <div
        className={`${handleBaseClasses} bottom-0 left-1/2 cursor-ns-resize`}
        onPointerDown={(e) => onHandlePointerDown(e, 'b')}
      />
      <div
        className={`${handleBaseClasses} top-1/2 left-0 cursor-ew-resize`}
        onPointerDown={(e) => onHandlePointerDown(e, 'l')}
      />

      {/* Center Anchor Point Indicator */}
      <div
        className="absolute w-2 h-2 border border-[#00B4D8] bg-white/80 rounded-full transform -translate-x-1/2 -translate-y-1/2 pointer-events-none"
        style={{ left: `${anchorXPct}%`, top: `${anchorYPct}%` }}
      />
    </div>
  );
};
