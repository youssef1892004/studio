import { LLMProviderFactory } from '../../../providers/llm/LLMProviderFactory';
import { ILLMProvider } from '../../../providers/llm/ILLMProvider';
import { 
  TextEditRequest, 
  AITextEditResult, 
  GenerateSceneTitleRequest, 
  SceneTitleSuggestion,
  CorrectTranscriptSegmentRequest,
  CorrectTranscriptResult,
} from './text-editing.types';
import { TextPromptBuilder } from './TextPromptBuilder';

export class TextEditingService {
  private llmProvider: ILLMProvider;

  constructor(provider?: ILLMProvider) {
    this.llmProvider = provider || LLMProviderFactory.getProvider();
  }

  /**
   * Refines, rewrites, proofreads, or transforms an existing text element.
   */
  public async editExistingText(request: TextEditRequest): Promise<AITextEditResult> {
    const trimmedOriginal = request.originalText?.trim() || '';
    if (!trimmedOriginal) {
      throw new Error('Original text cannot be empty.');
    }

    const messages = TextPromptBuilder.buildEditPrompt({
      ...request,
      originalText: trimmedOriginal,
    });

    const rawResponse = await this.llmProvider.generateCompletion(messages, true);

    const parsed = this.parseAndValidateResponse(rawResponse, request);

    // Compute display duration warnings
    const duration = request.context?.duration;
    if (duration && duration > 0) {
      const charPerSec = parsed.charCountProposed / duration;
      if (charPerSec > 25) {
        parsed.warnings = parsed.warnings || [];
        parsed.warnings.push(
          `النص المقترح (${parsed.charCountProposed} حرف) قد يكون طويلاً بالنسبة لمدة العرض (${duration} ثانية). يُفضل اختصاره.`
        );
      }
    }

    return parsed;
  }

  /**
   * Generates new titles and text overlays for a scene from surrounding transcript or topic.
   */
  public async generateSceneTitles(request: GenerateSceneTitleRequest): Promise<SceneTitleSuggestion[]> {
    const messages = TextPromptBuilder.buildSceneTitlePrompt(request);

    const rawResponse = await this.llmProvider.generateCompletion(messages, true);

    try {
      const json = JSON.parse(rawResponse);
      const suggestions = Array.isArray(json.suggestions) ? json.suggestions : [];
      if (suggestions.length === 0) {
        throw new Error('No title suggestions generated');
      }
      return suggestions.map((s: any) => ({
        title: String(s.title || '').trim(),
        subtitle: s.subtitle ? String(s.subtitle).trim() : undefined,
        stylePreset: s.stylePreset || 'heading',
        explanation: String(s.explanation || '').trim(),
      })).filter((s: SceneTitleSuggestion) => Boolean(s.title));
    } catch (err: any) {
      console.error('[TextEditingService] Failed to parse scene titles JSON:', err, rawResponse);
      throw new Error(`Failed to generate valid scene title suggestions: ${err.message}`);
    }
  }

  /**
   * Strict validation of the structured LLM output to guarantee contract adherence.
   */
  private parseAndValidateResponse(rawJson: string, request: TextEditRequest): AITextEditResult {
    let data: any;
    try {
      data = JSON.parse(rawJson);
    } catch (e: any) {
      // Attempt clean JSON block extraction if wrapped in ```json
      const match = rawJson.match(/\{[\s\S]*\}/);
      if (match) {
        data = JSON.parse(match[0]);
      } else {
        throw new Error(`Invalid JSON returned from model: ${e.message}`);
      }
    }

    const proposed = typeof data.proposedText === 'string' ? data.proposedText.trim() : '';
    if (!proposed) {
      throw new Error('Model returned an empty proposed text.');
    }

    const alternatives = Array.isArray(data.alternatives)
      ? data.alternatives.map((a: any) => String(a).trim()).filter(Boolean)
      : undefined;

    const explanation = typeof data.explanation === 'string' ? data.explanation.trim() : 'تم التحديث بنجاح.';
    const language = typeof data.language === 'string' ? data.language.trim() : (request.targetLanguage || 'ar');
    const warnings = Array.isArray(data.warnings) ? data.warnings.filter(Boolean) : [];

    return {
      originalText: request.originalText,
      proposedText: proposed,
      alternatives,
      operation: request.operation,
      explanation,
      language,
      charCountOriginal: request.originalText.length,
      charCountProposed: proposed.length,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }

  /**
   * Corrects misheard words, spelling errors, and speech-to-text typos in transcript segments
   * while strictly preserving what the speaker actually said.
   */
  public async correctTranscriptSegments(request: CorrectTranscriptSegmentRequest): Promise<CorrectTranscriptResult> {
    const { segments, contextTopic, language = 'ar' } = request;
    if (!segments || segments.length === 0) {
      return {
        correctedSegments: [],
        summary: { totalSegments: 0, correctedCount: 0, highlights: [] },
      };
    }

    const BATCH_SIZE = 45;
    if (segments.length <= BATCH_SIZE) {
      return this.correctBatch(segments, contextTopic, language);
    }

    // Process larger transcripts in parallel batches of up to 45 to finish in ~15-20s
    const batches: (typeof segments)[] = [];
    for (let i = 0; i < segments.length; i += BATCH_SIZE) {
      batches.push(segments.slice(i, i + BATCH_SIZE));
    }

    const batchResults = await Promise.all(
      batches.map(async (batch) => {
        try {
          return await this.correctBatch(batch, contextTopic, language);
        } catch (err: any) {
          console.error('[TextEditingService] Batch correction failed, falling back to original:', err);
          return {
            correctedSegments: batch.map(s => ({
              index: s.index,
              text: s.text,
              originalText: s.text,
            })),
            summary: {
              totalSegments: batch.length,
              correctedCount: 0,
              highlights: [],
            },
          };
        }
      })
    );

    const mergedSegments = batchResults.flatMap(r => r.correctedSegments);
    const totalCorrected = batchResults.reduce((acc, r) => acc + (r.summary?.correctedCount || 0), 0);
    const mergedHighlights = batchResults.flatMap(r => r.summary?.highlights || []).slice(0, 10);
    const anyBatchSucceeded = batchResults.some((r: any) => r._llmSucceeded !== false);

    const combinedRes: CorrectTranscriptResult & { _llmSucceeded?: boolean } = {
      correctedSegments: mergedSegments,
      summary: {
        totalSegments: segments.length,
        correctedCount: totalCorrected,
        highlights: mergedHighlights,
      },
    };
    Object.defineProperty(combinedRes, '_llmSucceeded', { value: anyBatchSucceeded, enumerable: false });
    return combinedRes;
  }

  private async correctBatch(
    segments: CorrectTranscriptSegmentRequest['segments'],
    contextTopic?: string,
    language: string = 'ar'
  ): Promise<CorrectTranscriptResult> {
    const messages = TextPromptBuilder.buildTranscriptCorrectionPrompt(
      segments,
      contextTopic,
      language
    );

    let rawResponse = '';
    try {
      rawResponse = await this.llmProvider.generateCompletion(messages, true);
    } catch (llmErr: any) {
      console.error('[TextEditingService] LLM completion failed for batch:', llmErr);
      const fallbackRes: CorrectTranscriptResult & { _llmSucceeded?: boolean } = {
        correctedSegments: segments.map((s) => ({
          index: s.index,
          text: s.text,
          originalText: s.text,
        })),
        summary: {
          totalSegments: segments.length,
          correctedCount: 0,
          highlights: [],
        },
      };
      Object.defineProperty(fallbackRes, '_llmSucceeded', { value: false, enumerable: false });
      return fallbackRes;
    }

    try {
      let data: any;
      try {
        data = JSON.parse(rawResponse);
      } catch (e: any) {
        const match = rawResponse.match(/\{[\s\S]*\}/);
        if (match) {
          data = JSON.parse(match[0]);
        } else {
          throw new Error('Could not parse JSON response from LLM');
        }
      }

      const correctedArray = Array.isArray(data.correctedSegments) ? data.correctedSegments : [];
      const correctedMap = new Map<number, string>();
      const changesMap = new Map<number, string[]>();

      for (const item of correctedArray) {
        if (typeof item.index === 'number' && typeof item.text === 'string') {
          correctedMap.set(item.index, item.text.trim());
          if (Array.isArray(item.changes)) {
            changesMap.set(item.index, item.changes);
          }
        }
      }

      let correctedCount = 0;
      const resultSegments = segments.map((orig) => {
        const correctedText = correctedMap.get(orig.index) || orig.text;
        const changes = changesMap.get(orig.index);
        if (correctedText !== orig.text) {
          correctedCount++;
        }
        return {
          index: orig.index,
          text: correctedText,
          originalText: orig.text,
          changes,
        };
      });

      const highlights = Array.isArray(data.summary?.highlights)
        ? data.summary.highlights
        : [];

      return {
        correctedSegments: resultSegments,
        summary: {
          totalSegments: segments.length,
          correctedCount,
          highlights,
        },
      };
    } catch (err: any) {
      console.error('[TextEditingService] Error parsing transcript correction response:', err);
      // Fallback gracefully without breaking: return original segments
      return {
        correctedSegments: segments.map((s) => ({
          index: s.index,
          text: s.text,
          originalText: s.text,
        })),
        summary: {
          totalSegments: segments.length,
          correctedCount: 0,
          highlights: ['لم يتغير شيء بسبب خطأ في المعالجة'],
        },
      };
    }
  }
}
