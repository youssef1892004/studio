import crypto from 'crypto';
import { 
  EditPlan, 
  EditSuggestion, 
  AnalyzePlanRequest,
  AnalysisCoverageReport,
  TemporalConcept
} from '../editing-intelligence.types';
import { SignalAggregator } from '../signals/SignalAggregator';
import { SceneAnalyzer } from '../signals/SceneAnalyzer';
import { CreativeIntentEngine } from './CreativeIntentEngine';
import { PlacementCalculator } from '../execution/PlacementCalculator';
import { RawFootageVisualAnalyzer } from '../signals/RawFootageVisualAnalyzer';
import { CREATIVE_PLAN_CONTRACT_VERSION, type CreativePlanContract } from '@/lib/creative-plan-contract';

function cleanText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Edit Plan Generator (Full-Video Intelligence Upgrade)
 * 
 * Orchestrates full-video editing analysis:
 * 1. Deterministic Signal Aggregation (Audio/video tracks, word timestamps, silences, boundary gaps).
 * 2. Full-Video Chunked Scene Analysis (0 to duration, no slice truncation, retry & fallback).
 * 3. Grounded Creative Intent with Temporal Concept Map.
 * 4. Timing Drift Gate (Strict evidence-to-placement bounds).
 * 5. Deterministic Coverage & Completeness Diagnostics.
 */
export class EditPlanGenerator {
  public static async generatePlan(request: AnalyzePlanRequest): Promise<EditPlan> {
    const { project, videoTrackItems = [], density = 'balanced' } = request;
    const projectId = request.projectId || project?.id || 'proj_unknown';

    // Bounded visual pass over project source clips. Unsupported media or provider
    // failures are explicit and keep the existing transcript-only planner usable.
    const visualAnalysis = await RawFootageVisualAnalyzer.analyze({
      project,
      videoTrackItems,
      transcriptText: request.transcriptText,
      enabled: request.includeVisualEvidence,
    });

    // 1. Signal Aggregation (Deterministic speech timing, clips, silences, boundary gaps)
    const signals = SignalAggregator.aggregate({
      project,
      videoTrackItems,
      transcriptSegments: request.transcriptSegments,
      transcriptText: request.transcriptText,
      transcriptWords: request.transcriptWords,
    });

    // 2. Semantic Scene Analysis with Full-Video Diagnostics
    const sceneDiagnostics = await SceneAnalyzer.analyzeWithDiagnostics(signals);
    const scenes = sceneDiagnostics.scenes;
    for (const observation of visualAnalysis.observations) {
      const scene = scenes.find((candidate) => observation.timelineTime >= candidate.start && observation.timelineTime <= candidate.end);
      if (!scene) continue;
      scene.visualOpportunities = Array.from(new Set([
        ...scene.visualOpportunities,
        ...observation.objects,
        ...observation.tags,
      ])).slice(0, 16);
      scene.summary = [scene.summary, `Observed source footage: ${observation.description}`].filter(Boolean).join(' ');
    }
    signals.scenes = scenes;

    // 3. Creative Intent Evaluation & Temporal Concept Mapping
    const { suggestions: rawSuggestions, temporalConceptMap } = CreativeIntentEngine.evaluateWithConcepts(
      signals, 
      scenes, 
      density
    );

    // 4. Validate & Sanitize Suggestions with Timing Drift Gate
    const validSuggestions: EditSuggestion[] = [];
    for (const s of rawSuggestions) {
      if (
        typeof s.start !== 'number' ||
        typeof s.duration !== 'number' ||
        s.duration <= 0 ||
        s.confidence < 0 ||
        s.confidence > 1.0 ||
        typeof s.intent !== 'string' ||
        typeof s.reason !== 'string'
      ) {
        continue;
      }

      // Timing Drift Gate (Reject or correct bad timing)
      if (s.evidence && s.placement) {
        const timingVal = PlacementCalculator.validateTiming(s.placement, s.evidence);
        if (!timingVal.valid) {
          // Reject suggestions with severe timing drift (> 5s before evidence)
          if (s.evidence.start - s.placement.start > 5.0) {
            console.warn(`[EditPlanGenerator] Rejecting suggestion ${s.id} due to severe timing drift (${s.placement.start}s vs evidence ${s.evidence.start}s)`);
            continue;
          }
          // Otherwise safely correct placement
          if (timingVal.correctedPlacement) {
            s.placement = timingVal.correctedPlacement;
            s.start = timingVal.correctedPlacement.start;
            s.duration = timingVal.correctedPlacement.duration;
          }
        }
      }

      validSuggestions.push(s);
    }
    for (const suggestion of validSuggestions) {
      if (!suggestion.sceneId) continue;
      const scene = scenes.find((candidate) => candidate.id === suggestion.sceneId);
      if (!scene) continue;
      const matching = visualAnalysis.observations.filter((observation) => observation.timelineTime >= scene.start && observation.timelineTime <= scene.end);
      if (matching.length) suggestion.evidence.visualObservations = matching;
    }

    // 5. Build Deterministic Coverage Report (Distinguishes transcript coverage vs visual density)
    const coverageReport = this.buildCoverageReport(signals, sceneDiagnostics);

    // 6. Generate Summary Statistics
    const brollCount = validSuggestions.filter(s => s.type === 'visual_broll').length;
    const sfxCount = validSuggestions.filter(s => s.type === 'sound_effect').length;
    const transitionCount = validSuggestions.filter(s => s.type === 'transition').length;
    const pacingCutCount = validSuggestions.filter(s => s.type === 'pacing_cut').length;
    const unverifiedGapsCount = signals.silences.filter(s => s.category === 'unverified_long_gap').length;
    const otherCount = validSuggestions.length - (brollCount + sfxCount + transitionCount);

    const planId = `plan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const creativePlanContract: CreativePlanContract = {
      contractVersion: CREATIVE_PLAN_CONTRACT_VERSION,
      source: 'raw_footage',
      sourcePlanId: planId,
      direction: {
        creativeIntent: cleanText(project?.creativeBrief || project?.script_text || request.transcriptText),
        targetAudience: null,
        narrativeArc: null,
        pacingStrategy: density,
        emotionalProgression: null,
        visualDiversityStrategy: 'Use observed footage details only as scene-specific grounding alongside transcript timing.',
        rationale: visualAnalysis.status === 'analyzed' ? 'Raw footage was sampled with source-time provenance.' : 'Transcript-only planning; visual observations unavailable.',
      },
      scenes: scenes.map((scene) => {
        const sceneSuggestions = validSuggestions.filter((suggestion) => suggestion.sceneId === scene.id);
        const observations = visualAnalysis.observations.filter((observation) => observation.timelineTime >= scene.start && observation.timelineTime <= scene.end);
        return {
          sceneId: scene.id,
          narrativeBeatId: `beat:${scene.id}`,
          beatRelationship: null,
          purpose: scene.summary || scene.topic,
          coreMessage: scene.topic,
          creativeRationale: null,
          visualConcept: [...new Set([...scene.entities, ...scene.visualOpportunities])].join(', ') || null,
          durationSec: Math.max(0, scene.end - scene.start),
          durationRationale: null,
          shotContinuity: null,
          movementInstructions: null,
          transition: null,
          assetDecisionIds: sceneSuggestions.map((suggestion) => `${planId}:${suggestion.id}`),
          timelineMapping: null,
          groundingEvidence: {
            transcriptSpans: sceneSuggestions.map((suggestion) => ({ startSec: suggestion.evidence.start, endSec: suggestion.evidence.end, text: suggestion.evidence.text })),
            visualObservations: observations.map((observation) => ({
              observationId: observation.id,
              assetId: observation.assetId,
              sourceReference: observation.sourceUrl,
              sourceTimeSec: observation.sourceTime,
              timelineTimeSec: observation.timelineTime,
              description: observation.description,
              confidence: observation.confidence,
            })),
          },
        };
      }),
      assetDecisions: validSuggestions.map((suggestion) => {
        const observation = suggestion.evidence.visualObservations?.[0];
        return {
          decisionId: `${planId}:${suggestion.id}`,
          sceneId: suggestion.sceneId || null,
          assetType: suggestion.type,
          selectedAssetId: null,
          origin: observation ? 'uploaded_footage' : 'unknown',
          status: 'planned',
          rationale: suggestion.reason || null,
          provider: null,
          providerAssetId: null,
          sourceReference: observation?.sourceUrl || null,
          license: null,
        };
      }),
      timelineItemIds: [],
    };

    const planObj: EditPlan & { _usedLlm?: boolean } = {
      version: '1.0',
      id: planId,
      projectId,
      createdAt: new Date().toISOString(),
      signalsHash: signals.signalsHash,
      density,
      scenes,
      suggestions: validSuggestions,
      coverageReport,
      temporalConceptMap,
      visualAnalysis,
      creativePlanContract,
      summary: {
        totalSuggestions: validSuggestions.length,
        brollCount,
        sfxCount,
        transitionCount,
        pacingCutCount,
        otherCount,
        estimatedCoverage: signals.visualCoverage,
        silencePointsIdentified: signals.silences.length,
        unverifiedGapsCount,
      },
    };
    Object.defineProperty(planObj, '_usedLlm', {
      value: Boolean(sceneDiagnostics.usedLlm),
      enumerable: false,
    });
    return planObj;
  }

  /**
   * Constructs the deterministic AnalysisCoverageReport.
   * Differentiates transcript coverage, unprocessed intervals, and speech-free sections.
   */
  private static buildCoverageReport(
    signals: ReturnType<typeof SignalAggregator.aggregate>,
    diagnostics: {
      scenes: any[];
      windowsCount: number;
      windowsProcessed: number;
      failedWindows: number;
      isFullCoverage: boolean;
    }
  ): AnalysisCoverageReport {
    const { duration, transcriptSegments, words, silences, visualCoverage } = signals;

    const segmentCount = transcriptSegments.length;
    const wordCount = words.length;

    let earliest = 0;
    let latest = duration;

    if (words.length > 0) {
      earliest = words[0].start;
      latest = words[words.length - 1].end;
    } else if (transcriptSegments.length > 0) {
      earliest = transcriptSegments[0].start;
      latest = transcriptSegments[transcriptSegments.length - 1].end;
    }

    // Calculate total speech duration vs untranscribed intervals
    let totalSpeechDuration = 0;
    transcriptSegments.forEach(s => {
      totalSpeechDuration += Math.max(0, s.end - s.start);
    });
    totalSpeechDuration = Number(Math.min(duration, totalSpeechDuration).toFixed(2));
    const untranscribedDuration = Number(Math.max(0, duration - totalSpeechDuration).toFixed(2));

    // Identify any unanalyzed time ranges in scenes
    const uncoveredRanges: { start: number; end: number; reason: string }[] = [];

    // Check leading gap
    if (earliest >= 3.0) {
      uncoveredRanges.push({
        start: 0,
        end: earliest,
        reason: 'Leading interval prior to first transcribed speech (Intro / silent / music)',
      });
    }

    // Check trailing gap
    if (duration - latest >= 3.0 && duration > 0) {
      uncoveredRanges.push({
        start: latest,
        end: duration,
        reason: 'Trailing interval after last transcribed word (Outro / demonstration / media)',
      });
    }

    // Determine overall completeness status
    let completenessStatus: 'complete' | 'partial' | 'failed' = 'complete';
    if (diagnostics.failedWindows > 0 && diagnostics.windowsProcessed === 0) {
      completenessStatus = 'failed';
    } else if (diagnostics.failedWindows > 0 || (uncoveredRanges.length > 0 && segmentCount === 0)) {
      completenessStatus = 'partial';
    }

    // Determine sections coverage (Opening, Middle, Tail)
    const startCovered = earliest <= Math.max(25, duration * 0.35);
    const endCovered = latest >= Math.min(duration - 25, duration * 0.65);
    const middleCovered = transcriptSegments.length > 0 && transcriptSegments.some(
      s => (s.start >= duration * 0.2 && s.end <= duration * 0.85) || (s.start <= duration * 0.5 && s.end >= duration * 0.5)
    );

    return {
      videoDuration: duration,
      transcriptSegmentCount: segmentCount,
      transcriptWordCount: wordCount,
      earliestTranscriptTimestamp: Number(earliest.toFixed(2)),
      latestTranscriptTimestamp: Number(latest.toFixed(2)),
      segmentsProcessed: segmentCount,
      analysisWindowsCount: diagnostics.windowsCount,
      analysisWindowsProcessed: diagnostics.windowsProcessed,
      failedOrSkippedWindows: diagnostics.failedWindows,
      completenessStatus,
      status: completenessStatus,
      sections: {
        start: { covered: startCovered },
        middle: { covered: middleCovered },
        end: { covered: endCovered },
      },
      uncoveredTimeRanges: uncoveredRanges,
      speechDuration: totalSpeechDuration,
      untranscribedDuration,
      visualCoverageRatio: visualCoverage,
    };
  }
}
