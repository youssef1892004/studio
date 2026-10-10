import React, { useState, useMemo } from 'react';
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

  if (!resolvedUrl || hasError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gray-900/60 border border-gray-700/50 rounded text-gray-400 p-2 text-center pointer-events-none">
        <ImageIcon className="w-6 h-6 mb-1 text-gray-500" />
        <span className="text-[10px] font-mono truncate max-w-full">{layer.name || 'Image'}</span>
      </div>
    );
  }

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
    }
    return parts.length ? parts.join(' ') : undefined;
  }, [layer.adjustments]);

  return (
    <img
      src={resolvedUrl}
      alt={layer.name}
      draggable={false}
      onError={() => setHasError(true)}
      className="w-full h-full select-none pointer-events-none"
      style={{
        objectFit: fitMode === 'native' ? 'none' : fitMode,
        filter: filterStyle,
      }}
    />
  );
};
