/**
 * Muejam Studio — AI Creative Brain Orchestration Service (Phase 1)
 *
 * Executes a cohesive two-stage real-AI directorial pipeline via LLMProviderFactory (DeepSeek):
 *   Stage 1 (Macro Direction): Devises creativeDirection, dynamic scene count & storyboard beats,
 *                              and global audioDirection (~1.5k–2.5k tokens).
 *   Stage 2 (Scene Design):    Fleshes out batches of <= 3 scenes at a time into bespoke
 *                              CreativeScenePlan contracts without token-ceiling truncation.
 *
 * Guarantees:
 * - Zero fake/mock/template fallback substitutions (fails loudly with CreativeBrainError).
 * - Strict schema validation with targeted AI self-repair retries.
 * - Continuous monotonic scene timing continuity.
 * - Authentic token & latency attribution across stages.
 */

import crypto from 'crypto';
import {
  CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION,
  CreativeBriefInput,
  CreativePlanValidationError,
  CreativePlanValidationResult,
  CreativeProductionPlan,
  CreativeScenePlan,
} from '@/lib/creative-brain/types';
import { validateCreativeProductionPlan } from '@/lib/creative-brain/validator';
import { extractAssetRequirements } from '@/lib/creative-brain/handoff';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type { CompileSceneOptions, CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import { LLMProviderFactory } from '@/server/providers/llm/LLMProviderFactory';
import { ILLMProvider, LLMCompletionResult, LLMMessage } from '@/server/providers/llm/ILLMProvider';
import {
  CreativeBrainPromptBuilder,
  Stage1MacroOutput,
  Stage1SceneBeatSeed,
  resolveCanvasGeometry,
  resolveLanguageAndDirection,
} from './CreativeBrainPromptBuilder';

export type CreativeBrainErrorCode =
  | 'INVALID_INPUT'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'MODEL_MISMATCH'
  | 'LLM_REQUEST_FAILED'
  | 'SCHEMA_VALIDATION_FAILED'
  | 'CANCELLED';

export interface CreativeBrainPlanCheckpoint {
  macro: Stage1MacroOutput;
  timedBeats: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>;
  timeCursor: number;
  expandedScenes: CreativeScenePlan[];
  acc: UsageAccumulator;
}

export interface CreativeBrainProgressEvent {
  stage: 'vision_started' | 'vision_completed' | 'storyboard_started' | 'storyboard_progress' | 'storyboard_completed';
  completedScenes: number;
  totalScenes: number;
  progressPercent?: number;
  detailAr: string;
  detailEn: string;
  checkpoint?: CreativeBrainPlanCheckpoint;
}

export const CREATIVE_BRAIN_TARGET_MODEL = 'deepseek-v4-pro';

/**
 * Phase 2 Unconditional Model Policy:
 * DeepSeek V4 Pro is enforced for ALL users (no Flash or tier-based downgrade).
 * Unrelated services keep their own independent DEEPSEEK_MODEL configuration.
 */
export function resolveCreativeBrainModel(): string {
  const override = (process.env.CREATIVE_BRAIN_MODEL || '').trim();
  if (override && override !== CREATIVE_BRAIN_TARGET_MODEL) {
    throw new Error(
      `CREATIVE_BRAIN_MODEL override "${override}" violates mandatory policy (${CREATIVE_BRAIN_TARGET_MODEL}).`
    );
  }
  return CREATIVE_BRAIN_TARGET_MODEL;
}

export class CreativeBrainError extends Error {
  public readonly code: CreativeBrainErrorCode;
  public readonly details?: unknown;

  constructor(code: CreativeBrainErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'CreativeBrainError';
    this.code = code;
    this.details = details;
  }
}

export interface GenerateProductionPlanResult {
  plan: CreativeProductionPlan;
  validation: CreativePlanValidationResult;
  attempts: number;
  telemetry?: {
    promptTokens: number;
    completionTokens: number;
    reasoningTokens: number;
    promptCacheHitTokens: number;
    promptCacheMissTokens: number;
    totalTokens: number;
    providerCalls: number;
    retryCount: number;
    latencyMs: number;
    requestedModel: string;
    returnedModel: string;
  };
}

const SCENE_BATCH_SIZE = 3;

function stripJsonMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

/**
 * Strips trailing commas before `}` or `]` outside JSON string literals.
 */
function stripTrailingCommasOutsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j])) j++;
      if (j < input.length && (input[j] === '}' || input[j] === ']')) {
        continue; // Drop trailing comma
      }
    }
    out += ch;
  }
  return out;
}

function extractBalancedJson(jsonSlice: string, finishReason?: string | null): string | null {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < jsonSlice.length; i++) {
    const ch = jsonSlice[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
        if (stack.length === 0) {
          // Exact end of the first complete top-level JSON object (ignores stray trailing braces/text)
          return jsonSlice.slice(0, i + 1);
        }
      } else {
        return null;
      }
    }
  }

  if (finishReason !== 'length' && !inString && stack.length > 0 && stack.length <= 3) {
    return jsonSlice + stack.reverse().join('');
  }
  return null;
}

function parseJsonSafely(raw: string, finishReason?: string | null): unknown {
  const cleaned = stripJsonMarkdownFences(raw);
  try {
    return JSON.parse(cleaned);
  } catch (initialErr) {
    const firstBrace = cleaned.indexOf('{');
    if (firstBrace >= 0) {
      const noCommas = stripTrailingCommasOutsideStrings(cleaned.slice(firstBrace));
      try {
        return JSON.parse(noCommas);
      } catch {
        const balanced = extractBalancedJson(noCommas, finishReason);
        if (balanced) {
          return JSON.parse(balanced);
        }
      }
    }
    throw initialErr instanceof Error
      ? initialErr
      : new Error('Response does not contain a valid JSON object.');
  }
}

function validateStage1Macro(raw: any): CreativePlanValidationError[] {
  const errors: CreativePlanValidationError[] = [];
  if (!raw || typeof raw !== 'object') {
    return [{ path: 'macro', message: 'Macro blueprint must be a JSON object.' }];
  }
  if (!raw.title || typeof raw.title !== 'string') {
    errors.push({ path: 'title', message: 'title is required.' });
  }
  if (!raw.logline || typeof raw.logline !== 'string') {
    errors.push({ path: 'logline', message: 'logline is required.' });
  }
  if (!raw.creativeDirection || typeof raw.creativeDirection !== 'object') {
    errors.push({ path: 'creativeDirection', message: 'creativeDirection object is required.' });
  } else {
    for (const k of [
      'artisticDirection',
      'visualStorytellingApproach',
      'cinematicLanguage',
      'overallCreativeConcept',
      'creativeThesisRationale',
    ]) {
      if (!raw.creativeDirection[k]) {
        errors.push({ path: `creativeDirection.${k}`, message: `${k} is required.` });
      }
    }
    if (!raw.creativeDirection.colorStrategy?.palette) {
      errors.push({ path: 'creativeDirection.colorStrategy.palette', message: 'palette is required.' });
    }
    if (!raw.creativeDirection.editingRhythm?.pacingProfile) {
      errors.push({ path: 'creativeDirection.editingRhythm.pacingProfile', message: 'pacingProfile is required.' });
    }
  }
  if (!raw.storyboard || typeof raw.storyboard !== 'object' || !raw.storyboard.narrativeArc) {
    errors.push({ path: 'storyboard', message: 'storyboard with narrativeArc and sceneCountRationale is required.' });
  }
  if (!Array.isArray(raw.sceneBeatSeeds) || raw.sceneBeatSeeds.length === 0) {
    errors.push({ path: 'sceneBeatSeeds', message: 'sceneBeatSeeds must contain >= 1 scene beat.' });
  }
  if (!raw.audioDirection || typeof raw.audioDirection !== 'object') {
    errors.push({ path: 'audioDirection', message: 'audioDirection object is required.' });
  } else if (!raw.audioDirection.overallAudioPhilosophy || !raw.audioDirection.musicDirection?.genreAndStyle) {
    errors.push({ path: 'audioDirection', message: 'audioDirection missing overallAudioPhilosophy or musicDirection.' });
  }
  return errors;
}

interface UsageAccumulator {
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  promptCacheHitTokens: number;
  promptCacheMissTokens: number;
  totalTokens: number;
  latencyMs: number;
  attempts: number;
  providerCalls: number;
  provider: string;
  requestedModel: string;
  returnedModel: string;
}

async function invokeValidatedJsonStep<T>(params: {
  provider: ILLMProvider;
  requestedModel: string;
  baseMessages: LLMMessage[];
  maxAttempts: number;
  temperature: number;
  timeoutMs: number;
  signal?: AbortSignal;
  acc: UsageAccumulator;
  validateFn: (parsed: any) => CreativePlanValidationError[];
  stepLabel: string;
}): Promise<T> {
  const { provider, requestedModel, baseMessages, maxAttempts, temperature, timeoutMs, signal, acc, validateFn, stepLabel } = params;
  let currentMessages = baseMessages;
  let lastErrors: CreativePlanValidationError[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      throw new CreativeBrainError('CANCELLED', `[${stepLabel}] Job cancelled before LLM attempt ${attempt}.`);
    }
    acc.attempts++;
    let llmResult: LLMCompletionResult;
    try {
      if (provider.generateCompletionWithUsage) {
        llmResult = await provider.generateCompletionWithUsage(currentMessages, true, {
          model: requestedModel,
          temperature: attempt === 1 ? temperature : 0.35,
          maxTokens: 16384,
          timeoutMs,
          signal,
          deferJsonValidation: true,
        });
      } else {
        const startedAt = Date.now();
        const content = await provider.generateCompletion(currentMessages, true, {
          model: requestedModel,
          temperature: attempt === 1 ? temperature : 0.35,
          maxTokens: 16384,
          timeoutMs,
          signal,
          deferJsonValidation: true,
        });
        llmResult = { content, latencyMs: Date.now() - startedAt };
      }
    } catch (err: any) {
      if (signal?.aborted || err?.name === 'AbortError') {
        throw new CreativeBrainError('CANCELLED', `[${stepLabel}] Job cancelled during LLM call.`);
      }
      lastErrors = [{ path: stepLabel, message: err?.message || String(err) }];
      if (attempt === maxAttempts) {
        throw new CreativeBrainError(
          'LLM_REQUEST_FAILED',
          `[${stepLabel}] LLM call failed after ${attempt} attempt(s): ${lastErrors[0].message}`,
          lastErrors
        );
      }
      continue;
    }

    const returnedModel = (llmResult.returnedModel ?? llmResult.model ?? '').trim();
    const stepReasoningTokens =
      Number(llmResult.usage?.completion_tokens_details?.reasoning_tokens) || 0;

    console.log(
      `[CreativeBrainService] [${stepLabel}] attempt=${attempt} requested_model=${requestedModel} returned_model=${returnedModel || '(missing)'} totalTokens=${llmResult.usage?.total_tokens ?? 0} reasoningTokens=${stepReasoningTokens} latencyMs=${llmResult.latencyMs ?? 0}`
    );

    if (!returnedModel || returnedModel !== requestedModel) {
      throw new CreativeBrainError(
        'MODEL_MISMATCH',
        `Model mismatch in ${stepLabel}: requested_model="${requestedModel}" but API returned_model="${returnedModel || '(missing)'}".`,
        {
          step: stepLabel,
          requested_model: requestedModel,
          returned_model: returnedModel || null,
        }
      );
    }

    const stepPrompt = llmResult.usage?.prompt_tokens || 0;
    const stepCacheHit = Math.min(
      stepPrompt,
      Number((llmResult.usage as any)?.prompt_cache_hit_tokens ?? (llmResult.usage as any)?.prompt_tokens_details?.cached_tokens ?? 0) || 0
    );
    const stepCacheMiss =
      Number((llmResult.usage as any)?.prompt_cache_miss_tokens ?? Math.max(0, stepPrompt - stepCacheHit)) || 0;

    acc.promptTokens += stepPrompt;
    acc.completionTokens += llmResult.usage?.completion_tokens || 0;
    acc.reasoningTokens += stepReasoningTokens;
    acc.promptCacheHitTokens = (acc.promptCacheHitTokens || 0) + stepCacheHit;
    acc.promptCacheMissTokens = (acc.promptCacheMissTokens || 0) + stepCacheMiss;
    acc.totalTokens += llmResult.usage?.total_tokens || 0;
    acc.latencyMs += llmResult.latencyMs || 0;
    acc.providerCalls = (acc.providerCalls || 0) + 1;
    acc.returnedModel = returnedModel;
    if (llmResult.provider) acc.provider = llmResult.provider;

    let parsed: any;
    try {
      parsed = parseJsonSafely(llmResult.content, llmResult.finishReason);
    } catch (parseErr: any) {
      lastErrors = [{ path: `${stepLabel}.json`, message: parseErr?.message || 'Malformed JSON output' }];
      if (attempt < maxAttempts) {
        currentMessages = CreativeBrainPromptBuilder.buildRepairMessages(
          baseMessages,
          llmResult.content,
          lastErrors
        );
        continue;
      }
      throw new CreativeBrainError(
        'SCHEMA_VALIDATION_FAILED',
        `[${stepLabel}] Output was not valid JSON after ${attempt} attempt(s): ${lastErrors[0].message}`,
        lastErrors
      );
    }

    const errors = validateFn(parsed);
    if (errors.length === 0) {
      return parsed as T;
    }

    lastErrors = errors;
    if (attempt < maxAttempts) {
      currentMessages = CreativeBrainPromptBuilder.buildRepairMessages(
        baseMessages,
        llmResult.content,
        errors
      );
      continue;
    }

    throw new CreativeBrainError(
      'SCHEMA_VALIDATION_FAILED',
      `[${stepLabel}] Failed schema validation after ${attempt} attempt(s): ${errors
        .map((e) => `${e.path}: ${e.message}`)
        .join('; ')}`,
      errors
    );
  }

  throw new CreativeBrainError('SCHEMA_VALIDATION_FAILED', `[${stepLabel}] Exhausted retries.`, lastErrors);
}

function normalizeTimedBeatsToTargetDuration(
  rawSeeds: Stage1SceneBeatSeed[],
  targetDurationSec: number
): { timedBeats: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>; totalDurationSec: number } {
  const safeTarget = Math.max(5, Math.round(Number(targetDurationSec) * 100) / 100);
  const sanitizedDurations = rawSeeds.map((beat) =>
    typeof beat?.durationSec === 'number' && Number.isFinite(beat.durationSec) && beat.durationSec > 0
      ? Math.round(beat.durationSec * 100) / 100
      : 4.0
  );

  const rawSum = sanitizedDurations.reduce((a, b) => a + b, 0);
  let finalDurations = [...sanitizedDurations];

  if (finalDurations.length > 0 && (Math.abs(rawSum - safeTarget) > 0.05 || rawSum <= 0)) {
    const scale = rawSum > 0 ? safeTarget / rawSum : 1;
    const minBeatDur = finalDurations.length * 1.8 <= safeTarget ? 1.8 : safeTarget / finalDurations.length;
    finalDurations = sanitizedDurations.map((d) =>
      Math.max(minBeatDur, Math.round(d * scale * 100) / 100)
    );
    // If minBeatDur clamping pushed sum above safeTarget, scale proportionally down smoothly
    const clampedSum = finalDurations.reduce((a, b) => a + b, 0);
    if (Math.abs(clampedSum - safeTarget) > 0.05 && clampedSum > 0) {
      const fineScale = safeTarget / clampedSum;
      finalDurations = finalDurations.map((d) => Math.max(0.8, Math.round(d * fineScale * 100) / 100));
    }
    // Absorb any 0.01s rounding remainder on the longest beat so the sum is exact
    const adjustedSum = Math.round(finalDurations.reduce((a, b) => a + b, 0) * 100) / 100;
    const remainder = Math.round((safeTarget - adjustedSum) * 100) / 100;
    if (Math.abs(remainder) > 0) {
      let adjustIdx = finalDurations.length - 1;
      let maxVal = -1;
      finalDurations.forEach((d, idx) => {
        if (d > maxVal) {
          maxVal = d;
          adjustIdx = idx;
        }
      });
      finalDurations[adjustIdx] = Math.max(0.8, Math.round((finalDurations[adjustIdx] + remainder) * 100) / 100);
    }
  }

  let cursor = 0;
  const timedBeats = rawSeeds.map((beat, idx) => {
    const dur = finalDurations[idx] ?? 4.0;
    const startTimeSec = Math.round(cursor * 100) / 100;
    const endTimeSec =
      idx === rawSeeds.length - 1 ? safeTarget : Math.round((cursor + dur) * 100) / 100;
    const exactDur = Math.max(0.5, Math.round((endTimeSec - startTimeSec) * 100) / 100);
    cursor = endTimeSec;
    return {
      ...beat,
      sceneNumber: idx + 1,
      durationSec: exactDur,
      startTimeSec,
      endTimeSec,
    };
  });

  return { timedBeats, totalDurationSec: safeTarget };
}

export class CreativeBrainService {
  /**
   * Generates a complete, schema-validated CreativeProductionPlan using the configured real LLM.
   */
  public static async generateProductionPlan(
    rawInput: CreativeBriefInput,
    options?: {
      maxAttempts?: number;
      temperature?: number;
      timeoutMs?: number;
      requestedModel?: string;
      provider?: ILLMProvider;
      signal?: AbortSignal;
      onEvent?: (ev: CreativeBrainProgressEvent) => Promise<void> | void;
      resumeCheckpoint?: CreativeBrainPlanCheckpoint | null;
    }
  ): Promise<GenerateProductionPlanResult> {
    const brief = (rawInput.brief || '').trim();
    if (!brief || brief.length < 5) {
      throw new CreativeBrainError(
        'INVALID_INPUT',
        'A descriptive video brief (at least 5 characters) is required.'
      );
    }

    if (options?.signal?.aborted) {
      throw new CreativeBrainError('CANCELLED', 'Creative plan generation cancelled.');
    }

    const apiKey = process.env.DEEPSEEK_API_KEY || '';
    if (!options?.provider && (!apiKey || apiKey === 'dummy' || !apiKey.startsWith('sk-'))) {
      throw new CreativeBrainError(
        'PROVIDER_NOT_CONFIGURED',
        'DEEPSEEK_API_KEY is missing or invalid in server configuration. Real AI model inference is required.'
      );
    }

    const input: CreativeBriefInput = {
      ...rawInput,
      brief,
      targetAudience: (rawInput.targetAudience || '').trim() || 'General target audience implied by brief',
      videoPurpose: (rawInput.videoPurpose || '').trim() || 'Strategic storytelling & audience engagement',
      durationSec: Math.max(5, Math.min(300, Number(rawInput.durationSec) || 30)),
      platform: (rawInput.platform || '').trim() || 'youtube',
      aspectRatio: rawInput.aspectRatio || '16:9',
      language: rawInput.language || 'auto',
    };

    const provider = options?.provider || LLMProviderFactory.getProvider();
    const requestedModel = (options?.requestedModel || resolveCreativeBrainModel()).trim();
    const maxAttempts = Math.max(1, Math.min(3, options?.maxAttempts ?? 3));
    const temperature = typeof options?.temperature === 'number' ? options.temperature : 0.65;
    const timeoutMs = typeof options?.timeoutMs === 'number' ? options.timeoutMs : 180000;

    const resume = options?.resumeCheckpoint || null;
    const acc: UsageAccumulator = resume?.acc
      ? {
          ...resume.acc,
          promptCacheHitTokens: resume.acc.promptCacheHitTokens || 0,
          promptCacheMissTokens: resume.acc.promptCacheMissTokens || 0,
          providerCalls: resume.acc.providerCalls || resume.acc.attempts || 0,
          requestedModel,
        }
      : {
          promptTokens: 0,
          completionTokens: 0,
          reasoningTokens: 0,
          promptCacheHitTokens: 0,
          promptCacheMissTokens: 0,
          totalTokens: 0,
          latencyMs: 0,
          attempts: 0,
          providerCalls: 0,
          provider: 'deepseek',
          requestedModel,
          returnedModel: '',
        };

    let macro: Stage1MacroOutput;
    let timeCursor: number;
    let timedBeats: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>;
    const expandedScenes: CreativeScenePlan[] = resume?.expandedScenes ? [...resume.expandedScenes] : [];

    if (resume?.macro && Array.isArray(resume.timedBeats) && resume.timedBeats.length > 0) {
      macro = resume.macro;
      const resumeLastEnd = resume.timedBeats[resume.timedBeats.length - 1]?.endTimeSec || 0;
      if (Math.abs(resumeLastEnd - input.durationSec) > 0.05) {
        const normalized = normalizeTimedBeatsToTargetDuration(resume.timedBeats, input.durationSec);
        timedBeats = normalized.timedBeats;
        timeCursor = normalized.totalDurationSec;
      } else {
        timedBeats = resume.timedBeats;
        timeCursor = resume.timeCursor || resumeLastEnd || input.durationSec;
      }
    } else {
      await options?.onEvent?.({
        stage: 'vision_started',
        completedScenes: 0,
        totalScenes: 0,
        detailAr: 'بناء الرؤية الإبداعية وتوزيع المشاهد...',
        detailEn: 'Crafting overall creative direction and beat architecture...',
      });

      // Stage 1: Macro Creative Direction + Dynamic Storyboard Beats + Global Audio Direction
      const macroMessages = CreativeBrainPromptBuilder.buildMacroPlanningMessages(input);
      macro = await invokeValidatedJsonStep<Stage1MacroOutput>({
        provider,
        requestedModel,
        baseMessages: macroMessages,
        maxAttempts,
        temperature,
        timeoutMs,
        signal: options?.signal,
        acc,
        validateFn: validateStage1Macro,
        stepLabel: 'Stage1_MacroDirection',
      });

      // Normalize beat durations to match the exact requested video duration
      const normalized = normalizeTimedBeatsToTargetDuration(macro.sceneBeatSeeds, input.durationSec);
      timedBeats = normalized.timedBeats;
      timeCursor = normalized.totalDurationSec;

      await options?.onEvent?.({
        stage: 'vision_completed',
        completedScenes: 0,
        totalScenes: timedBeats.length,
        progressPercent: 100,
        detailAr: `تم تحديد الرؤية الإبداعية (${timedBeats.length} مشاهد)`,
        detailEn: `Creative vision established (${timedBeats.length} scenes)`,
        checkpoint: {
          macro,
          timedBeats,
          timeCursor,
          expandedScenes: [],
          acc: { ...acc },
        },
      });
    }

    await options?.onEvent?.({
      stage: 'storyboard_started',
      completedScenes: expandedScenes.length,
      totalScenes: timedBeats.length,
      progressPercent: Math.round((expandedScenes.length / Math.max(1, timedBeats.length)) * 100),
      detailAr: `تصميم تفاصيل المشاهد (${expandedScenes.length}/${timedBeats.length})...`,
      detailEn: `Designing storyboard scenes (${expandedScenes.length}/${timedBeats.length})...`,
    });

    // Stage 2: Expand remaining beats in safe batches so token ceilings are never hit
    for (let i = expandedScenes.length; i < timedBeats.length; i += SCENE_BATCH_SIZE) {
      if (options?.signal?.aborted) {
        throw new CreativeBrainError('CANCELLED', 'Creative plan generation cancelled between batches.');
      }
      const batch = timedBeats.slice(i, i + SCENE_BATCH_SIZE);
      const priorScenesSummary = expandedScenes.map((sc) => ({
        sceneNumber: sc.sceneNumber,
        compositionRole: sc.artDirection?.compositionRole,
        environmentSetting: sc.artDirection?.environmentSetting || sc.layoutDecisions?.compositionApproach,
        visualMetaphor: sc.artDirection?.visualMetaphor,
        negativeSpaceZone: sc.artDirection?.negativeSpaceZone,
        assetKinds: Array.from(new Set((sc.requiredAssets || []).map((r) => r.assetKind))),
      }));
      const batchMessages = CreativeBrainPromptBuilder.buildSceneBatchMessages({
        input,
        macro,
        beatBatch: batch,
        priorScenesSummary,
      });

      const batchOut = await invokeValidatedJsonStep<{ scenes: CreativeScenePlan[] }>({
        provider,
        requestedModel,
        baseMessages: batchMessages,
        maxAttempts,
        temperature: Math.min(0.65, temperature),
        timeoutMs,
        signal: options?.signal,
        acc,
        stepLabel: `Stage2_Scenes_${i + 1}_to_${i + batch.length}`,
        validateFn: (parsed) => {
          if (!parsed || !Array.isArray(parsed.scenes) || parsed.scenes.length !== batch.length) {
            return [
              {
                path: 'scenes',
                message: `Expected scenes array of exact length ${batch.length}, got ${Array.isArray(parsed?.scenes) ? parsed.scenes.length : 0}.`,
              },
            ];
          }
          const errs: CreativePlanValidationError[] = [];
          parsed.scenes.forEach((sc: any, idx: number) => {
            if (!sc?.visualConcept) errs.push({ path: `scenes[${idx}].visualConcept`, message: 'visualConcept missing' });
            if (!sc?.layoutDecisions?.compositionApproach)
              errs.push({ path: `scenes[${idx}].layoutDecisions.compositionApproach`, message: 'compositionApproach missing' });
            if (!Array.isArray(sc?.layoutDecisions?.spatialZones) || sc.layoutDecisions.spatialZones.length === 0)
              errs.push({ path: `scenes[${idx}].layoutDecisions.spatialZones`, message: 'spatialZones required' });
            if (!Array.isArray(sc?.requiredAssets) || sc.requiredAssets.length === 0)
              errs.push({ path: `scenes[${idx}].requiredAssets`, message: 'requiredAssets required' });
            if (!Array.isArray(sc?.layeringAndDepth?.layers) || sc.layeringAndDepth.layers.length === 0)
              errs.push({ path: `scenes[${idx}].layeringAndDepth.layers`, message: 'layers required' });
            if (!sc?.cameraMovement?.movementType || !sc?.cameraMovement?.motionPathDescription)
              errs.push({ path: `scenes[${idx}].cameraMovement`, message: 'cameraMovement incomplete' });
            if (!sc?.textAndTypography?.typographyDirection?.fontPairingMood)
              errs.push({ path: `scenes[${idx}].textAndTypography`, message: 'typographyDirection missing' });
            if (!Array.isArray(sc?.animationInstructions?.timingBeats) || sc.animationInstructions.timingBeats.length === 0)
              errs.push({ path: `scenes[${idx}].animationInstructions.timingBeats`, message: 'timingBeats required' });
            if (!sc?.transitionToNext?.type || !sc?.transitionToNext?.motivatedBy)
              errs.push({ path: `scenes[${idx}].transitionToNext`, message: 'transitionToNext incomplete' });
            if (!sc?.audioInstructions?.narration || !sc?.audioInstructions?.musicCue || !Array.isArray(sc?.audioInstructions?.soundEffects))
              errs.push({ path: `scenes[${idx}].audioInstructions`, message: 'audioInstructions incomplete' });
            if (!sc?.creativeRationale)
              errs.push({ path: `scenes[${idx}].creativeRationale`, message: 'creativeRationale required' });
          });
          return errs;
        },
      });

      batchOut.scenes.forEach((sc, bIdx) => {
        const refBeat = batch[bIdx];
        expandedScenes.push({
          ...sc,
          sceneId: sc.sceneId?.trim() || `scene_${String(refBeat.sceneNumber).padStart(2, '0')}`,
          sceneNumber: refBeat.sceneNumber,
          durationSec: refBeat.durationSec,
          startTimeSec: refBeat.startTimeSec,
          endTimeSec: refBeat.endTimeSec,
        });
      });

      await options?.onEvent?.({
        stage: 'storyboard_progress',
        completedScenes: expandedScenes.length,
        totalScenes: timedBeats.length,
        progressPercent: Math.round((expandedScenes.length / Math.max(1, timedBeats.length)) * 100),
        detailAr: `تصميم تفاصيل المشاهد (${expandedScenes.length}/${timedBeats.length})`,
        detailEn: `Designed ${expandedScenes.length} of ${timedBeats.length} storyboard scenes`,
        checkpoint: {
          macro,
          timedBeats,
          timeCursor,
          expandedScenes: [...expandedScenes],
          acc: { ...acc },
        },
      });
    }

    await options?.onEvent?.({
      stage: 'storyboard_completed',
      completedScenes: expandedScenes.length,
      totalScenes: timedBeats.length,
      progressPercent: 100,
      detailAr: `اكتمل تصميم ${expandedScenes.length} مشاهد بنجاح`,
      detailEn: `Completed storyboard for ${expandedScenes.length} scenes`,
    });

    const { language, textDirection } = resolveLanguageAndDirection(input.brief, input.language);
    const resolution = resolveCanvasGeometry(input.aspectRatio);
    const planId = `cp_v1_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const totalDurationSec = Math.round(timeCursor * 100) / 100;

    const finalPlan: CreativeProductionPlan = {
      schemaVersion: CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION,
      planId,
      createdAt: new Date().toISOString(),
      title: macro.title.trim(),
      logline: macro.logline.trim(),
      briefSummary: (macro.briefSummary || input.brief).trim(),
      language:
        macro.language === 'ar' || macro.language === 'en' || macro.language === 'bilingual'
          ? macro.language
          : language,
      textDirection:
        macro.textDirection === 'rtl' || macro.textDirection === 'ltr'
          ? macro.textDirection
          : textDirection,
      platform: (macro.platform || input.platform).trim(),
      aspectRatio: input.aspectRatio,
      resolution,
      requestedDurationSec: input.durationSec,
      totalDurationSec,
      modelAttribution: {
        provider: acc.provider,
        model: acc.returnedModel,
        requestedModel: acc.requestedModel,
        returnedModel: acc.returnedModel,
        promptTokens: acc.promptTokens || undefined,
        completionTokens: acc.completionTokens || undefined,
        reasoningTokens: acc.reasoningTokens || undefined,
        totalTokens: acc.totalTokens || undefined,
        latencyMs: acc.latencyMs,
        attempts: acc.attempts,
      },
      creativeDirection: macro.creativeDirection,
      storyboard: {
        ...macro.storyboard,
        sceneCount: expandedScenes.length,
      },
      scenes: expandedScenes,
      audioDirection: macro.audioDirection,
      downstreamIntegrationPath: {
        assetRequirementsCount: 0,
        recommendedSceneCompilerMode: 'freeform_ai_scene_compiler',
        timelineLayerMapping: {
          visualTrack: 'Layer 0 — Visual Background & Hero Footage/Stills',
          graphicsAndTypographyTrack: 'Layer 1 — Freeform Motion Graphics & Spatial Typography',
          voiceoverTrack: 'Layer 2 — Voiceover Narration Track',
          musicBedTrack: 'Layer 3 — Dynamic Music Score with Sidechain Ducking',
          sfxTrack: 'Layer 4 — Sonic Transitions & Punctuation SFX',
        },
        notes:
          'Phase 1 CreativeProductionPlan generated via two-stage AI orchestration (Macro Direction + Batched Scene Design) and ready for downstream Asset Intelligence & Scene Compiler integration.',
      },
    };

    finalPlan.downstreamIntegrationPath.assetRequirementsCount =
      extractAssetRequirements(finalPlan).length;

    const validation = validateCreativeProductionPlan(finalPlan);
    if (!validation.valid) {
      throw new CreativeBrainError(
        'SCHEMA_VALIDATION_FAILED',
        `Assembled CreativeProductionPlan failed final validation: ` +
          validation.errors.map((e) => `${e.path}: ${e.message}`).join('; '),
        validation.errors
      );
    }

    const plannedCalls = 1 + Math.ceil(Math.max(1, expandedScenes.length) / SCENE_BATCH_SIZE);
    return {
      plan: finalPlan,
      validation,
      attempts: acc.attempts,
      telemetry: {
        promptTokens: acc.promptTokens,
        completionTokens: acc.completionTokens,
        reasoningTokens: acc.reasoningTokens,
        promptCacheHitTokens: acc.promptCacheHitTokens || 0,
        promptCacheMissTokens: acc.promptCacheMissTokens || 0,
        totalTokens: acc.totalTokens,
        providerCalls: acc.providerCalls || acc.attempts,
        retryCount: Math.max(0, (acc.providerCalls || acc.attempts) - plannedCalls),
        latencyMs: acc.latencyMs,
        requestedModel: acc.requestedModel,
        returnedModel: acc.returnedModel,
      },
    };
  }

  /**
   * Scene-Level Revision (Cost Optimization):
   * Re-evaluates ONLY the requested scene number using DeepSeek V4 Pro while preserving
   * Stage 1 macro direction and all unaffected scenes intact.
   */
  static async reviseSingleScene(params: {
    existingPlan: CreativeProductionPlan;
    input: CreativeBriefInput;
    sceneNumber: number;
    revisionInstruction: string;
    signal?: AbortSignal;
    provider?: ILLMProvider;
  }): Promise<GenerateProductionPlanResult> {
    const { existingPlan, input, sceneNumber, revisionInstruction, signal } = params;
    const targetIdx = existingPlan.scenes.findIndex((s) => s.sceneNumber === sceneNumber);
    if (targetIdx < 0) {
      throw new CreativeBrainError('INVALID_INPUT', `Scene #${sceneNumber} does not exist in the current plan.`);
    }

    const provider = params.provider || LLMProviderFactory.getProvider();
    const requestedModel = resolveCreativeBrainModel();
    const targetScene = existingPlan.scenes[targetIdx];
    const acc: UsageAccumulator = {
      promptTokens: 0,
      completionTokens: 0,
      reasoningTokens: 0,
      promptCacheHitTokens: 0,
      promptCacheMissTokens: 0,
      totalTokens: 0,
      latencyMs: 0,
      attempts: 0,
      providerCalls: 0,
      provider: 'deepseek',
      requestedModel,
      returnedModel: '',
    };

    const macro: Stage1MacroOutput = {
      title: existingPlan.title,
      logline: existingPlan.logline,
      briefSummary: existingPlan.briefSummary,
      language: existingPlan.language,
      textDirection: existingPlan.textDirection,
      platform: existingPlan.platform,
      totalDurationSec: existingPlan.totalDurationSec,
      creativeDirection: existingPlan.creativeDirection,
      storyboard: existingPlan.storyboard,
      audioDirection: existingPlan.audioDirection,
      sceneBeatSeeds: [
        {
          sceneNumber: targetScene.sceneNumber,
          title: targetScene.title,
          narrativeRole: targetScene.narrativeRole,
          objective: `${targetScene.objective} — USER REVISION: ${revisionInstruction.trim()}`,
          durationSec: targetScene.durationSec,
          visualSeed: `${targetScene.visualConcept} (Apply revision: ${revisionInstruction.trim()})`,
        },
      ],
    };

    const batchMessages = CreativeBrainPromptBuilder.buildSceneBatchMessages({
      input,
      macro,
      beatBatch: [
        {
          ...macro.sceneBeatSeeds[0],
          startTimeSec: targetScene.startTimeSec,
          endTimeSec: targetScene.endTimeSec,
        },
      ],
    });

    const batchResult = await invokeValidatedJsonStep<{ scenes: CreativeScenePlan[] }>({
      provider,
      requestedModel,
      baseMessages: batchMessages,
      maxAttempts: 2,
      temperature: 0.55,
      timeoutMs: 120000,
      signal,
      acc,
      validateFn: (parsed) => {
        if (!parsed || !Array.isArray(parsed.scenes) || parsed.scenes.length !== 1) {
          return [{ path: 'scenes', message: 'Expected exactly 1 revised scene object.' }];
        }
        const sc = parsed.scenes[0];
        const errs: CreativePlanValidationError[] = [];
        if (!sc?.visualConcept) errs.push({ path: 'scenes[0].visualConcept', message: 'visualConcept missing' });
        if (!sc?.layoutDecisions?.compositionApproach)
          errs.push({ path: 'scenes[0].layoutDecisions.compositionApproach', message: 'compositionApproach missing' });
        if (!Array.isArray(sc?.layoutDecisions?.spatialZones) || sc.layoutDecisions.spatialZones.length === 0)
          errs.push({ path: 'scenes[0].layoutDecisions.spatialZones', message: 'spatialZones required' });
        return errs;
      },
      stepLabel: `SingleSceneRevision_Scene_${sceneNumber}`,
    });

    const revisedScene: CreativeScenePlan = {
      ...batchResult.scenes[0],
      sceneId: targetScene.sceneId,
      sceneNumber: targetScene.sceneNumber,
      durationSec: targetScene.durationSec,
      startTimeSec: targetScene.startTimeSec,
      endTimeSec: targetScene.endTimeSec,
    };

    const updatedScenes = existingPlan.scenes.map((sc, idx) => (idx === targetIdx ? revisedScene : sc));
    const updatedPlan: CreativeProductionPlan = {
      ...existingPlan,
      planId: `cp_v1_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      createdAt: new Date().toISOString(),
      requestedDurationSec:
        existingPlan.requestedDurationSec ?? input.durationSec ?? existingPlan.totalDurationSec,
      totalDurationSec:
        existingPlan.requestedDurationSec ?? existingPlan.totalDurationSec,
      scenes: updatedScenes,
      modelAttribution: {
        provider: acc.provider,
        model: acc.returnedModel,
        requestedModel: acc.requestedModel,
        returnedModel: acc.returnedModel,
        promptTokens: acc.promptTokens || undefined,
        completionTokens: acc.completionTokens || undefined,
        reasoningTokens: acc.reasoningTokens || undefined,
        totalTokens: acc.totalTokens || undefined,
        latencyMs: acc.latencyMs,
        attempts: acc.attempts,
      },
    };
    updatedPlan.downstreamIntegrationPath.assetRequirementsCount = extractAssetRequirements(updatedPlan).length;

    const validation = validateCreativeProductionPlan(updatedPlan);
    return {
      plan: updatedPlan,
      validation,
      attempts: acc.attempts,
      telemetry: {
        promptTokens: acc.promptTokens,
        completionTokens: acc.completionTokens,
        reasoningTokens: acc.reasoningTokens,
        promptCacheHitTokens: acc.promptCacheHitTokens,
        promptCacheMissTokens: acc.promptCacheMissTokens,
        totalTokens: acc.totalTokens,
        providerCalls: acc.providerCalls,
        retryCount: Math.max(0, acc.providerCalls - 1),
        latencyMs: acc.latencyMs,
        requestedModel: acc.requestedModel,
        returnedModel: acc.returnedModel,
      },
    };
  }

  /**
   * Optional bounded Phase 4 DeepSeek V4 Pro motion enricher:
   * Only runs when a plan's scenes are underspecified (missing camera motion path or animation timingBeats).
   * Enforces deepseek-v4-pro strictly with zero Flash downgrade fallback.
   */
  static async enrichMotionDirectivesIfUnderspecified(
    plan: CreativeProductionPlan
  ): Promise<{ plan: CreativeProductionPlan; enrichedSceneIds: string[] }> {
    const underspecified = (plan.scenes || []).filter(
      (sc) =>
        !sc.cameraMovement?.motionPathDescription?.trim() ||
        !Array.isArray(sc.animationInstructions?.timingBeats) ||
        sc.animationInstructions.timingBeats.length === 0
    );

    if (underspecified.length === 0) {
      return { plan, enrichedSceneIds: [] };
    }

    const apiKey = process.env.DEEPSEEK_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || !apiKey.startsWith('sk-')) {
      throw new CreativeBrainError(
        'PROVIDER_NOT_CONFIGURED',
        'DEEPSEEK_API_KEY is missing or invalid in server configuration. Real AI model inference is required.'
      );
    }

    const requestedModel = resolveCreativeBrainModel();
    const provider = LLMProviderFactory.getProvider();
    if (!provider) {
      throw new CreativeBrainError(
        'PROVIDER_NOT_CONFIGURED',
        `DeepSeek provider is not configured for Phase 4 motion enrichment (${requestedModel}).`
      );
    }

    const updatedPlan = structuredClone(plan);
    const enrichedSceneIds: string[] = [];
    const acc: UsageAccumulator = {
      promptTokens: 0,
      completionTokens: 0,
      reasoningTokens: 0,
      promptCacheHitTokens: 0,
      promptCacheMissTokens: 0,
      totalTokens: 0,
      latencyMs: 0,
      attempts: 0,
      providerCalls: 0,
      provider: 'deepseek',
      requestedModel,
      returnedModel: '',
    };

    const targetIds = new Set(underspecified.map((s) => s.sceneId));
    const enrichmentRes = await invokeValidatedJsonStep<{
      scenes: Array<{
        sceneId: string;
        cameraMovement: CreativeScenePlan['cameraMovement'];
        animationInstructions: CreativeScenePlan['animationInstructions'];
      }>;
    }>({
      provider,
      requestedModel,
      baseMessages: [
        {
          role: 'system',
          content:
            'You are a senior motion graphics director. Return strict JSON `{ "scenes": [{ "sceneId", "cameraMovement": { "movementType", "framing", "motionPathDescription", "speedCurve", "intensity" }, "animationInstructions": { "choreographyConcept", "timingBeats": [{ "offsetSec", "durationSec", "target", "action", "easingFeel" }], "continuousMotionNotes" } }] }` tailored to each scene narrative.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            title: plan.title,
            targetScenes: underspecified.map((s) => ({
              sceneId: s.sceneId,
              sceneNumber: s.sceneNumber,
              durationSec: s.durationSec,
              narrativeRole: s.narrativeRole,
              visualConcept: s.visualConcept,
              headline: s.textAndTypography?.headline?.text,
            })),
          }),
        },
      ],
      maxAttempts: 2,
      temperature: 0.45,
      timeoutMs: 60000,
      acc,
      validateFn: (parsed) =>
        Array.isArray(parsed?.scenes)
          ? []
          : [{ path: 'scenes', message: 'scenes array is required for motion enrichment.' }],
      stepLabel: 'Phase4MotionEnrich',
    });

    for (const item of enrichmentRes.scenes || []) {
      if (!targetIds.has(item.sceneId)) continue;
      const targetScene = updatedPlan.scenes.find((s) => s.sceneId === item.sceneId);
      if (targetScene) {
        if (item.cameraMovement?.motionPathDescription) {
          targetScene.cameraMovement = item.cameraMovement;
        }
        if (item.animationInstructions?.timingBeats?.length) {
          targetScene.animationInstructions = item.animationInstructions;
        }
        enrichedSceneIds.push(item.sceneId);
      }
    }

    return { plan: updatedPlan, enrichedSceneIds };
  }

  /**
   * Compiles an existing validated CreativeProductionPlan into editable Remotion-ready
   * MotionGraphicsDocuments without performing additional LLM calls.
   */
  static compileProductionPlan(
    plan: CreativeProductionPlan,
    options?: CompileSceneOptions
  ): CompiledCreativeProject {
    return SceneCompiler.compileProductionPlan(plan, options);
  }

  /**
   * End-to-end orchestration: runs DeepSeek V4 Pro Creative Brain planning and compiles
   * the resulting plan directly into Remotion-ready editable scene documents.
   */
  static async generateAndCompileProductionPlan(
    input: CreativeBriefInput,
    compileOptions?: CompileSceneOptions
  ): Promise<{
    plan: CreativeProductionPlan;
    compiledProject: CompiledCreativeProject;
    validation: CreativePlanValidationResult;
    attempts: number;
  }> {
    const generated = await CreativeBrainService.generateProductionPlan(input);
    const resolvedAssetsMap = { ...(compileOptions?.resolvedAssets || {}) };
    if (Array.isArray(input.availableAssets)) {
      for (const asset of input.availableAssets) {
        if (asset.url && !resolvedAssetsMap[asset.id]) {
          resolvedAssetsMap[asset.id] = {
            assetId: asset.id,
            url: asset.url,
            mediaType: asset.mediaType,
            name: asset.name,
          };
        }
      }
    }

    const compiledProject = SceneCompiler.compileProductionPlan(generated.plan, {
      ...compileOptions,
      resolvedAssets: resolvedAssetsMap,
    });

    return {
      plan: generated.plan,
      compiledProject,
      validation: generated.validation,
      attempts: generated.attempts,
    };
  }
}
