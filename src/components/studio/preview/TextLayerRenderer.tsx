'use client';

import React, { useMemo } from 'react';
import { CanonicalLayer, EvaluatedVisualLayer } from '@/lib/composition';
import { formatSubtitleLinesWidthAware } from '@/lib/subtitleLayout';

export interface TextLayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
}

export const TextLayerRenderer: React.FC<TextLayerRendererProps> = ({
  layer,
  compositionWidth,
}) => {
  const textData = layer.textData;
  const content = textData?.content || '';
  const isSubtitle = layer.type === 'subtitle';

  // Format multi-line subtitles into at most 2 balanced lines
  const displayLines = useMemo(() => {
    if (!content) return [];
    if (isSubtitle) {
      return formatSubtitleLinesWidthAware(content);
    }
    if (content.includes('\n')) {
      return content.split('\n');
    }
    return [content];
  }, [content, isSubtitle]);

  if (!textData || !content) return null;

  // Construct shadow and stroke styles
  const textShadowStyle = textData.textShadow?.enabled
    ? `${textData.textShadow.x}px ${textData.textShadow.y}px ${textData.textShadow.blur}px ${textData.textShadow.color}`
    : '0 2px 8px rgba(0,0,0,0.85)';

  const textStrokeStyle = textData.textStroke?.enabled
    ? `${textData.textStroke.width}px ${textData.textStroke.color}`
    : undefined;

  const backgroundStyle = textData.backgroundColor
    ? {
        backgroundColor: textData.backgroundColor,
        opacity: textData.backgroundOpacity ?? 1.0,
      }
    : undefined;

  const isArabic = /[\u0600-\u06FF]/.test(content);
  const textDirection =
    textData.direction === 'ltr'
      ? 'ltr'
      : textData.direction === 'rtl' || isArabic
      ? 'rtl'
      : 'auto';

  return (
    <div
      className="w-full h-full flex flex-col justify-center items-center select-none pointer-events-none"
      style={{
        textAlign: textData.textAlign,
        direction: (textDirection as any),
        unicodeBidi: 'plaintext',
      }}
    >
      <div
        className="inline-block px-4 py-2 rounded-lg"
        style={{
          ...backgroundStyle,
          fontFamily: textData.fontFamily || 'Cairo, sans-serif',
          fontSize: `${textData.fontSize}px`,
          fontWeight: textData.fontWeight || 700,
          fontStyle: textData.fontStyle || 'normal',
          color: textData.color || '#FFFFFF',
          lineHeight: textData.lineHeight || 1.25,
          letterSpacing: `${textData.letterSpacing || 0}px`,
          textShadow: textShadowStyle,
          WebkitTextStroke: textStrokeStyle,
          maxWidth: `${compositionWidth * 0.9}px`,
        }}
      >
        {displayLines.map((line, idx) => (
          <div key={idx} className="whitespace-pre-wrap break-words">
            {line}
          </div>
        ))}
      </div>
    </div>
  );
};
