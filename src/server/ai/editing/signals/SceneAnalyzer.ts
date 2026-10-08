import { LLMProviderFactory } from '../../../providers/llm/LLMProviderFactory';
import { LLMMessage } from '../../../providers/llm/ILLMProvider';
import { 
  ProjectSignals, 
  SemanticScene, 
  NarrativeStage 
} from '../editing-intelligence.types';
import { SemanticVisualClassifier } from './SemanticVisualClassifier';

/**
 * Scene & Topic Analyzer
 * Converts transcript segments and timing signals into semantic scenes with narrative stages,
 * extracted entities, and real visual opportunities.
 */
export class SceneAnalyzer {
  public static async analyze(signals: ProjectSignals): Promise<SemanticScene[]> {
    const { transcriptText, duration, existingClips } = signals;

    if (duration <= 0) {
      return [];
    }

    const hasRichTranscript = Boolean(transcriptText && transcriptText.trim().length > 15);

    // 1. Attempt LLM Semantic Analysis if rich transcript is present
    if (hasRichTranscript) {
      try {
        const llmScenes = await this.extractWithLLM(signals);
        if (llmScenes && llmScenes.length > 0) {
          // Enforce deterministic visual density calculation for each scene
          return llmScenes.map((scene, idx) => ({
            ...scene,
            id: scene.id || `scene_${String(idx + 1).padStart(2, '0')}`,
            start: Math.max(0, Number(scene.start.toFixed(2))),
            end: Math.min(duration, Number(scene.end.toFixed(2))),
            currentVisualDensity: this.calculateVisualDensity(scene.start, scene.end, existingClips),
          }));
        }
      } catch (err) {
        console.warn('[SceneAnalyzer] LLM extraction failed or timed out, utilizing deterministic fallback:', err);
      }
    }

    // 2. Deterministic Fallback Partitioning if LLM is unavailable or transcript is sparse
    return this.createDeterministicFallbackScenes(signals);
  }

  /**
   * Prompts LLM for structured semantic scenes.
   */
  private static async extractWithLLM(signals: ProjectSignals): Promise<SemanticScene[]> {
    const provider = LLMProviderFactory.getProvider();

    const segmentsSummary = signals.transcriptSegments.map((s, idx) => 
      `[${idx + 1}] (${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s): "${s.text}"`
    ).slice(0, 50).join('\n');

    const promptMessages: LLMMessage[] = [
      {
        role: 'system',
        content: `You are an elite video editing director and narrative structuralist.
Analyze the following video transcript with timing markers and partition it into coherent semantic scenes.

Rules:
1. Every scene MUST have:
   - "id": string (e.g. "scene_01")
   - "start": number (seconds)
   - "end": number (seconds)
   - "topic": concise summary of scene topic (Arabic or English matching source)
   - "stage": one of ["hook", "setup", "core_explanation", "climax", "payoff", "cta"]
   - "entities": array of extracted persons, objects, places, organizations, or technologies
   - "visualOpportunities": array of 1-3 specific visual B-roll concepts actually mentioned in the speech
2. Start of first scene should be 0. End of last scene should be close to total duration (${signals.duration}s).
3. Do NOT hallucinate visual opportunities unrelated to speech content.
4. Return strict JSON format:
{
  "scenes": [
    {
      "id": "scene_01",
      "start": 0,
      "end": 8.5,
      "topic": "...",
      "stage": "hook",
      "entities": ["..."],
      "visualOpportunities": ["..."]
    }
  ]
}`
      },
      {
        role: 'user',
        content: `Video Duration: ${signals.duration}s\nTranscript Segments:\n${segmentsSummary}\n\nGenerate structured semantic scenes.`
      }
    ];

    const rawResponse = await provider.generateCompletion(promptMessages, true);
    const parsed = JSON.parse(rawResponse);

    if (Array.isArray(parsed.scenes)) {
      return parsed.scenes.filter((s: any) => 
        typeof s.start === 'number' && 
        typeof s.end === 'number' && 
        s.end > s.start &&
        typeof s.topic === 'string'
      );
    }

    return [];
  }

  /**
   * Deterministically calculates the proportion (0.0 - 1.0) of a scene interval [start, end]
   * that is already covered by visual clips (video, image, scene).
   */
  public static calculateVisualDensity(
    sceneStart: number, 
    sceneEnd: number, 
    clips: ProjectSignals['existingClips']
  ): number {
    const sceneDuration = sceneEnd - sceneStart;
    if (sceneDuration <= 0) return 0;

    const visualClips = clips.filter(c => 
      c.type === 'video' || c.type === 'image' || c.type === 'scene'
    );

    let coveredTime = 0;
    // Inspect overlap between clip [c.start, c.start + c.duration] and scene [sceneStart, sceneEnd]
    visualClips.forEach(c => {
      const clipEnd = c.start + c.duration;
      const overlapStart = Math.max(sceneStart, c.start);
      const overlapEnd = Math.min(sceneEnd, clipEnd);
      if (overlapEnd > overlapStart) {
        coveredTime += (overlapEnd - overlapStart);
      }
    });

    return Number(Math.min(1.0, coveredTime / sceneDuration).toFixed(2));
  }

  /**
   * Robust deterministic scene generator using segment groups and silences.
   * Ensures the system NEVER fails even if LLM is offline.
   */
  private static createDeterministicFallbackScenes(signals: ProjectSignals): SemanticScene[] {
    const { transcriptSegments, duration, existingClips } = signals;

    if (transcriptSegments.length === 0) {
      if (duration > 0) {
        const fallbackTopic = signals.transcriptText?.slice(0, 50) || signals.creativeContext?.projectDescription?.slice(0, 50) || 'Audio & Media Segment';
        const keywords = fallbackTopic.match(/([A-Z][a-z0-9_-]+|[\u0621-\u064A]{4,})/g) || ['cinematic visual', 'thematic footage'];
        const uniqueKeywords = Array.from(new Set(keywords)).slice(0, 3);

        if (duration <= 15) {
          return [{
            id: 'scene_01',
            start: 0,
            end: duration,
            topic: fallbackTopic,
            stage: 'hook',
            entities: uniqueKeywords,
            visualOpportunities: uniqueKeywords.length > 0 ? uniqueKeywords : ['cinematic B-roll', 'engaging visual'],
            currentVisualDensity: this.calculateVisualDensity(0, duration, existingClips),
          }];
        }

        // Multi-scene breakdown for longer clips
        const hookEnd = Math.min(6, Number((duration * 0.2).toFixed(1)));
        const ctaStart = Math.max(hookEnd + 4, Number((duration - 6).toFixed(1)));

        return [
          {
            id: 'scene_01',
            start: 0,
            end: hookEnd,
            topic: `Intro Hook: ${fallbackTopic}`,
            stage: 'hook',
            entities: uniqueKeywords,
            visualOpportunities: ['opening visual hook', 'dynamic title background'],
            currentVisualDensity: this.calculateVisualDensity(0, hookEnd, existingClips),
          },
          {
            id: 'scene_02',
            start: hookEnd,
            end: ctaStart,
            topic: `Core Narration: ${fallbackTopic}`,
            stage: 'core_explanation',
            entities: uniqueKeywords,
            visualOpportunities: uniqueKeywords.length > 0 ? uniqueKeywords : ['thematic B-roll footage', 'scene illustration'],
            currentVisualDensity: this.calculateVisualDensity(hookEnd, ctaStart, existingClips),
          },
          {
            id: 'scene_03',
            start: ctaStart,
            end: duration,
            topic: `Outro Conclusion`,
            stage: 'cta',
            entities: uniqueKeywords,
            visualOpportunities: ['concluding visual', 'outro graphic'],
            currentVisualDensity: this.calculateVisualDensity(ctaStart, duration, existingClips),
          }
        ];
      }
      return [];
    }

    const scenes: SemanticScene[] = [];
    const targetSceneDuration = 12; // Approx 12s per scene
    let currentStart = transcriptSegments[0].start;
    let currentTexts: string[] = [];
    let sceneIndex = 1;

    transcriptSegments.forEach((seg, idx) => {
      currentTexts.push(seg.text);
      const isLast = idx === transcriptSegments.length - 1;
      const accumulatedDuration = seg.end - currentStart;

      if (accumulatedDuration >= targetSceneDuration || isLast) {
        const stage: NarrativeStage = 
          sceneIndex === 1 ? 'hook' :
          isLast ? 'cta' :
          sceneIndex === 2 ? 'setup' : 'core_explanation';

        const combinedText = currentTexts.join(' ');
        const visualAnalysis = SemanticVisualClassifier.analyze(combinedText);

        // Extract basic entities (capitalized words or key arabic nouns)
        const entityMatches = combinedText.match(/([A-Z][a-z0-9_-]+|[\u0621-\u064A]{4,})/g) || [];
        const entities = Array.from(new Set(entityMatches)).slice(0, 4);

        // If visual analysis detected concrete visual concepts, use its descriptors
        const visualOpportunities = visualAnalysis.isConversationalFiller
          ? []
          : (visualAnalysis.searchQueries.length > 0 
              ? visualAnalysis.searchQueries 
              : entities.slice(0, 2));

        const sceneTopic = visualAnalysis.primaryConcept 
          ? `${visualAnalysis.primaryConcept} (${combinedText.slice(0, 30)}...)`
          : (combinedText.slice(0, 45) + '...');

        scenes.push({
          id: `scene_${String(sceneIndex).padStart(2, '0')}`,
          start: Number(currentStart.toFixed(2)),
          end: Number(seg.end.toFixed(2)),
          topic: sceneTopic,
          stage,
          entities: visualAnalysis.primaryConcept ? [visualAnalysis.primaryConcept, ...entities] : entities,
          visualOpportunities,
          currentVisualDensity: this.calculateVisualDensity(currentStart, seg.end, existingClips),
          summary: visualAnalysis.reason,
        });

        currentStart = seg.end;
        currentTexts = [];
        sceneIndex++;
      }
    });

    return scenes;
  }
}
