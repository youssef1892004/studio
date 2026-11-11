'use client';

import React, { useMemo } from 'react';
import { CanonicalLayer, EvaluatedVisualLayer } from '@/lib/composition';
import { formatSubtitleLinesWidthAware } from '@/lib/subtitleLayout';
import {
  buildMultiLineWordOffsets,
  resolveActiveWordIndex,
} from '@/lib/caption-templates/wordSync';

export interface TextLayerRendererProps {
  readonly layer: CanonicalLayer;
  readonly evaluated: EvaluatedVisualLayer;
  readonly compositionWidth: number;
  readonly compositionHeight: number;
}

export const TextLayerRenderer: React.FC<TextLayerRendererProps> = ({
  layer,
  evaluated,
  compositionWidth,
}) => {
  const textData = layer.textData;
  const content = textData?.content || '';
  const isSubtitle = layer.type === 'subtitle';

  // Format multi-line subtitles into balanced lines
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

  // Memoize multi-line tokens and word offsets
  const { lineTokens, lineOffsets, totalWordCount } = useMemo(() => {
    return buildMultiLineWordOffsets(displayLines);
  }, [displayLines]);

  if (!textData || !content) return null;

  const templateId = textData.captionTemplate;
  const templateConfig = textData.templateConfig || {};

  // Construct shadow and stroke styles
  const textShadowStyle = textData.textShadow?.enabled
    ? `${textData.textShadow.x}px ${textData.textShadow.y}px ${textData.textShadow.blur}px ${textData.textShadow.color}`
    : '0 2px 8px rgba(0,0,0,0.85)';

  const textStrokeStyle = textData.textStroke?.enabled
    ? `${textData.textStroke.width}px ${textData.textStroke.color}`
    : undefined;

  // Construct background color with alpha without setting CSS opacity on the text container
  const resolvedBgColor = (() => {
    const rawBg = textData.backgroundColor;
    const bgAlpha =
      textData.backgroundOpacity !== undefined
        ? Math.max(0, Math.min(1, Number(textData.backgroundOpacity)))
        : rawBg && rawBg !== 'transparent'
          ? 1.0
          : 0;
    if (!rawBg || rawBg === 'transparent' || bgAlpha <= 0) {
      return undefined;
    }
    const hexMatch = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(rawBg.trim());
    if (hexMatch) {
      const hex =
        hexMatch[1].length === 3
          ? hexMatch[1]
              .split('')
              .map((ch) => ch + ch)
              .join('')
          : hexMatch[1];
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${bgAlpha})`;
    }
    return rawBg;
  })();

  const backgroundStyle = resolvedBgColor
    ? {
        backgroundColor: resolvedBgColor,
      }
    : undefined;

  const isArabic = /[\u0600-\u06FF]/.test(content);
  const textDirection =
    textData.direction === 'ltr'
      ? 'ltr'
      : textData.direction === 'rtl' || isArabic
      ? 'rtl'
      : 'auto';

  // Timing metrics for active word synchronized templates
  const localTime = evaluated.localTimeSeconds ?? 0;
  const clipDuration = Math.max(0.1, (layer.durationFrames || 30) / 30);
  const clipStartSec = Math.max(0, (layer.startFrame || 0) / 30);

  // Determine active global word index using robust wordSync engine
  const isWordSynchronized =
    templateId === 'caption_moving_pill' ||
    templateId === 'caption_popping_word' ||
    templateId === 'caption_word_highlight';

  const activeGlobalWordIndex = isWordSynchronized
    ? resolveActiveWordIndex({
        wordTimings: textData.words as any,
        totalWords: totalWordCount,
        localTimeSeconds: localTime,
        clipStartSeconds: clipStartSec,
        clipDurationSeconds: clipDuration,
      })
    : -1;

  // Standard Emphasis Renderer (Clean / Backward Compatible)
  function renderLineWithEmphasis(
    line: string,
    emphasisList?: readonly {
      readonly words: readonly string[];
      readonly color?: string;
      readonly backgroundColor?: string;
      readonly fontWeight?: string | number;
    }[]
  ): React.ReactNode {
    if (!emphasisList || emphasisList.length === 0) {
      return line;
    }

    const targets: { word: string; color?: string; backgroundColor?: string; fontWeight?: string | number }[] = [];
    for (const emp of emphasisList) {
      for (const w of emp.words || []) {
        const trimmed = w ? w.trim() : '';
        if (trimmed.length > 0) {
          targets.push({
            word: trimmed,
            color: emp.color,
            backgroundColor: emp.backgroundColor,
            fontWeight: emp.fontWeight,
          });

          if (trimmed.includes(' ')) {
            const subwords = trimmed.split(/\s+/).filter((sw) => sw.length >= 3);
            for (const sw of subwords) {
              targets.push({
                word: sw,
                color: emp.color,
                backgroundColor: emp.backgroundColor,
                fontWeight: emp.fontWeight,
              });
            }
          }
        }
      }
    }

    if (targets.length === 0) return line;

    const seen = new Set<string>();
    const uniqueTargets = targets.filter((t) => {
      const key = t.word.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    uniqueTargets.sort((a, b) => b.word.length - a.word.length);
    const escaped = uniqueTargets.map((t) => t.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(${escaped.join('|')})`, 'gi');

    const parts = line.split(regex);
    if (parts.length <= 1) return line;

    return parts.map((part, i) => {
      const match = uniqueTargets.find((t) => t.word.trim().toLowerCase() === part.trim().toLowerCase());
      if (match) {
        return (
          <span
            key={i}
            dir="auto"
            style={{
              color: match.color || undefined,
              backgroundColor: match.backgroundColor || undefined,
              padding: match.backgroundColor ? '1px 6px' : undefined,
              borderRadius: match.backgroundColor ? '4px' : undefined,
              fontWeight: match.fontWeight || 800,
              unicodeBidi: 'isolate',
            }}
          >
            {part}
          </span>
        );
      }
      return part;
    });
  }

  // Word-Synchronized Template Renderer with multi-line offset and bidirectional isolation
  function renderWordSynchronizedLine(lineIndex: number): React.ReactNode {
    const tokens = lineTokens[lineIndex] || [];
    const lineOffset = lineOffsets[lineIndex] || 0;
    if (tokens.length === 0) return null;

    const baseColor = textData?.color || '#FFFFFF';
    const baseWeight = textData?.fontWeight || 700;

    return (
      <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
        {tokens.map((word, wIdx) => {
          const globalIdx = lineOffset + wIdx;
          const isActive = globalIdx === activeGlobalWordIndex;

          if (templateId === 'caption_moving_pill') {
            return (
              <span
                key={wIdx}
                dir="auto"
                className={`inline-block transition-all duration-150 px-2.5 py-0.5 rounded-full ${
                  isActive ? 'shadow-lg scale-105' : 'opacity-90'
                }`}
                style={{
                  backgroundColor: isActive
                    ? (templateConfig.pillBgColor || '#6366F1')
                    : 'transparent',
                  color: isActive
                    ? (templateConfig.pillTextColor || '#FFFFFF')
                    : (baseColor || '#E2E8F0'),
                  fontWeight: isActive ? 900 : baseWeight,
                  unicodeBidi: 'isolate',
                }}
              >
                {word}
              </span>
            );
          }

          if (templateId === 'caption_popping_word') {
            return (
              <span
                key={wIdx}
                dir="auto"
                className="inline-block transition-transform duration-150"
                style={{
                  color: isActive
                    ? (templateConfig.highlightColor || '#FACC15')
                    : baseColor,
                  fontWeight: 900,
                  transform: isActive ? `scale(${templateConfig.popScale || 1.18})` : 'scale(1)',
                  textShadow: isActive
                    ? '0 0 16px rgba(250, 204, 21, 0.45)'
                    : textShadowStyle,
                  unicodeBidi: 'isolate',
                }}
              >
                {word}
              </span>
            );
          }

          if (templateId === 'caption_word_highlight') {
            return (
              <span
                key={wIdx}
                dir="auto"
                className="inline-block transition-colors duration-150"
                style={{
                  color: isActive
                    ? (templateConfig.highlightColor || '#38BDF8')
                    : baseColor,
                  fontWeight: isActive ? 900 : baseWeight,
                  textShadow: isActive
                    ? '0 0 14px rgba(56, 189, 248, 0.5)'
                    : textShadowStyle,
                  unicodeBidi: 'isolate',
                }}
              >
                {word}
              </span>
            );
          }

          return (
            <span key={wIdx} dir="auto" style={{ unicodeBidi: 'isolate' }}>
              {word}
            </span>
          );
        })}
      </div>
    );
  }

  // Rounded Caption & Base Styling
  const borderRadius =
    templateId === 'caption_rounded'
      ? `${templateConfig.borderRadius || textData.borderRadius || 24}px`
      : templateId === 'caption_moving_pill'
      ? '16px'
      : `${textData.borderRadius || 8}px`;

  const containerPadding =
    templateId === 'caption_rounded'
      ? `${templateConfig.paddingY || 12}px ${templateConfig.paddingX || 24}px`
      : templateConfig.paddingY && templateConfig.paddingX
      ? `${templateConfig.paddingY}px ${templateConfig.paddingX}px`
      : '8px 16px';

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
        className="inline-block transition-all duration-200"
        style={{
          ...backgroundStyle,
          borderRadius,
          padding: containerPadding,
          fontFamily: textData.fontFamily || 'Cairo, sans-serif',
          fontSize: `${textData.fontSize}px`,
          fontWeight: textData.fontWeight || 700,
          fontStyle: textData.fontStyle || 'normal',
          textDecoration: textData.textDecoration || 'none',
          textTransform: (textData.textTransform as any) || 'none',
          color: textData.color || '#FFFFFF',
          lineHeight: textData.lineHeight || 1.3,
          letterSpacing: `${textData.letterSpacing || 0}px`,
          textShadow: textShadowStyle,
          WebkitTextStroke: textStrokeStyle,
          maxWidth: `${compositionWidth * 0.9}px`,
        }}
      >
        {displayLines.map((line, idx) => (
          <div key={idx} className="whitespace-pre-wrap break-words">
            {isWordSynchronized
              ? renderWordSynchronizedLine(idx)
              : renderLineWithEmphasis(line, textData.emphasis)}
          </div>
        ))}
      </div>
    </div>
  );
};
