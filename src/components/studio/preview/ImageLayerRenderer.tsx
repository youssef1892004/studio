import React, { useState, useMemo, useEffect } from 'react';
import { CanonicalLayer, EvaluatedVisualLayer } from '@/lib/composition';
import { Image as ImageIcon } from 'lucide-react';
import { resolvePlayableMediaUrl } from './VideoLayerRenderer';

export interface ImageLayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
}

export const ImageLayerRenderer: React.FC<ImageLayerRendererProps> = ({ layer }) => {
  const [hasError, setHasError] = useState(false);
  const rawUrl = layer.source?.url || '';
  const resolvedUrl = useMemo(() => resolvePlayableMediaUrl(rawUrl), [rawUrl]);
  const fitMode = layer.transform.fit || 'contain';

  useEffect(() => {
    setHasError(false);
  }, [resolvedUrl]);

  const filterStyle = useMemo(() => {
    const parts: string[] = [];
    if (layer.adjustments) {
      if (typeof layer.adjustments.brightness === 'number' && layer.adjustments.brightness !== 1) {
        parts.push(`brightness(${layer.adjustments.brightness})`);
      }
      if (typeof layer.adjustments.contrast === 'number' && layer.adjustments.contrast !== 1) {
        parts.push(`contrast(${layer.adjustments.contrast})`);
      }
      if (typeof layer.adjustments.saturation === 'number' && layer.adjustments.saturation !== 1) {
        parts.push(`saturate(${layer.adjustments.saturation})`);
      }
      if (typeof layer.adjustments.blur === 'number' && layer.adjustments.blur > 0) {
        parts.push(`blur(${layer.adjustments.blur}px)`);
      }
    }
    return parts.length ? parts.join(' ') : undefined;
  }, [layer.adjustments]);

  if (!resolvedUrl || hasError) {
    // AI Draft visual tracks pair with procedural Motion scenes; never expose technical placeholder copy in canvas
    if (/^\[AI\s*#\d+\]/i.test(layer.name || '') || layer.id?.startsWith('aidraft_')) {
      return null;
    }
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gray-950/80 border border-gray-800 rounded-lg text-gray-400 p-3 text-center pointer-events-none">
        <ImageIcon className="w-6 h-6 mb-1 text-gray-500" />
        <span className="text-xs font-semibold text-gray-300 mb-0.5">{layer.name || 'صورة'}</span>
        <span className="text-[10px] text-gray-500 font-mono">في انتظار تحديد الصورة أو استبدالها</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={layer.name}
      draggable={false}
      onError={() => setHasError(true)}
      className="w-full h-full select-none pointer-events-none block"
      style={{
        width: '100%',
        height: '100%',
        objectFit: fitMode === 'native' ? 'none' : fitMode,
        objectPosition: 'center center',
        filter: filterStyle,
      }}
    />
  );
};
