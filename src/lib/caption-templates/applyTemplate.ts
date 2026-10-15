import crypto from 'crypto';
import { TimelineItem } from '../types';
import { CaptionTemplateId, CaptionStyleConfig } from './types';
import { getCaptionTemplate, CAPTION_TEMPLATES } from './registry';
import { classifyCaptionContext } from './contextAwareStyles';

export interface ApplyResult {
  updatedItems: TimelineItem[];
  appliedCount: number;
  skippedCount: number;
  plan: any; // Compatible with onApplyCaptionDesignPlan
}

/**
 * Computes deterministic SHA-256 hash slice matching CaptionDesignService.hashText
 */
export function hashCaptionText(text: string): string {
  return crypto.createHash('sha256').update((text || '').trim()).digest('hex').slice(0, 16);
}

/**
 * Applies a Caption Template to timeline text/subtitle items.
 * Strictly guarantees text immutability and timeline invariant safety.
 */
export function applyCaptionTemplateToItems(
  items: TimelineItem[],
  templateId: CaptionTemplateId,
  customConfig?: Partial<CaptionStyleConfig>,
  targetIds?: string[],
  enableContextAwareEmphasis: boolean = true
): ApplyResult {
  const template = getCaptionTemplate(templateId) || CAPTION_TEMPLATES.caption_basic;
  const mergedConfig: CaptionStyleConfig = {
    ...template.defaultStyle,
    ...(customConfig || {}),
  };

  const targetSet = targetIds && targetIds.length > 0 ? new Set(targetIds) : null;
  let appliedCount = 0;
  let skippedCount = 0;

  const captionDesigns: any[] = [];

  const updatedItems = items.map((item, idx) => {
    // Only apply to text or subtitle clips
    if (item.type !== 'text' && item.type !== 'subtitle') {
      return item;
    }

    if (targetSet && !targetSet.has(item.id)) {
      return item;
    }

    // Text content must be non-empty
    if (!item.content || !item.content.trim()) {
      skippedCount++;
      return item;
    }

    appliedCount++;

    // Preserve words timestamps across styling operations
    const preservedWords = (item as any).words || (item.textStyle as any)?.words;

    // Contextual semantic detection for restrained, intelligent emphasis
    const contextAnalysis = enableContextAwareEmphasis
      ? classifyCaptionContext(item.content, idx, items.length)
      : { role: 'normal' as const, emphasisWords: [], explanationArabic: '' };

    let contextualEmphasis = undefined;
    if (contextAnalysis.emphasisWords.length > 0) {
      contextualEmphasis = [
        {
          words: contextAnalysis.emphasisWords,
          color: mergedConfig.highlightColor || '#FACC15',
          backgroundColor:
            contextAnalysis.role === 'statistic' ? 'rgba(250, 204, 21, 0.15)' : undefined,
          fontWeight: 800,
        },
      ];
    }

    // Prepare updated text style
    const existingStyle = item.textStyle || {};
    const updatedTextStyle = {
      ...existingStyle,
      fontFamily: mergedConfig.fontFamily,
      fontSize: mergedConfig.fontSize,
      fontWeight: String(mergedConfig.fontWeight || '700'),
      color: mergedConfig.textColor,
      backgroundColor: mergedConfig.backgroundColor,
      backgroundOpacity: mergedConfig.backgroundOpacity ?? 0.8,
      borderRadius: mergedConfig.borderRadius ?? 8,
      padding: `${mergedConfig.paddingY ?? 8}px ${mergedConfig.paddingX ?? 16}px`,
      textAlign: mergedConfig.textAlign || 'center',
      emphasis: contextualEmphasis || existingStyle.emphasis,
      // Store template metadata on the item for persistence & renderer
      captionTemplate: templateId,
      templateConfig: mergedConfig,
      words: preservedWords,
    };

    // Prepare updated transform (Y position)
    const existingTransform = item.transform || { x: 50, y: 82, scale: 1, rotation: 0 };
    const updatedTransform = {
      ...existingTransform,
      y: mergedConfig.yPosition !== undefined ? mergedConfig.yPosition : existingTransform.y,
    };

    // Prepare animation
    const updatedAnimation =
      mergedConfig.animationIn && mergedConfig.animationIn !== 'none'
        ? {
            in: {
              type: mergedConfig.animationIn,
              duration: mergedConfig.animationDuration || 0.25,
              easing: 'easeOut' as const,
            },
            out: item.animation?.out || { type: 'fade' as const, duration: 0.2, easing: 'easeIn' as const },
          }
        : item.animation;

    const originalTextHash = hashCaptionText(item.content);

    // Design Plan proposal for onApplyCaptionDesignPlan compatibility
    captionDesigns.push({
      captionId: item.id,
      originalTextHash,
      start: item.start,
      duration: item.duration,
      semanticRole: contextAnalysis.role,
      design: {
        stylePreset: templateId,
        textStyle: updatedTextStyle,
        position: updatedTransform,
        animation: updatedAnimation,
        explanation: `تطبيق قالب ${template.nameArabic}${
          contextAnalysis.emphasisWords.length > 0 ? ` مع ${contextAnalysis.explanationArabic}` : ''
        }`,
      },
    });

    return {
      ...item,
      // STRICT INVARIANT: Original content is 100% UNCHANGED
      content: item.content,
      textStyle: updatedTextStyle,
      transform: updatedTransform,
      animation: updatedAnimation,
      words: preservedWords,
    };
  });

  const plan = {
    version: '1.0',
    preset: templateId,
    explanation: template.nameArabic,
    captionDesigns,
    summary: {
      totalCaptions: appliedCount,
      highlightedCaptions: template.requiresWordTimestamps ? appliedCount : 0,
      animatedCaptions: template.hasAnimation ? appliedCount : 0,
    },
    templateMeta: {
      id: template.id,
      name: template.name,
      nameArabic: template.nameArabic,
      config: mergedConfig,
    },
  };

  return {
    updatedItems,
    appliedCount,
    skippedCount,
    plan,
  };
}
