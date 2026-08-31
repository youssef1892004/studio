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

  return (
    <img
      src={resolvedUrl}
      alt={layer.name}
      draggable={false}
      onError={() => setHasError(true)}
      className="w-full h-full select-none pointer-events-none"
      style={{
        objectFit: fitMode === 'native' ? 'none' : fitMode,
      }}
    />
  );
};
