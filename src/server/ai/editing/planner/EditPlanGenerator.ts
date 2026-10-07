import crypto from 'crypto';
import { 
  EditPlan, 
  EditSuggestion, 
  AnalyzePlanRequest 
} from '../editing-intelligence.types';
import { SignalAggregator } from '../signals/SignalAggregator';
import { SceneAnalyzer } from '../signals/SceneAnalyzer';
import { CreativeIntentEngine } from './CreativeIntentEngine';

/**
 * Edit Plan Generator
 * Orchestrates the Phase 1 AI Editing Intelligence pipeline:
 * Signals -> Silence Classification -> Scene Analysis -> Creative Intent -> Validated EditPlan.
 */
export class EditPlanGenerator {
  public static async generatePlan(request: AnalyzePlanRequest): Promise<EditPlan> {
    const { project, videoTrackItems = [], density = 'balanced' } = request;
    const projectId = request.projectId || project?.id || 'proj_unknown';

    // 1. Signal Aggregation (Deterministic speech timing, clips, silences)
    const signals = SignalAggregator.aggregate({
      project,
      videoTrackItems,
      transcriptSegments: request.transcriptSegments,
      transcriptText: request.transcriptText,
    });

    // 2. Semantic Scene Analysis (LLM narrative extraction + deterministic fallback)
    const scenes = await SceneAnalyzer.analyze(signals);
    signals.scenes = scenes;

    // 3. Creative Intent Evaluation (Conservative suggestions)
    const rawSuggestions = CreativeIntentEngine.evaluate(signals, scenes, density);

    // 4. Validate & Sanitize Suggestions
    const validSuggestions: EditSuggestion[] = [];
    for (const s of rawSuggestions) {
      if (
        typeof s.start === 'number' &&
        typeof s.duration === 'number' &&
        s.duration > 0 &&
        s.confidence >= 0 &&
        s.confidence <= 1.0 &&
        typeof s.intent === 'string' &&
        typeof s.reason === 'string'
      ) {
        validSuggestions.push(s);
      }
    }

    // 5. Generate Summary Statistics
    const brollCount = validSuggestions.filter(s => s.type === 'visual_broll').length;
    const sfxCount = validSuggestions.filter(s => s.type === 'sound_effect').length;
    const transitionCount = validSuggestions.filter(s => s.type === 'transition').length;
    const otherCount = validSuggestions.length - (brollCount + sfxCount + transitionCount);

    const planId = `plan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    return {
      version: '1.0',
      id: planId,
      projectId,
      createdAt: new Date().toISOString(),
      signalsHash: signals.signalsHash,
      density,
      scenes,
      suggestions: validSuggestions,
      summary: {
        totalSuggestions: validSuggestions.length,
        brollCount,
        sfxCount,
        transitionCount,
        otherCount,
      },
    };
  }
}
