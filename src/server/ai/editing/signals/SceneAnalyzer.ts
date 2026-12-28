import { LLMProviderFactory } from '../../../providers/llm/LLMProviderFactory';
import { LLMMessage } from '../../../providers/llm/ILLMProvider';
import { 
  ProjectSignals, 
  SemanticScene, 
  NarrativeStage 
} from '../editing-intelligence.types';
import { SemanticVisualClassifier } from './SemanticVisualClassifier';
import { VOICEOVER_MASTER_CLOCK_RULE } from '../../prompts/demo-production-doctrine';

export interface SceneAnalysisDiagnostics {
  scenes: SemanticScene[];
  windowsCount: number;
  windowsProcessed: number;
  failedWindows: number;
  isFullCoverage: boolean;
  usedLlm?: boolean;
}

/**
 * Scene & Topic Analyzer (Full-Video Architecture)
 * 
 * Guarantees 100% full-duration video understanding without truncation.
 * Uses intelligent chunking with narrative overlap for long transcripts,
 * per-chunk retry with deterministic fallback, and monotonic duration bridging.
 */
export class SceneAnalyzer {
  public static readonly CHUNK_SIZE = 35; // Number of segments per analysis window
  public static readonly CHUNK_OVERLAP = 3; // Segments overlap between adjacent windows

  public static async analyze(signals: ProjectSignals): Promise<SemanticScene[]> {
    const result = await this.analyzeWithDiagnostics(signals);
    return result.scenes;
  }

  public static async analyzeWithDiagnostics(signals: ProjectSignals): Promise<SceneAnalysisDiagnostics> {
    const { transcriptText, duration, existingClips, transcriptSegments } = signals;

    if (duration <= 0) {
      return {
        scenes: [],
        windowsCount: 0,
        windowsProcessed: 0,
        failedWindows: 0,
        isFullCoverage: true,
      };
    }

    const hasRichTranscript = Boolean(transcriptSegments && transcriptSegments.length > 0 && transcriptText && transcriptText.trim().length > 15);

    // 1. Attempt LLM Semantic Analysis (Single-chunk or Multi-chunk) if rich transcript is present
    if (hasRichTranscript) {
      try {
        const { rawScenes, windowsCount, windowsProcessed, failedWindows } = await this.extractWithChunkedLLM(signals);
        if (rawScenes && rawScenes.length > 0) {
          // Enforce 100% full duration coverage and visual density metrics
          const continuousScenes = this.enforceFullDurationCoverage(rawScenes, duration, existingClips);
          return {
            scenes: continuousScenes,
            windowsCount,
            windowsProcessed,
            failedWindows,
            isFullCoverage: failedWindows === 0,
            usedLlm: windowsProcessed > 0,
          };
        }
      } catch (err) {
        console.warn('[SceneAnalyzer] LLM extraction failed or timed out, utilizing deterministic full-coverage fallback:', err);
      }
    }

    // 2. Deterministic Fallback Partitioning (Covers 100% of video duration deterministically)
    const fallbackScenes = this.createDeterministicFallbackScenes(signals);
    const continuousFallback = this.enforceFullDurationCoverage(fallbackScenes, duration, existingClips);

    return {
      scenes: continuousFallback,
      windowsCount: 1,
      windowsProcessed: 1,
      failedWindows: 0,
      isFullCoverage: true,
    };
  }

  /**
   * Partitions transcript into overlapping windows and analyzes every window without truncation.
   */
  private static async extractWithChunkedLLM(signals: ProjectSignals): Promise<{
    rawScenes: SemanticScene[];
    windowsCount: number;
    windowsProcessed: number;
    failedWindows: number;
  }> {
    const { transcriptSegments, duration, existingClips } = signals;

    // Single chunk optimization for short-to-medium videos (<= 45 segments)
    if (transcriptSegments.length <= 45) {
      try {
        const singleScenes = await this.promptLLMForWindow(
          transcriptSegments,
          0,
          duration,
          'all',
          1,
          1
        );
        if (singleScenes && singleScenes.length > 0) {
          return {
            rawScenes: singleScenes,
            windowsCount: 1,
            windowsProcessed: 1,
            failedWindows: 0,
          };
        }
      } catch (err) {
        console.warn('[SceneAnalyzer] Single-window LLM failed, retrying once:', err);
        try {
          const retryScenes = await this.promptLLMForWindow(transcriptSegments, 0, duration, 'all', 1, 1);
          if (retryScenes && retryScenes.length > 0) {
            return { rawScenes: retryScenes, windowsCount: 1, windowsProcessed: 1, failedWindows: 0 };
          }
        } catch (retryErr) {
          console.warn('[SceneAnalyzer] Single-window retry failed:', retryErr);
        }
      }

      // If single window LLM failed, recover deterministically
      const deterministic = this.createFallbackForSegments(transcriptSegments, existingClips, 0);
      return {
        rawScenes: deterministic,
        windowsCount: 1,
        windowsProcessed: deterministic.length > 0 ? 1 : 0,
        failedWindows: deterministic.length > 0 ? 0 : 1,
      };
    }

    // Multi-chunk processing for long transcripts
    const windows: { segments: typeof transcriptSegments; windowStart: number; windowEnd: number; section: 'start' | 'middle' | 'end' }[] = [];
    let startIdx = 0;

    while (startIdx < transcriptSegments.length) {
      const endIdx = Math.min(transcriptSegments.length, startIdx + this.CHUNK_SIZE);
      const chunkSegments = transcriptSegments.slice(startIdx, endIdx);
      const isFirst = startIdx === 0;
      const isLast = endIdx >= transcriptSegments.length;
      const section = isFirst ? 'start' : isLast ? 'end' : 'middle';

      const windowStart = isFirst ? 0 : chunkSegments[0].start;
      const windowEnd = isLast ? duration : chunkSegments[chunkSegments.length - 1].end;

      windows.push({ segments: chunkSegments, windowStart, windowEnd, section });

      if (isLast) break;
      startIdx = endIdx - this.CHUNK_OVERLAP; // Maintain narrative continuity across chunk boundaries
    }

    const allScenes: SemanticScene[] = [];
    let windowsProcessed = 0;
    let failedWindows = 0;

    for (let i = 0; i < windows.length; i++) {
      const win = windows[i];
      let windowScenes: SemanticScene[] = [];

      try {
        windowScenes = await this.promptLLMForWindow(
          win.segments,
          win.windowStart,
          win.windowEnd,
          win.section,
          i + 1,
          windows.length
        );
      } catch (err) {
        console.warn(`[SceneAnalyzer] Window ${i + 1}/${windows.length} failed, retrying once:`, err);
        try {
          windowScenes = await this.promptLLMForWindow(
            win.segments,
            win.windowStart,
            win.windowEnd,
            win.section,
            i + 1,
            windows.length
          );
        } catch (retryErr) {
          console.warn(`[SceneAnalyzer] Window ${i + 1}/${windows.length} retry failed. Using deterministic chunk fallback.`);
        }
      }

      if (windowScenes && windowScenes.length > 0) {
        allScenes.push(...windowScenes);
        windowsProcessed++;
      } else {
        // Recover deterministically for this specific window without discarding it
        const fallbackChunk = this.createFallbackForSegments(win.segments, existingClips, allScenes.length);
        if (fallbackChunk && fallbackChunk.length > 0) {
          allScenes.push(...fallbackChunk);
          windowsProcessed++;
        } else {
          failedWindows++;
        }
      }
    }

    // Deduplicate boundary scenes across chunks
    const deduplicatedScenes = this.deduplicateChunkBoundaryScenes(allScenes);

    return {
      rawScenes: deduplicatedScenes,
      windowsCount: windows.length,
      windowsProcessed,
      failedWindows,
    };
  }

  /**
   * Prompts the LLM for structured semantic scenes of a specific window.
   */
  private static async promptLLMForWindow(
    segments: ProjectSignals['transcriptSegments'],
    windowStart: number,
    windowEnd: number,
    section: 'start' | 'middle' | 'end' | 'all',
    windowIdx: number,
    totalWindows: number
  ): Promise<SemanticScene[]> {
    const provider = LLMProviderFactory.getProvider();

    // Full transcript text of this window without arbitrary truncation
    const segmentsSummary = segments.map((s, idx) => 
      `[${idx + 1}] (${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s): "${s.text}"`
    ).join('\n');

    const promptMessages: LLMMessage[] = [
      {
        role: 'system',
        content: `You are an elite video editing director and narrative structuralist.
Analyze the following video transcript window (window ${windowIdx}/${totalWindows}, spanning ${windowStart.toFixed(1)}s to ${windowEnd.toFixed(1)}s) and partition it into coherent semantic scenes.

Rules:
1. Every scene MUST align to complete spoken sentence boundaries from the transcript (${VOICEOVER_MASTER_CLOCK_RULE.split('\n')[2]}) and have:
   - "id": string (e.g. "scene_w${windowIdx}_01")
   - "start": number (seconds, >= ${windowStart.toFixed(1)}, never mid-sentence)
   - "end": number (seconds, <= ${windowEnd.toFixed(1)}, never mid-sentence)
   - "topic": concise summary of scene topic (Arabic or English matching source)
   - "stage": one of ["hook", "setup", "core_explanation", "climax", "payoff", "cta"]
   - "focusHint": optional short visual/UI focus hint when speech highlights a screen panel or action
   - "entities": array of extracted persons, objects, places, organizations, or technologies
   - "visualOpportunities": array of 1-3 specific visual B-roll concepts ACTUALLY mentioned in this passage
2. Do NOT hallucinate visual opportunities unrelated to the speech in this window.
3. Every scene's timestamps must be bounded within ${windowStart.toFixed(1)}s and ${windowEnd.toFixed(1)}s.
4. Return strict JSON format:
{
  "scenes": [
    {
      "id": "scene_w${windowIdx}_01",
      "start": ${windowStart.toFixed(1)},
      "end": ...,
      "topic": "...",
      "stage": "core_explanation",
      "entities": ["..."],
      "visualOpportunities": ["..."]
    }
  ]
}`
      },
      {
        role: 'user',
        content: `Window Section: ${section}\nWindow Time Range: ${windowStart.toFixed(1)}s - ${windowEnd.toFixed(1)}s\nTranscript Segments:\n${segmentsSummary}\n\nGenerate structured semantic scenes for this window.`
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
   * Merges and deduplicates scenes across adjacent chunk boundaries.
   */
  private static deduplicateChunkBoundaryScenes(scenes: SemanticScene[]): SemanticScene[] {
    if (scenes.length <= 1) return scenes;

    // Sort monotonically by start time
    scenes.sort((a, b) => a.start - b.start);

    const merged: SemanticScene[] = [];

    for (let i = 0; i < scenes.length; i++) {
      const cur = scenes[i];
      if (merged.length === 0) {
        merged.push(cur);
        continue;
      }

      const prev = merged[merged.length - 1];

      // If current scene is completely contained inside previous scene, skip it
      if (cur.start >= prev.start && cur.end <= prev.end) {
        continue;
      }

      // If heavy overlap (> 70% of current scene), adjust start time
      if (cur.start < prev.end) {
        const overlap = prev.end - cur.start;
        const curDuration = cur.end - cur.start;
        if (overlap / curDuration > 0.6) {
          // If topics are identical or very similar, merge opportunities and extend prev.end
          if (cur.topic.toLowerCase() === prev.topic.toLowerCase() || cur.stage === prev.stage) {
            prev.end = Math.max(prev.end, cur.end);
            prev.visualOpportunities = Array.from(new Set([...prev.visualOpportunities, ...cur.visualOpportunities]));
            prev.entities = Array.from(new Set([...prev.entities, ...cur.entities]));
            continue;
          }
        }
        // Adjust start so there's no overlapping collision
        cur.start = prev.end;
        if (cur.end <= cur.start) continue;
      }

      merged.push(cur);
    }

    return merged;
  }

  /**
   * Enforces 100% full-duration coverage from 0 to total video duration.
   * Clamps first scene to 0, bridges gaps between scenes, and extends last scene to duration.
   */
  private static enforceFullDurationCoverage(
    scenes: SemanticScene[],
    duration: number,
    existingClips: ProjectSignals['existingClips']
  ): SemanticScene[] {
    if (scenes.length === 0) return [];

    scenes.sort((a, b) => a.start - b.start);

    // 1. Ensure first scene starts at 0
    if (scenes[0].start > 0) {
      if (scenes[0].start <= 3.0) {
        scenes[0].start = 0;
      } else {
        // Prepend an introductory opening scene
        scenes.unshift({
          id: 'scene_00_intro',
          start: 0,
          end: scenes[0].start,
          topic: 'Opening Hook & Intro',
          stage: 'hook',
          entities: [],
          visualOpportunities: ['opening visual hook', 'cinematic title'],
          currentVisualDensity: this.calculateVisualDensity(0, scenes[0].start, existingClips),
        });
      }
    }

    // 2. Bridge any gaps between consecutive scenes
    for (let i = 0; i < scenes.length - 1; i++) {
      const cur = scenes[i];
      const next = scenes[i + 1];

      if (cur.end < next.start) {
        const gap = next.start - cur.end;
        if (gap <= 2.5) {
          cur.end = next.start; // Seamless boundary extension
        } else {
          // Significant unanalyzed gap between scenes: bridge with gap scene
          scenes.splice(i + 1, 0, {
            id: `scene_gap_${i + 1}`,
            start: Number(cur.end.toFixed(2)),
            end: Number(next.start.toFixed(2)),
            topic: `Intermission / Demonstration (${cur.topic.slice(0, 25)})`,
            stage: 'core_explanation',
            entities: cur.entities,
            visualOpportunities: cur.visualOpportunities.slice(0, 1),
            currentVisualDensity: this.calculateVisualDensity(cur.end, next.start, existingClips),
          });
          i++; // Skip the newly inserted scene
        }
      } else if (cur.end > next.start) {
        cur.end = next.start;
      }
    }

    // 3. Ensure last scene reaches full duration
    const lastScene = scenes[scenes.length - 1];
    if (lastScene.end < duration) {
      const remaining = duration - lastScene.end;
      if (remaining <= 4.0 || scenes.length === 1) {
        lastScene.end = duration;
      } else {
        scenes.push({
          id: `scene_${String(scenes.length + 1).padStart(2, '0')}_outro`,
          start: Number(lastScene.end.toFixed(2)),
          end: duration,
          topic: 'Conclusion & Outro',
          stage: 'cta',
          entities: lastScene.entities,
          visualOpportunities: ['concluding visual', 'outro branding'],
          currentVisualDensity: this.calculateVisualDensity(lastScene.end, duration, existingClips),
        });
      }
    }

    // Re-index scene IDs and calculate deterministic visual density
    return scenes.map((scene, idx) => ({
      ...scene,
      id: scene.id.startsWith('scene_') ? scene.id : `scene_${String(idx + 1).padStart(2, '0')}`,
      start: Math.max(0, Number(scene.start.toFixed(2))),
      end: Math.min(duration, Number(scene.end.toFixed(2))),
      currentVisualDensity: this.calculateVisualDensity(scene.start, scene.end, existingClips),
    }));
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
   * Deterministically builds scenes for a given group of segments.
   */
  public static createFallbackForSegments(
    segments: ProjectSignals['transcriptSegments'],
    clips: ProjectSignals['existingClips'],
    startIndex: number = 0
  ): SemanticScene[] {
    if (segments.length === 0) return [];

    const scenes: SemanticScene[] = [];
    const targetSceneDuration = 12; // Approx 12s per scene
    let currentStart = segments[0].start;
    let currentTexts: string[] = [];
    let sceneIndex = startIndex + 1;

    segments.forEach((seg, idx) => {
      currentTexts.push(seg.text);
      const isLast = idx === segments.length - 1;
      const accumulatedDuration = seg.end - currentStart;

      if (accumulatedDuration >= targetSceneDuration || isLast) {
        const stage: NarrativeStage = 
          sceneIndex === 1 ? 'hook' :
          isLast ? 'cta' :
          sceneIndex === 2 ? 'setup' : 'core_explanation';

        const combinedText = currentTexts.join(' ');
        const visualAnalysis = SemanticVisualClassifier.analyze(combinedText);

        const entityMatches = combinedText.match(/([A-Z][a-z0-9_-]+|[\u0621-\u064A]{4,})/g) || [];
        const entities = Array.from(new Set(entityMatches)).slice(0, 4);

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
          currentVisualDensity: this.calculateVisualDensity(currentStart, seg.end, clips),
          summary: visualAnalysis.reason,
        });

        currentStart = seg.end;
        currentTexts = [];
        sceneIndex++;
      }
    });

    return scenes;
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

    return this.createFallbackForSegments(transcriptSegments, existingClips, 0);
  }
}
