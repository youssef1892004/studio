import crypto from 'crypto';
import { LLMProviderFactory } from '../../../providers/llm/LLMProviderFactory';
import { ILLMProvider } from '../../../providers/llm/ILLMProvider';
import {
  GenerateCaptionDesignPlanRequest,
  CaptionDesignPlan,
  CaptionDesign,
  SemanticCaptionRole,
  CaptionInput,
} from './caption-design.types';
import { CaptionDesignPromptBuilder } from './CaptionDesignPromptBuilder';
import { CAPTION_PRESET_CONFIGS, resolvePresetStyles } from './CaptionDesignPresets';
import { TimelineItem } from '@/lib/types';
import { classifyCaptionContext } from '@/lib/caption-templates/contextAwareStyles';

export class CaptionDesignService {
  private llmProvider: ILLMProvider;

  constructor(provider?: ILLMProvider) {
    this.llmProvider = provider || LLMProviderFactory.getProvider();
  }

  /**
   * Generates a stable hash of the caption text for concurrency & immutability checks.
   */
  public static hashText(text: string): string {
    return crypto.createHash('sha256').update((text || '').trim()).digest('hex').slice(0, 16);
  }

  /**
   * Analyzes an entire sequence of captions and produces a unified, context-aware design plan.
   * Utilizes parallel chunk batching for massive sequences to achieve sub-10s execution.
   */
  public async generateDesignPlan(req: GenerateCaptionDesignPlanRequest): Promise<CaptionDesignPlan> {
    const { captions, preset = 'clean_professional', projectId } = req;

    if (!captions || captions.length === 0) {
      throw new Error('Cannot generate design plan: No captions provided.');
    }

    const designMap = new Map<string, any>();

    // Ultra-Fast Parallel Chunking for large sequences (> 35 captions)
    if (captions.length > 35) {
      const CHUNK_SIZE = 35;
      const chunks: CaptionInput[][] = [];
      for (let i = 0; i < captions.length; i += CHUNK_SIZE) {
        chunks.push(captions.slice(i, i + CHUNK_SIZE));
      }

      const chunkPromises = chunks.map(async (chunkCaptions, chunkIdx) => {
        try {
          const chunkReq: GenerateCaptionDesignPlanRequest = {
            ...req,
            captions: chunkCaptions,
          };
          const messages = CaptionDesignPromptBuilder.buildPlanPrompt(chunkReq);
          let rawContent = '';
          if (typeof this.llmProvider.generateCompletionWithUsage === 'function') {
            const completion = await this.llmProvider.generateCompletionWithUsage(messages, true);
            rawContent = completion.content?.trim() || '';
          } else {
            rawContent = (await this.llmProvider.generateCompletion(messages, true)) || '';
          }
          return this.parseRawChunkDesigns(rawContent);
        } catch (err) {
          console.error(`[CaptionDesignService] Chunk #${chunkIdx + 1} processing warning:`, err);
          return new Map<string, any>();
        }
      });

      const chunkResults = await Promise.all(chunkPromises);
      for (const m of chunkResults) {
        for (const [k, v] of m.entries()) {
          designMap.set(k, v);
        }
      }
    } else {
      // Single chunk for <= 35 captions
      const messages = CaptionDesignPromptBuilder.buildPlanPrompt(req);
      let rawContent = '';
      if (typeof this.llmProvider.generateCompletionWithUsage === 'function') {
        const completion = await this.llmProvider.generateCompletionWithUsage(messages, true);
        rawContent = completion.content?.trim() || '';
      } else {
        rawContent = (await this.llmProvider.generateCompletion(messages, true)) || '';
      }
      const singleMap = this.parseRawChunkDesigns(rawContent);
      for (const [k, v] of singleMap.entries()) {
        designMap.set(k, v);
      }
    }

    // Hydrate all captions into complete CaptionDesignPlan using presets & resolved semantics
    return this.hydrateDesignPlan(designMap, req);
  }

  /**
   * Parses raw LLM JSON content into a Map of caption designs supporting both compact and legacy schemas.
   */
  private parseRawChunkDesigns(rawJson: string): Map<string, any> {
    const map = new Map<string, any>();
    if (!rawJson) return map;
    try {
      let data: any;
      try {
        data = JSON.parse(rawJson);
      } catch {
        const match = rawJson.match(/\{[\s\S]*\}/);
        if (match) {
          data = JSON.parse(match[0]);
        }
      }

      const list: any[] = Array.isArray(data?.designs)
        ? data.designs
        : Array.isArray(data?.captionDesigns)
        ? data.captionDesigns
        : [];

      for (const item of list) {
        const id = item?.id || item?.captionId;
        if (id) {
          map.set(String(id), item);
        }
      }
    } catch (err) {
      console.warn('[CaptionDesignService] Error parsing chunk designs JSON:', err);
    }
    return map;
  }

  /**
   * Validates and applies an approved CaptionDesignPlan onto timeline items.
   * Guarantees strict text content immutability and timeline safety.
   */
  public validateAndApplyPlan(
    plan: CaptionDesignPlan,
    currentTimelineItems: TimelineItem[],
    selectedIds?: string[]
  ): {
    updatedItems: TimelineItem[];
    appliedCount: number;
    skippedCount: number;
    errors: string[];
  } {
    const errors: string[] = [];
    const designMap = new Map<string, CaptionDesign>();
    for (const d of plan.captionDesigns) {
      designMap.set(d.captionId, d);
    }

    const targetIdSet = selectedIds && selectedIds.length > 0 ? new Set(selectedIds) : null;
    let appliedCount = 0;
    let skippedCount = 0;

    const updatedItems = currentTimelineItems.map((item) => {
      // Only process text items that are part of the target set and have a design proposal
      if (item.type !== 'text') {
        return item;
      }

      if (targetIdSet && !targetIdSet.has(item.id)) {
        return item;
      }

      const designProposal = designMap.get(item.id);
      if (!designProposal) {
        return item;
      }

      // 1. Stale Content Verification: verify text hash matches
      const currentHash = CaptionDesignService.hashText(item.content);
      if (currentHash !== designProposal.originalTextHash) {
        errors.push(
          `Caption "${item.id}" content was modified after the design plan was generated. Stale overwrite prevented.`
        );
        skippedCount++;
        return item;
      }

      // 2. Build updated textStyle preserving any unrelated custom properties
      const existingStyle = item.textStyle || {};
      const newStyleSpec = designProposal.design.textStyle;

      const mergedTextStyle = {
        ...existingStyle,
        fontFamily: newStyleSpec.fontFamily || existingStyle.fontFamily,
        fontSize: newStyleSpec.fontSize || existingStyle.fontSize,
        fontWeight: String(newStyleSpec.fontWeight || existingStyle.fontWeight || '700'),
        color: newStyleSpec.color || existingStyle.color,
        backgroundColor: newStyleSpec.backgroundColor ?? existingStyle.backgroundColor,
        backgroundOpacity: newStyleSpec.backgroundOpacity ?? existingStyle.backgroundOpacity,
        textAlign: newStyleSpec.textAlign || existingStyle.textAlign || 'center',
        letterSpacing: newStyleSpec.letterSpacing ?? existingStyle.letterSpacing,
        lineHeight: newStyleSpec.lineHeight ?? existingStyle.lineHeight,
        textShadow: newStyleSpec.textShadow || existingStyle.textShadow,
        textStroke: newStyleSpec.textStroke || existingStyle.textStroke,
        emphasis: newStyleSpec.emphasis || existingStyle.emphasis,
        captionTemplate: (newStyleSpec as any).captionTemplate ?? existingStyle.captionTemplate,
        templateConfig: (newStyleSpec as any).templateConfig ?? (existingStyle as any).templateConfig,
        borderRadius: (newStyleSpec as any).borderRadius ?? (existingStyle as any).borderRadius,
        padding: (newStyleSpec as any).padding ?? (existingStyle as any).padding,
      };

      // 3. Position update (if specified)
      const existingTransform = item.transform || { x: 50, y: 82, scale: 1, rotation: 0 };
      const newPos = designProposal.design.position;
      const mergedTransform = {
        ...existingTransform,
        x: newPos?.x !== undefined ? newPos.x : existingTransform.x,
        y: newPos?.y !== undefined ? newPos.y : existingTransform.y,
        scale: newPos?.scale !== undefined ? newPos.scale : existingTransform.scale,
      };

      // 4. Animation update
      const newAnimation = designProposal.design.animation || item.animation;

      appliedCount++;

      // Strictly return the item with unchanged ID, type, start, duration, layer, and CONTENT!
      return {
        ...item,
        // Crucial invariant: original content is 100% UNCHANGED
        content: item.content,
        textStyle: mergedTextStyle,
        transform: mergedTransform,
        animation: newAnimation,
      };
    });

    return {
      updatedItems,
      appliedCount,
      skippedCount,
      errors,
    };
  }

  /**
   * Hydrates raw model items and preset configurations into a fully formed CaptionDesignPlan.
   */
  private hydrateDesignPlan(
    designMap: Map<string, any>,
    req: GenerateCaptionDesignPlanRequest
  ): CaptionDesignPlan {
    const captionDesigns: CaptionDesign[] = [];
    let highlightedCount = 0;
    let animatedCount = 0;

    for (let i = 0; i < req.captions.length; i++) {
      const cap = req.captions[i];
      const modelItem = designMap.get(cap.id);

      // Normalize semantic role from compact or legacy schema
      const rawRole = (modelItem?.role || modelItem?.semanticRole || '').toLowerCase();
      let semanticRole: SemanticCaptionRole = 'normal';

      // Extract and validate keyword emphasis: must exist verbatim in caption text
      let rawWords: string[] = Array.isArray(modelItem?.words)
        ? modelItem.words
        : Array.isArray(modelItem?.design?.emphasisWords)
        ? modelItem.design.emphasisWords
        : [];

      if (!modelItem) {
        // Deterministic contextual classification fallback
        const classified = classifyCaptionContext(cap.text, i, req.captions.length);
        semanticRole = classified.role as any;
        if (classified.emphasisWords.length > 0) {
          rawWords = [...classified.emphasisWords];
        }
      } else {
        if (['hook'].includes(rawRole)) {
          semanticRole = 'hook';
        } else if (['stat', 'statistic'].includes(rawRole)) {
          semanticRole = 'statistic';
        } else if (['term', 'technical_term'].includes(rawRole)) {
          semanticRole = 'technical_term';
        } else if (['important', 'important_point'].includes(rawRole)) {
          semanticRole = 'important_point';
        } else if (['question'].includes(rawRole)) {
          semanticRole = 'question';
        } else if (['conclusion', 'call_to_action'].includes(rawRole)) {
          semanticRole = 'conclusion';
        } else if (i === 0 && cap.start < 5.0) {
          semanticRole = 'hook';
        }
      }

      const presetStyles = resolvePresetStyles(req.preset, semanticRole, i === 0);
      const originalTextHash = CaptionDesignService.hashText(cap.text);

      const verifiedWords = rawWords
        .map((w: any) => String(w).trim())
        .filter((w: string) => w.length > 0 && cap.text.toLowerCase().includes(w.toLowerCase()));

      let emphasisList = undefined;
      if (verifiedWords.length > 0) {
        emphasisList = [
          {
            words: verifiedWords,
            color: modelItem?.design?.emphasisColor || presetStyles.accentColor,
            backgroundColor: modelItem?.design?.emphasisBgColor || presetStyles.badgeBackgroundColor,
            fontWeight: 800,
          },
        ];
        highlightedCount++;
      }

      // Resolve Animation
      let animationSpec = presetStyles.animation;
      const rawAnimType = modelItem?.anim || modelItem?.design?.animationInType;
      if (rawAnimType && ['none', 'fade', 'slide', 'scale', 'pop'].includes(rawAnimType)) {
        animationSpec = {
          in: {
            type: rawAnimType,
            direction: modelItem?.design?.animationInDirection || (rawAnimType === 'slide' ? 'up' : undefined),
            duration: Math.max(0.15, Math.min(0.5, Number(modelItem?.design?.animationInDuration) || (rawAnimType === 'pop' ? 0.25 : 0.28))),
            easing: 'easeOut',
          },
          out: presetStyles.animation?.out || { type: 'fade', duration: 0.2, easing: 'easeIn' },
        };
      }

      if (animationSpec?.in && animationSpec.in.type !== 'none') {
        animatedCount++;
      }

      // Check reading speed budget and duration warnings
      const warnings: string[] = [];
      const wordCount = cap.text.trim().split(/\s+/).length;
      const wps = wordCount / Math.max(0.5, cap.duration);
      if (wps > 3.5) {
        warnings.push(`مدة العرض قصيرة نسبياً مقارنة بعدد الكلمات (${wordCount} كلمات خلال ${cap.duration.toFixed(1)}ث).`);
      }

      // Default explanation in Arabic based on semantic role
      let explanation = modelItem?.design?.explanation;
      if (!explanation) {
        switch (semanticRole) {
          case 'hook':
            explanation = 'إبراز خطاف البداية بنمط ديناميكي جذاب';
            break;
          case 'statistic':
            explanation = 'تمييز الأرقام والإحصائيات البارزة بلون تأكيدي';
            break;
          case 'technical_term':
            explanation = 'إبراز المصطلحات والمفاهيم الأساسية بخط عريض';
            break;
          case 'important_point':
            explanation = 'تأكيد الرسالة الجوهرية للفقرة بنمط بصري واضح';
            break;
          case 'question':
            explanation = 'تسليط الضوء على السؤال لتحفيز المشاهد';
            break;
          case 'conclusion':
            explanation = 'إبراز ختام الفقرة بأسلوب حاسم وأنيق';
            break;
          default:
            explanation = 'تطبيق النمط المتناسق والهادئ للنص';
            break;
        }
      }

      captionDesigns.push({
        captionId: cap.id,
        originalTextHash,
        start: cap.start,
        duration: cap.duration,
        semanticRole,
        design: {
          stylePreset: req.preset,
          textStyle: {
            fontFamily: presetStyles.fontFamily,
            fontSize: Number(modelItem?.design?.fontSize) || presetStyles.fontSize,
            fontWeight: modelItem?.design?.fontWeight || presetStyles.fontWeight,
            color: modelItem?.design?.color || presetStyles.color,
            backgroundColor: modelItem?.design?.backgroundColor !== undefined ? modelItem.design.backgroundColor : presetStyles.backgroundColor,
            backgroundOpacity: modelItem?.design?.backgroundOpacity !== undefined ? Number(modelItem.design.backgroundOpacity) : presetStyles.backgroundOpacity,
            textAlign: 'center',
            textShadow: presetStyles.textShadow,
            textStroke: presetStyles.textStroke,
            emphasis: emphasisList,
          },
          animation: animationSpec,
          position: {
            x: 50,
            y: Number(modelItem?.design?.yPosition) || (semanticRole === 'hook' && req.preset === 'dynamic_creator' ? 72 : 82),
          },
          explanation,
          warnings: warnings.length > 0 ? warnings : undefined,
        },
      });
    }

    return {
      version: '1.0',
      projectId: req.projectId,
      preset: req.preset,
      captionDesigns,
      summary: {
        totalCaptions: req.captions.length,
        highlightedCaptions: highlightedCount,
        animatedCaptions: animatedCount,
      },
    };
  }
}

