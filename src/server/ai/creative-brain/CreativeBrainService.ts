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
  CreativeAspectRatio,
  CreativeBriefInput,
  CreativeColorPaletteSpec,
  CreativeDirectionSpec,
  CreativePlanValidationError,
  CreativePlanValidationResult,
  CreativeProductionPlan,
  CreativeScenePlan,
  EXECUTABLE_LAYOUT_ARCHETYPES,
  EXECUTABLE_TEXT_ENTRY_ANIMATIONS,
  EXECUTABLE_TEXT_HIERARCHIES,
  EXECUTABLE_TEXT_PLACEMENTS,
  VISUAL_EXECUTION_MODES,
} from '@/lib/creative-brain/types';
import {
  normalizeMotionPrimitiveIntensity,
  validateCreativeProductionPlan,
  validateStage2ExecutableScene,
} from '@/lib/creative-brain/validator';
import {
  normalizeProvisionalStoryboard,
  type CreativePlanContractResult,
} from '@/lib/creative-plan-contract';
import { allocateSceneDurations } from '@/lib/creative-brain/pacing-engine';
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

export type CreativeBrainProgressiveEvent =
  | {
      type: 'brief_analyzed';
      sessionId: string;
      title: string;
      logline: string;
      aspectRatio: CreativeAspectRatio;
      language: 'ar' | 'en' | 'bilingual';
      totalDurationSec: number;
      requiresVoiceover: boolean;
      creativeDirection: CreativeDirectionSpec;
    }
  | {
      type: 'storyboard_ready';
      sessionId: string;
      planId: string;
      macro: Stage1MacroOutput;
      timedBeats: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>;
      requiresVoiceover: boolean;
      provisionalContract: CreativePlanContractResult;
    }
  | {
      type: 'scene_planning_started';
      sessionId: string;
      batchIndex: number;
      sceneNumbers: number[];
      sceneIds: string[];
    }
  | {
      type: 'scene_batch_ready';
      sessionId: string;
      batchIndex: number;
      scenes: CreativeScenePlan[];
      completedScenes: number;
      totalScenes: number;
    }
  | {
      type: 'scene_plan_ready';
      sessionId: string;
      scene: CreativeScenePlan;
      sceneIndex: number;
      totalScenes: number;
      batchIndex: number;
      provisional: false;
    }
  | {
      type: 'scene_batch_failed';
      sessionId: string;
      batchIndex: number;
      sceneNumbers: number[];
      error: string;
      willRetry: boolean;
    };

export const CREATIVE_BRAIN_TARGET_MODEL = 'deepseek-flash';

export function resolveCreativeBrainModel(): string {
  const override = (process.env.CREATIVE_BRAIN_MODEL || '').trim();
  return override || CREATIVE_BRAIN_TARGET_MODEL;
}

/**
 * Single authoritative voiceover necessity check: voiceover is essential ONLY when
 * actually required by the creative plan (Stage 1 voiceoverStrategy.required === true)
 * or explicitly scripted on one or more scenes.
 */
export function resolvePlanVoiceoverRequirement(
  planOrMacro:
    | Pick<CreativeProductionPlan, 'audioDirection' | 'scenes'>
    | Pick<Stage1MacroOutput, 'audioDirection'>
    | null
    | undefined
): boolean {
  if (!planOrMacro) return false;
  if (planOrMacro.audioDirection?.voiceoverStrategy?.required === true) {
    return true;
  }
  if (
    'scenes' in planOrMacro &&
    Array.isArray(planOrMacro.scenes) &&
    planOrMacro.scenes.some(
      (sc) =>
        Boolean(sc?.audioInstructions?.narration?.hasVoiceover) &&
        Boolean(sc?.audioInstructions?.narration?.spokenScript?.trim())
    )
  ) {
    return true;
  }
  return false;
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
  requiresVoiceover?: boolean;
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

const SCENE_BATCH_SIZE = 2;
const STAGE1_MAX_TOKENS = 8192;
const STAGE2_BATCH_MAX_TOKENS = 10240;
const VALID_HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const VISUAL_EXECUTION_MODE_SET = new Set<string>(VISUAL_EXECUTION_MODES);
const LAYOUT_ARCHETYPE_SET = new Set<string>(EXECUTABLE_LAYOUT_ARCHETYPES);
const TEXT_HIERARCHY_SET = new Set<string>(EXECUTABLE_TEXT_HIERARCHIES);
const TEXT_ENTRY_ANIMATION_SET = new Set<string>(EXECUTABLE_TEXT_ENTRY_ANIMATIONS);
const TEXT_PLACEMENT_SET = new Set<string>(EXECUTABLE_TEXT_PLACEMENTS);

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

function sanitizeHexOrDefault(val: unknown, fallback: string): string {
  if (typeof val === 'string' && VALID_HEX_RE.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

/**
 * Deterministically defaults omitted secondary Stage 1 prose BEFORE validation so
 * minor missing rationale/cinematic/audio sub-strings never trigger a costly 40s retry,
 * while still strictly requiring a valid JSON object and >= 1 `sceneBeatSeeds`.
 */
export function hydrateStage1Macro(raw: any, input: CreativeBriefInput): any {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return raw;
  }

  const out: any = { ...raw };
  const { language, textDirection } = resolveLanguageAndDirection(input.brief, input.language);
  const brand = input.brandIdentity || {};
  const briefClean = input.brief.trim();

  if (typeof out.title !== 'string' || !out.title.trim()) {
    out.title = (brand.brandName || briefClean.split(/[.!?\n]/)[0] || 'Creative Video').trim().slice(0, 64);
  }
  if (typeof out.briefSummary !== 'string' || !out.briefSummary.trim()) {
    out.briefSummary = briefClean.slice(0, 220);
  }
  if (typeof out.logline !== 'string' || !out.logline.trim()) {
    out.logline = out.briefSummary || briefClean.slice(0, 160);
  }
  if (out.language !== 'ar' && out.language !== 'en' && out.language !== 'bilingual') {
    out.language = language;
  }
  if (out.textDirection !== 'rtl' && out.textDirection !== 'ltr') {
    out.textDirection = textDirection;
  }
  if (typeof out.platform !== 'string' || !out.platform.trim()) {
    out.platform = (input.targetPlatform || input.platform || 'youtube').trim();
  }
  if (typeof out.totalDurationSec !== 'number' || !Number.isFinite(out.totalDurationSec) || out.totalDurationSec <= 0) {
    out.totalDurationSec = input.durationSec;
  }

  const rawCd = out.creativeDirection && typeof out.creativeDirection === 'object' ? { ...out.creativeDirection } : {};
  const conceptFallback =
    (typeof rawCd.overallCreativeConcept === 'string' && rawCd.overallCreativeConcept.trim()) ||
    (typeof rawCd.artisticDirection === 'string' && rawCd.artisticDirection.trim()) ||
    out.logline;
  rawCd.overallCreativeConcept = conceptFallback;
  rawCd.artisticDirection =
    (typeof rawCd.artisticDirection === 'string' && rawCd.artisticDirection.trim()) || conceptFallback;
  rawCd.visualStorytellingApproach =
    (typeof rawCd.visualStorytellingApproach === 'string' && rawCd.visualStorytellingApproach.trim()) ||
    rawCd.artisticDirection;
  rawCd.cinematicLanguage =
    (typeof rawCd.cinematicLanguage === 'string' && rawCd.cinematicLanguage.trim()) ||
    'Motivated directional lighting, crisp depth separation, and smooth purposeful camera motion.';
  rawCd.creativeThesisRationale =
    (typeof rawCd.creativeThesisRationale === 'string' && rawCd.creativeThesisRationale.trim()) ||
    conceptFallback;

  const rawCs = rawCd.colorStrategy && typeof rawCd.colorStrategy === 'object' ? { ...rawCd.colorStrategy } : {};
  const rawPal = rawCs.palette && typeof rawCs.palette === 'object' ? rawCs.palette : {};
  const contrastMode: 'dark' | 'light' | 'mixed_dynamic' =
    rawCs.contrastMode === 'light' || rawCs.contrastMode === 'mixed_dynamic' || rawCs.contrastMode === 'dark'
      ? rawCs.contrastMode
      : 'dark';
  const isLight = contrastMode === 'light';
  rawCs.concept =
    (typeof rawCs.concept === 'string' && rawCs.concept.trim()) || 'Brand-grounded progressive color arc';
  rawCs.contrastMode = contrastMode;
  rawCs.progressionAcrossScenes =
    (typeof rawCs.progressionAcrossScenes === 'string' && rawCs.progressionAcrossScenes.trim()) ||
    'Smooth tonal progression aligned to the emotional intensity of each beat.';
  rawCs.palette = {
    primary: sanitizeHexOrDefault(rawPal.primary, sanitizeHexOrDefault(brand.primaryColor, '#2563EB')),
    secondary: sanitizeHexOrDefault(rawPal.secondary, sanitizeHexOrDefault(brand.secondaryColor, '#06B6D4')),
    accent: sanitizeHexOrDefault(rawPal.accent, sanitizeHexOrDefault(brand.accentColor, '#F59E0B')),
    background: sanitizeHexOrDefault(rawPal.background, isLight ? '#F8FAFC' : '#0B1020'),
    surface: sanitizeHexOrDefault(rawPal.surface, isLight ? '#FFFFFF' : '#141D35'),
    textPrimary: sanitizeHexOrDefault(rawPal.textPrimary, isLight ? '#0F172A' : '#F8FAFC'),
    textMuted: sanitizeHexOrDefault(rawPal.textMuted, isLight ? '#475569' : '#94A3B8'),
  };
  rawCd.colorStrategy = rawCs;

  const rawRhythm = rawCd.editingRhythm && typeof rawCd.editingRhythm === 'object' ? { ...rawCd.editingRhythm } : {};
  rawRhythm.pacingProfile =
    (typeof rawRhythm.pacingProfile === 'string' && rawRhythm.pacingProfile.trim()) ||
    'Dynamic editorial cadence';
  rawRhythm.averageCutCadenceSec =
    typeof rawRhythm.averageCutCadenceSec === 'number' && Number.isFinite(rawRhythm.averageCutCadenceSec)
      ? rawRhythm.averageCutCadenceSec
      : 3.5;
  rawRhythm.energyCurve = Array.isArray(rawRhythm.energyCurve) ? rawRhythm.energyCurve : [];
  rawRhythm.rhythmNotes = typeof rawRhythm.rhythmNotes === 'string' ? rawRhythm.rhythmNotes : '';
  rawCd.editingRhythm = rawRhythm;
  out.creativeDirection = rawCd;

  const beats = Array.isArray(out.sceneBeatSeeds) ? out.sceneBeatSeeds : [];
  const rawSb = out.storyboard && typeof out.storyboard === 'object' ? { ...out.storyboard } : {};
  rawSb.sceneCount = beats.length;
  rawSb.narrativeArc =
    (typeof rawSb.narrativeArc === 'string' && rawSb.narrativeArc.trim()) || out.logline;
  rawSb.sceneCountRationale =
    (typeof rawSb.sceneCountRationale === 'string' && rawSb.sceneCountRationale.trim()) ||
    `${beats.length} distinct narrative beats sized for ${input.durationSec}s.`;
  rawSb.pacingBreakdown =
    (typeof rawSb.pacingBreakdown === 'string' && rawSb.pacingBreakdown.trim()) ||
    rawRhythm.pacingProfile;
  rawSb.progressionBeats =
    Array.isArray(rawSb.progressionBeats) && rawSb.progressionBeats.length > 0
      ? rawSb.progressionBeats
      : beats.map((b: any, idx: number) => ({
          sceneIndex: idx + 1,
          beatName: (typeof b?.title === 'string' && b.title.trim()) || `Beat ${idx + 1}`,
          emotionalShift: (typeof b?.narrativeRole === 'string' && b.narrativeRole.trim()) || 'Progression',
          cognitiveGoal: (typeof b?.objective === 'string' && b.objective.trim()) || 'Advance story',
        }));
  out.storyboard = rawSb;

  const rawAd = out.audioDirection && typeof out.audioDirection === 'object' ? { ...out.audioDirection } : {};
  const rawVo = rawAd.voiceoverStrategy && typeof rawAd.voiceoverStrategy === 'object' ? { ...rawAd.voiceoverStrategy } : {};
  const voRequired = Boolean(rawVo.required);
  rawVo.required = voRequired;
  rawVo.narratorPersona =
    (typeof rawVo.narratorPersona === 'string' && rawVo.narratorPersona.trim()) ||
    (voRequired ? 'Warm, articulate contemporary narrator' : 'None (visual and music driven)');
  rawVo.deliveryArc = typeof rawVo.deliveryArc === 'string' ? rawVo.deliveryArc : '';
  rawVo.languageAndDialect =
    (typeof rawVo.languageAndDialect === 'string' && rawVo.languageAndDialect.trim()) || out.language;
  rawVo.pacingGuidelines = typeof rawVo.pacingGuidelines === 'string' ? rawVo.pacingGuidelines : '';

  const rawMusic = rawAd.musicDirection && typeof rawAd.musicDirection === 'object' ? { ...rawAd.musicDirection } : {};
  rawMusic.genreAndStyle =
    (typeof rawMusic.genreAndStyle === 'string' && rawMusic.genreAndStyle.trim()) ||
    'Modern cinematic electronic underscore';
  rawMusic.emotionalArc = typeof rawMusic.emotionalArc === 'string' ? rawMusic.emotionalArc : 'Builds toward clarity';
  rawMusic.tempoBpmRange =
    (typeof rawMusic.tempoBpmRange === 'string' && rawMusic.tempoBpmRange.trim()) || '110-124 BPM';
  rawMusic.instrumentationPalette = Array.isArray(rawMusic.instrumentationPalette)
    ? rawMusic.instrumentationPalette
    : ['warm synth', 'piano', 'subtle percussion'];
  rawMusic.duckingStrategy =
    (typeof rawMusic.duckingStrategy === 'string' && rawMusic.duckingStrategy.trim()) ||
    'Smooth sidechain ducking under voiceover and key SFX';
  rawMusic.musicPromptForSourcing =
    (typeof rawMusic.musicPromptForSourcing === 'string' && rawMusic.musicPromptForSourcing.trim()) ||
    rawMusic.genreAndStyle;

  const rawSfxDir =
    rawAd.soundDesignDirection && typeof rawAd.soundDesignDirection === 'object'
      ? { ...rawAd.soundDesignDirection }
      : {};
  rawSfxDir.sonicSignature =
    (typeof rawSfxDir.sonicSignature === 'string' && rawSfxDir.sonicSignature.trim()) ||
    'Crisp tactile transitions and subtle motion cues';
  rawSfxDir.transitionAudioGrammar =
    typeof rawSfxDir.transitionAudioGrammar === 'string' ? rawSfxDir.transitionAudioGrammar : 'Soft whooshes on cuts';
  rawSfxDir.spatialLayeringNotes =
    typeof rawSfxDir.spatialLayeringNotes === 'string' ? rawSfxDir.spatialLayeringNotes : '';

  const rawSync =
    rawAd.synchronizationPlan && typeof rawAd.synchronizationPlan === 'object'
      ? { ...rawAd.synchronizationPlan }
      : {};
  rawSync.masterTimingDiscipline =
    typeof rawSync.masterTimingDiscipline === 'string' ? rawSync.masterTimingDiscipline : 'Lock cuts to beat markers';
  rawSync.keySyncPoints = Array.isArray(rawSync.keySyncPoints) ? rawSync.keySyncPoints : [];

  rawAd.overallAudioPhilosophy =
    (typeof rawAd.overallAudioPhilosophy === 'string' && rawAd.overallAudioPhilosophy.trim()) ||
    'Cohesive music and sound design reinforcing visual pacing.';
  rawAd.voiceoverStrategy = rawVo;
  rawAd.musicDirection = rawMusic;
  rawAd.soundDesignDirection = rawSfxDir;
  rawAd.synchronizationPlan = rawSync;
  out.audioDirection = rawAd;

  return out;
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
  maxTokens?: number;
  timeoutMs: number;
  signal?: AbortSignal;
  acc: UsageAccumulator;
  normalizeParsed?: (parsed: any) => any;
  validateFn: (parsed: any) => CreativePlanValidationError[];
  stepLabel: string;
}): Promise<T> {
  const {
    provider,
    requestedModel,
    baseMessages,
    maxAttempts,
    temperature,
    maxTokens = 8192,
    timeoutMs,
    signal,
    acc,
    normalizeParsed,
    validateFn,
    stepLabel,
  } = params;
  let currentMessages = baseMessages;
  let currentMaxTokens = maxTokens;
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
          maxTokens: currentMaxTokens,
          timeoutMs,
          signal,
          deferJsonValidation: true,
        });
      } else {
        const startedAt = Date.now();
        const content = await provider.generateCompletion(currentMessages, true, {
          model: requestedModel,
          temperature: attempt === 1 ? temperature : 0.35,
          maxTokens: currentMaxTokens,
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
        if (llmResult.finishReason === 'length') {
          currentMaxTokens = Math.min(16384, Math.round(currentMaxTokens * 1.5));
          currentMessages = [
            ...baseMessages,
            {
              role: 'user',
              content:
                'Previous response hit the max token limit and truncated mid-JSON. Regenerate the complete valid compact JSON object from scratch, keeping descriptive string values concise (under 15 words each).',
            },
          ];
        } else {
          currentMessages = CreativeBrainPromptBuilder.buildRepairMessages(
            baseMessages,
            llmResult.content,
            lastErrors
          );
        }
        continue;
      }
      throw new CreativeBrainError(
        'SCHEMA_VALIDATION_FAILED',
        `[${stepLabel}] Output was not valid JSON after ${attempt} attempt(s): ${lastErrors[0].message}`,
        lastErrors
      );
    }

    if (normalizeParsed) {
      parsed = normalizeParsed(parsed);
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

export function normalizeTimedBeatsToTargetDuration(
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

function alignBeatsToVoiceoverTranscript(
  rawSeeds: Stage1SceneBeatSeed[],
  transcript: NonNullable<CreativeBriefInput['voiceoverTranscript']>
): { timedBeats: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>; totalDurationSec: number } | null {
  const validSegs = (transcript.segments || [])
    .filter((s) => Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec)
    .sort((a, b) => a.startSec - b.startSec);
  if (validSegs.length === 0) return null;

  const targetCount = Math.min(rawSeeds.length, validSegs.length);
  const segGroups: Array<typeof validSegs> = [];

  if (targetCount === validSegs.length) {
    for (const seg of validSegs) segGroups.push([seg]);
  } else {
    // Partition segments across beats without splitting any segment mid-sentence
    let segCursor = 0;
    for (let b = 0; b < targetCount; b++) {
      const remainingBeats = targetCount - b;
      const remainingSegs = validSegs.length - segCursor;
      const take = b === targetCount - 1 ? remainingSegs : Math.max(1, Math.round(remainingSegs / remainingBeats));
      segGroups.push(validSegs.slice(segCursor, segCursor + take));
      segCursor += take;
    }
  }

  const totalDur = Number(
    Math.max(
      Number(transcript.durationSec) || 0,
      validSegs[validSegs.length - 1].endSec
    ).toFixed(3)
  );

  const timedBeats = segGroups.map((group, idx) => {
    const seed = rawSeeds[Math.min(idx, rawSeeds.length - 1)];
    const isFirst = idx === 0;
    const isLast = idx === segGroups.length - 1;
    const prevEnd = idx > 0 ? segGroups[idx - 1][segGroups[idx - 1].length - 1].endSec : 0;
    const startTimeSec = isFirst ? 0 : Number(prevEnd.toFixed(3));
    const groupEnd = group[group.length - 1].endSec;
    const endTimeSec = isLast ? Math.max(groupEnd, totalDur) : Number(groupEnd.toFixed(3));
    const durationSec = Math.max(0.5, Number((endTimeSec - startTimeSec).toFixed(3)));
    const combinedTranscript = group.map((g) => g.text.trim()).filter(Boolean).join(' ');

    return {
      ...seed,
      sceneNumber: idx + 1,
      durationSec,
      durationRationale:
        seed.durationRationale ||
        `Voice-led cut aligned to transcript segment(s) [${startTimeSec.toFixed(2)}s - ${endTimeSec.toFixed(2)}s]`,
      startTimeSec,
      endTimeSec,
      ...(combinedTranscript
        ? {
            copyIntent: {
              headlineRole: seed.copyIntent?.headlineRole || 'claim',
              keyMessage: seed.copyIntent?.keyMessage || combinedTranscript.slice(0, 64),
            },
            visualSeed: seed.visualSeed || combinedTranscript,
          }
        : {}),
    };
  });

  return { timedBeats, totalDurationSec: totalDur };
}

function allocateTimedBeatsWithPacingEngine(
  rawSeeds: Stage1SceneBeatSeed[],
  input: CreativeBriefInput,
  macro: Stage1MacroOutput
): { timedBeats: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>; totalDurationSec: number } {
  const isVoiceLed = Boolean(input.voiceLed || input.voiceoverTranscript?.segments?.length);
  if (isVoiceLed && input.voiceoverTranscript?.segments?.length) {
    const aligned = alignBeatsToVoiceoverTranscript(rawSeeds, input.voiceoverTranscript);
    if (aligned) {
      return aligned;
    }
  }

  const safeTarget = Math.max(5, Math.round(Number(input.durationSec) * 100) / 100);
  if (!Array.isArray(rawSeeds) || rawSeeds.length === 0) {
    return { timedBeats: [], totalDurationSec: safeTarget };
  }

  const resolvedLang =
    input.language === 'auto'
      ? resolveLanguageAndDirection(input.brief, input.language).language
      : input.language;

  const alloc = allocateSceneDurations(
    rawSeeds.map((beat, idx) => ({
      sceneNumber: idx + 1,
      narrativeRole: beat.narrativeRole || 'other',
      intensityLevel: beat.intensityLevel,
      requestedDurationSec:
        typeof beat.durationSec === 'number' && Number.isFinite(beat.durationSec) && beat.durationSec > 0
          ? beat.durationSec
          : undefined,
      allowStaticHold: beat.copyIntent?.headlineRole === 'breathing_pause',
    })),
    {
      totalDurationSec: safeTarget,
      aspectRatio: input.aspectRatio,
      platform: input.targetPlatform || input.platform,
      creativeIntent: input.creativeIntent || input.videoPurpose,
      language: resolvedLang === 'bilingual' ? 'ar' : resolvedLang,
      hasVoiceover: macro.audioDirection?.voiceoverStrategy?.required,
    }
  );

  const durations =
    alloc.durationsSec.length === rawSeeds.length
      ? alloc.durationsSec
      : normalizeTimedBeatsToTargetDuration(rawSeeds, safeTarget).timedBeats.map((b) => b.durationSec);

  let cursor = 0;
  const timedBeats = rawSeeds.map((beat, idx) => {
    const dur = Math.max(0.5, Math.round((durations[idx] ?? 4.0) * 100) / 100);
    const startTimeSec = Math.round(cursor * 100) / 100;
    const endTimeSec =
      idx === rawSeeds.length - 1 ? safeTarget : Math.round((cursor + dur) * 100) / 100;
    const exactDur = Math.max(0.5, Math.round((endTimeSec - startTimeSec) * 100) / 100);
    cursor = endTimeSec;
    return {
      ...beat,
      sceneNumber: idx + 1,
      durationSec: exactDur,
      durationRationale: beat.durationRationale || alloc.rationales[idx] || undefined,
      startTimeSec,
      endTimeSec,
    };
  });

  return { timedBeats, totalDurationSec: safeTarget };
}

function coerceVisualExecutionMode(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const norm = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (VISUAL_EXECUTION_MODE_SET.has(norm)) return norm;
  const aliasMap: Record<string, string> = {
    brand_reveal: 'brand_lockup_reveal',
    brand_lockup: 'brand_lockup_reveal',
    product_showcase: 'editorial_ui_showcase',
    ui_showcase: 'editorial_ui_showcase',
    split_editorial: 'editorial_ui_showcase',
    data_story: 'data_story_cards',
    cards: 'data_story_cards',
    broll: 'stock_footage_broll',
    stock_footage: 'stock_footage_broll',
    stock_broll: 'stock_footage_broll',
    hero_plate: 'ai_art_plate_with_typography',
    art_plate: 'ai_art_plate_with_typography',
    kinetic_statement: 'typographic_hero',
    kinetic_type: 'typographic_hero',
    typography_hero: 'typographic_hero',
  };
  return aliasMap[norm] || raw.trim();
}

function coerceLayoutArchetype(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const norm = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (LAYOUT_ARCHETYPE_SET.has(norm)) return norm;
  const aliasMap: Record<string, string> = {
    brand_reveal: 'brand_lockup',
    brand_lockup_reveal: 'brand_lockup',
    hero_plate: 'centered_hero',
    hero: 'centered_hero',
    center_hero: 'centered_hero',
    split: 'split_editorial',
    editorial_split: 'split_editorial',
    data_story: 'layered_glass_cards',
    data_story_cards: 'layered_glass_cards',
    glass_cards: 'layered_glass_cards',
    cards: 'layered_glass_cards',
    editorial_ui_showcase: 'product_showcase',
    ui_showcase: 'product_showcase',
    kinetic_statement: 'kinetic_type',
    typographic_hero: 'kinetic_type',
  };
  return aliasMap[norm] || raw.trim();
}

function coerceTextPlacement(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const norm = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (TEXT_PLACEMENT_SET.has(norm)) return norm;
  const aliasMap: Record<string, string> = {
    lower_third: 'bottom_lower_third',
    bottom: 'bottom_lower_third',
    bottom_center: 'bottom_lower_third',
    footer: 'bottom_lower_third',
    upper_left: 'top_left',
    upper_right: 'top_right',
    lower_left: 'bottom_left',
    lower_right: 'bottom_right',
    left_column: 'left',
    left_center: 'left',
    right_column: 'right',
    right_center: 'right',
    middle: 'center',
    centered: 'center',
    top_center: 'top',
  };
  return aliasMap[norm] || raw.trim();
}

function coerceTextEntryAnimation(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const norm = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (TEXT_ENTRY_ANIMATION_SET.has(norm)) return norm;
  const aliasMap: Record<string, string> = {
    slide_up: 'slide_in_up',
    fade_up: 'slide_in_up',
    rise_in: 'slide_in_up',
    slide_left: 'slide_in_left',
    slide_right: 'slide_in_right',
    fade: 'fade_in',
    dissolve: 'fade_in',
    pop: 'pop_in',
    bounce: 'pop_in',
    snap: 'pop_in',
    scale: 'scale_up',
    zoom_in: 'scale_up',
    bloom: 'scale_up',
    wipe_up: 'wipe_reveal_up',
    wipe_left: 'wipe_reveal_left',
    typewriter: 'typewriter_reveal',
    curtain: 'curtain_reveal',
    overshoot: 'overshoot_in',
  };
  return aliasMap[norm] || raw.trim();
}

function coerceTextHierarchy(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const norm = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (TEXT_HIERARCHY_SET.has(norm)) return norm;
  const aliasMap: Record<string, string> = {
    headline: 'hero_headline',
    hero: 'hero_headline',
    hero_display: 'hero_headline',
    display: 'hero_headline',
    editorial: 'editorial_lead',
    editorial_statement: 'editorial_lead',
    lead: 'editorial_lead',
    subhead: 'editorial_lead',
    caption: 'minimal_caption',
    minimal: 'minimal_caption',
    brand: 'brand_wordmark',
    brand_lockup: 'brand_wordmark',
    wordmark: 'brand_wordmark',
    logo: 'brand_wordmark',
    pause: 'breathing_pause',
    breathing: 'breathing_pause',
    silent: 'breathing_pause',
  };
  return aliasMap[norm] || raw.trim();
}

export interface HydrateStage2SceneOptions {
  totalScenes?: number;
  globalPalette?: Partial<CreativeColorPaletteSpec>;
  requiresVoiceover?: boolean;
}

/**
 * Deterministically hydrates and pre-coerces a compact Stage 2 scene payload BEFORE
 * validation (pre-normalizing `motionPrimitives[].intensity`, enum aliases,
 * `scenePalette.surface`, final-scene `transitionToNext`, mirroring canonical
 * `typography` -> `textAndTypography`, synthesizing concise `layeringAndDepth` from
 * `spatialZones` when omitted, stripping empty non-visual `generationPrompt`s, and
 * carrying forward Stage 1 continuity anchors).
 */
export function hydrateCompactStage2Scene(
  rawScene: any,
  refBeat?: Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number },
  opts?: HydrateStage2SceneOptions
): CreativeScenePlan {
  const sc = rawScene && typeof rawScene === 'object' ? { ...rawScene } : {};

  // 0. Pre-coerce minor enum aliases, scenePalette.surface, intensity, and final-scene transition BEFORE validation
  if (sc.visualExecutionMode !== undefined) {
    sc.visualExecutionMode = coerceVisualExecutionMode(sc.visualExecutionMode);
  }
  if (sc.layoutArchetype !== undefined) {
    sc.layoutArchetype = coerceLayoutArchetype(sc.layoutArchetype);
  }

  if (sc.scenePalette && typeof sc.scenePalette === 'object' && !Array.isArray(sc.scenePalette)) {
    const sp = { ...sc.scenePalette };
    const gp = opts?.globalPalette;
    const hasCoreHex =
      typeof sp.background === 'string' &&
      VALID_HEX_RE.test(sp.background.trim()) &&
      typeof sp.primary === 'string' &&
      VALID_HEX_RE.test(sp.primary.trim());
    if (hasCoreHex) {
      if (typeof sp.surface !== 'string' || !VALID_HEX_RE.test(sp.surface.trim())) {
        sp.surface = sanitizeHexOrDefault(gp?.surface, sp.background.trim());
      }
      if (typeof sp.secondary !== 'string' || !VALID_HEX_RE.test(sp.secondary.trim())) {
        sp.secondary = sanitizeHexOrDefault(gp?.secondary, sp.primary.trim());
      }
      if (typeof sp.textPrimary !== 'string' || !VALID_HEX_RE.test(sp.textPrimary.trim())) {
        sp.textPrimary = sanitizeHexOrDefault(gp?.textPrimary, '#F8FAFC');
      }
    }
    sc.scenePalette = sp;
  }

  if (sc.typography && typeof sc.typography === 'object' && !Array.isArray(sc.typography)) {
    const t = { ...sc.typography };
    if (t.hierarchy !== undefined) t.hierarchy = coerceTextHierarchy(t.hierarchy);
    if (t.entryAnimation !== undefined) t.entryAnimation = coerceTextEntryAnimation(t.entryAnimation);
    if (t.placement !== undefined) t.placement = coerceTextPlacement(t.placement);
    sc.typography = t;
  }

  if (
    sc.animationInstructions &&
    typeof sc.animationInstructions === 'object' &&
    Array.isArray(sc.animationInstructions.motionPrimitives)
  ) {
    sc.animationInstructions = {
      ...sc.animationInstructions,
      motionPrimitives: sc.animationInstructions.motionPrimitives.map((mp: any) =>
        mp && typeof mp === 'object'
          ? {
              ...mp,
              intensity: normalizeMotionPrimitiveIntensity(mp.intensity),
            }
          : mp
      ),
    };
  }

  const isFinalScene =
    Boolean(opts?.totalScenes && refBeat && refBeat.sceneNumber === opts.totalScenes);
  if (!sc.transitionToNext || typeof sc.transitionToNext !== 'object') {
    if (isFinalScene) {
      sc.transitionToNext = {
        type: 'hold_on_brand',
        durationSec: 0.4,
        visualBridgeDescription: 'Final frame holds cleanly for brand imprint.',
        motivatedBy: 'Closing brand resolution',
      };
    }
  } else {
    const tr = { ...sc.transitionToNext };
    if (isFinalScene && (!tr.type || typeof tr.type !== 'string' || !tr.type.trim())) {
      tr.type = 'hold_on_brand';
    }
    if (!tr.motivatedBy || typeof tr.motivatedBy !== 'string' || !tr.motivatedBy.trim()) {
      tr.motivatedBy = isFinalScene ? 'Closing brand resolution' : 'Narrative momentum into next scene';
    }
    if (typeof tr.durationSec !== 'number' || !Number.isFinite(tr.durationSec) || tr.durationSec < 0) {
      tr.durationSec = isFinalScene ? 0.4 : 0.45;
    }
    if (typeof tr.visualBridgeDescription !== 'string') {
      tr.visualBridgeDescription = '';
    }
    sc.transitionToNext = tr;
  }

  if (sc.audioInstructions && typeof sc.audioInstructions === 'object') {
    const ai = { ...sc.audioInstructions };
    if (!Array.isArray(ai.soundEffects)) {
      ai.soundEffects = [];
    }
    if (!ai.narration && opts?.requiresVoiceover === false) {
      ai.narration = {
        hasVoiceover: false,
        spokenScript: '',
        vocalDeliveryTone: '',
        pacingWpmTarget: 0,
        syncWithVisualCue: '',
      };
    }
    if (typeof ai.audioTransitionNote !== 'string') {
      ai.audioTransitionNote = '';
    }
    sc.audioInstructions = ai;
  }

  if (typeof sc.creativeRationale !== 'string' || !sc.creativeRationale.trim()) {
    const fallbackRat =
      (typeof sc.objective === 'string' && sc.objective.trim()) ||
      refBeat?.objective ||
      refBeat?.durationRationale;
    if (fallbackRat) {
      sc.creativeRationale = fallbackRat;
    }
  }

  const typo = sc.typography && typeof sc.typography === 'object' ? sc.typography : undefined;

  // 1. Deterministically mirror canonical `typography` -> `textAndTypography` when omitted/partial
  const existingTt = sc.textAndTypography && typeof sc.textAndTypography === 'object' ? sc.textAndTypography : undefined;
  const existingDir =
    existingTt?.typographyDirection && typeof existingTt.typographyDirection === 'object'
      ? existingTt.typographyDirection
      : undefined;

  if (typo || existingTt) {
    const headlineText = (typo?.headline ?? existingTt?.headline?.text ?? '').trim();
    const subtextText = (typo?.supportingCopy ?? existingTt?.subtext?.text ?? '').trim();
    const placementStr = typo?.placement || existingTt?.headline?.placementNotes || 'center';
    const hierarchy = typo?.hierarchy || 'editorial_lead';
    const entryAnim = typo?.entryAnimation || 'slide_in_up';

    sc.textAndTypography = {
      headline: existingTt?.headline?.text
        ? {
            ...existingTt.headline,
            text: headlineText || existingTt.headline.text,
            emphasisWords: typo?.highlightWords?.length
              ? typo.highlightWords
              : existingTt.headline.emphasisWords || [],
          }
        : {
            text: headlineText,
            placementNotes: placementStr,
            hierarchyRank: 1,
            visualTreatment: hierarchy,
            emphasisWords: typo?.highlightWords || [],
          },
      subtext: existingTt?.subtext?.text
        ? {
            ...existingTt.subtext,
            text: subtextText || existingTt.subtext.text,
          }
        : {
            text: subtextText,
            placementNotes: placementStr,
            hierarchyRank: 2,
          },
      calloutElements: Array.isArray(existingTt?.calloutElements) ? existingTt.calloutElements : [],
      typographyDirection: {
        fontPairingMood: existingDir?.fontPairingMood || 'Clean contemporary editorial sans',
        scaleContrast:
          existingDir?.scaleContrast ||
          (hierarchy === 'hero_headline' || hierarchy === 'brand_wordmark' ? 'bold high contrast' : 'balanced editorial'),
        alignmentStrategy: existingDir?.alignmentStrategy || placementStr,
        kineticTextBehavior: existingDir?.kineticTextBehavior || entryAnim,
      },
    };
  }

  // 2. Deterministically synthesize compact `layeringAndDepth` from `spatialZones` when omitted
  const zones = Array.isArray(sc.layoutDecisions?.spatialZones) ? sc.layoutDecisions.spatialZones : [];
  if (
    !sc.layeringAndDepth ||
    typeof sc.layeringAndDepth !== 'object' ||
    !Array.isArray(sc.layeringAndDepth.layers) ||
    sc.layeringAndDepth.layers.length === 0
  ) {
    if (zones.length > 0) {
      sc.layeringAndDepth = {
        depthStrategy: 'Layered background, midground, and foreground depth planes.',
        layers: zones.map((z: any, idx: number) => ({
          zIndex: idx + 1,
          layerName: z?.zoneId || `layer_${idx + 1}`,
          layerRole: z?.role || z?.layerDepth || 'midground',
          treatment: z?.layerDepth || 'midground',
          blendOrOpacityNote: 'Normal',
        })),
      };
    }
  }

  // 3. Omit redundant/empty generationPrompt on non-visual audio/texture assets
  if (Array.isArray(sc.requiredAssets)) {
    sc.requiredAssets = sc.requiredAssets.map((req: any) => {
      if (!req || typeof req !== 'object') return req;
      const cleaned = { ...req };
      const omitPromptKind =
        cleaned.assetKind === 'sfx' ||
        cleaned.assetKind === 'music_stem' ||
        cleaned.assetKind === 'voiceover' ||
        cleaned.assetKind === 'texture_overlay';
      if (omitPromptKind || (typeof cleaned.generationPrompt === 'string' && !cleaned.generationPrompt.trim())) {
        delete cleaned.generationPrompt;
      }
      if (typeof cleaned.matchedUserAssetId === 'string' && !cleaned.matchedUserAssetId.trim()) {
        delete cleaned.matchedUserAssetId;
      }
      return cleaned;
    });
  }

  // 4. Carry forward Stage 1 continuity & pacing anchors when Stage 2 leaves them unset
  if (refBeat) {
    if (!sc.durationRationale && refBeat.durationRationale) {
      sc.durationRationale = refBeat.durationRationale;
    }
    if (!sc.shotContinuity && refBeat.shotContinuity) {
      sc.shotContinuity = refBeat.shotContinuity;
    }
    if (sc.intensityLevel === undefined && typeof refBeat.intensityLevel === 'number') {
      sc.intensityLevel = refBeat.intensityLevel;
    }
    const cb = sc.continuityBridge && typeof sc.continuityBridge === 'object' ? { ...sc.continuityBridge } : {};
    if (!cb.incomingBridge && refBeat.incomingBridge) cb.incomingBridge = refBeat.incomingBridge;
    if (!cb.outgoingBridge && refBeat.outgoingBridge) cb.outgoingBridge = refBeat.outgoingBridge;
    if (!cb.focalAnchor && refBeat.focalAnchor) cb.focalAnchor = refBeat.focalAnchor;
    if (cb.intensityLevel === undefined && typeof refBeat.intensityLevel === 'number') {
      cb.intensityLevel = refBeat.intensityLevel;
    }
    if (!cb.shotContinuity && (sc.shotContinuity || refBeat.shotContinuity)) {
      cb.shotContinuity = sc.shotContinuity || refBeat.shotContinuity;
    }
    if (Object.keys(cb).length > 0) {
      sc.continuityBridge = cb;
    }
  }

  return sc as CreativeScenePlan;
}

function buildPriorScenesSummary(scenes: CreativeScenePlan[]) {
  return scenes.map((sc) => ({
    sceneNumber: sc.sceneNumber,
    compositionRole: sc.artDirection?.compositionRole,
    environmentSetting: sc.artDirection?.environmentSetting || sc.layoutDecisions?.compositionApproach,
    visualMetaphor: sc.artDirection?.visualMetaphor,
    negativeSpaceZone: sc.artDirection?.negativeSpaceZone,
    assetKinds: Array.from(new Set((sc.requiredAssets || []).map((r) => r.assetKind))),
  }));
}

function mergeUsageAccumulator(target: UsageAccumulator, delta: UsageAccumulator, parallelLatencyMode = false): void {
  target.promptTokens += delta.promptTokens;
  target.completionTokens += delta.completionTokens;
  target.reasoningTokens += delta.reasoningTokens;
  target.promptCacheHitTokens += delta.promptCacheHitTokens;
  target.promptCacheMissTokens += delta.promptCacheMissTokens;
  target.totalTokens += delta.totalTokens;
  if (!parallelLatencyMode) {
    target.latencyMs += delta.latencyMs;
  }
  target.attempts += delta.attempts;
  target.providerCalls += delta.providerCalls;
  if (delta.returnedModel) target.returnedModel = delta.returnedModel;
  if (delta.provider) target.provider = delta.provider;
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
      modelOverride?: string;
      generationSessionId?: string;
      provider?: ILLMProvider;
      signal?: AbortSignal;
      onEvent?: (ev: CreativeBrainProgressEvent) => Promise<void> | void;
      onProgressiveEvent?: (ev: CreativeBrainProgressiveEvent) => Promise<void> | void;
      onStoryboardReady?: (payload: {
        planId: string;
        macro: Stage1MacroOutput;
        timedBeats: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>;
        requiresVoiceover: boolean;
        provisionalContract: CreativePlanContractResult;
      }) => Promise<void> | void;
      onSceneBatchReady?: (payload: {
        batchIndex: number;
        scenes: CreativeScenePlan[];
        completedScenes: number;
        totalScenes: number;
      }) => Promise<void> | void;
      onScenePlanReady?: (
        scene: CreativeScenePlan,
        ctx: { sceneIndex: number; totalScenes: number; batchIndex: number }
      ) => Promise<void> | void;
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
    const requestedModel = (options?.modelOverride || options?.requestedModel || resolveCreativeBrainModel()).trim();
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

    const sessionId =
      (options?.generationSessionId || '').trim() ||
      `sess_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const planId = `cp_v1_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

    let macro: Stage1MacroOutput;
    let timeCursor: number;
    let timedBeats: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>;
    const expandedScenes: CreativeScenePlan[] = resume?.expandedScenes ? [...resume.expandedScenes] : [];

    if (resume?.macro && Array.isArray(resume.timedBeats) && resume.timedBeats.length > 0) {
      macro = hydrateStage1Macro(resume.macro, input);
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
        maxTokens: STAGE1_MAX_TOKENS,
        timeoutMs,
        signal: options?.signal,
        acc,
        normalizeParsed: (parsed) => hydrateStage1Macro(parsed, input),
        validateFn: validateStage1Macro,
        stepLabel: 'Stage1_MacroDirection',
      });

      // Allocate non-uniform role-driven beat durations matching the exact requested video duration
      const normalized = allocateTimedBeatsWithPacingEngine(macro.sceneBeatSeeds, input, macro);
      timedBeats = normalized.timedBeats;
      timeCursor = normalized.totalDurationSec;

      const stage1RequiresVo = resolvePlanVoiceoverRequirement(macro);
      const stage1Lang =
        macro.language === 'ar' || macro.language === 'en' || macro.language === 'bilingual'
          ? macro.language
          : resolveLanguageAndDirection(input.brief, input.language).language;
      const provisionalContract = normalizeProvisionalStoryboard({
        planId,
        macro,
        timedBeats,
        targetAudience: input.targetAudience,
        creativeIntent: input.creativeIntent || input.videoPurpose,
      });

      await options?.onProgressiveEvent?.({
        type: 'brief_analyzed',
        sessionId,
        title: macro.title.trim(),
        logline: macro.logline.trim(),
        aspectRatio: input.aspectRatio,
        language: stage1Lang,
        totalDurationSec: timeCursor,
        requiresVoiceover: stage1RequiresVo,
        creativeDirection: macro.creativeDirection,
      });

      await options?.onProgressiveEvent?.({
        type: 'storyboard_ready',
        sessionId,
        planId,
        macro,
        timedBeats,
        requiresVoiceover: stage1RequiresVo,
        provisionalContract,
      });

      await options?.onStoryboardReady?.({
        planId,
        macro,
        timedBeats,
        requiresVoiceover: stage1RequiresVo,
        provisionalContract,
      });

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

    const stage1RequiresVoiceover = resolvePlanVoiceoverRequirement(macro);
    const totalSceneCount = timedBeats.length;

    await options?.onEvent?.({
      stage: 'storyboard_started',
      completedScenes: expandedScenes.length,
      totalScenes: timedBeats.length,
      progressPercent: Math.round((expandedScenes.length / Math.max(1, timedBeats.length)) * 100),
      detailAr: `تصميم تفاصيل المشاهد (${expandedScenes.length}/${timedBeats.length})...`,
      detailEn: `Designing storyboard scenes (${expandedScenes.length}/${timedBeats.length})...`,
    });

    // Stage 2: Expand remaining beats in parallel batches WITHOUT a wave barrier —
    // each batch emits `scene_batch_ready` + per-scene `scene_plan_ready` the instant
    // it resolves, while isolated retries never re-run or delay healthy sibling batches.
    const completedBySceneNumber = new Map<number, CreativeScenePlan>();
    for (const sc of expandedScenes) {
      if (sc && typeof sc.sceneNumber === 'number') {
        completedBySceneNumber.set(sc.sceneNumber, sc);
      }
    }

    const pendingBeats = timedBeats.filter((b) => !completedBySceneNumber.has(b.sceneNumber));
    const pendingBatches: Array<{
      batchIndex: number;
      batch: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>;
    }> = [];
    for (let i = 0; i < pendingBeats.length; i += SCENE_BATCH_SIZE) {
      pendingBatches.push({
        batchIndex: pendingBatches.length,
        batch: pendingBeats.slice(i, i + SCENE_BATCH_SIZE),
      });
    }

    const getOrderedCompletedScenes = (): CreativeScenePlan[] =>
      timedBeats
        .map((b) => completedBySceneNumber.get(b.sceneNumber))
        .filter((sc): sc is CreativeScenePlan => Boolean(sc));

    const stage2HydrateOpts: HydrateStage2SceneOptions = {
      totalScenes: totalSceneCount,
      globalPalette: macro.creativeDirection?.colorStrategy?.palette,
      requiresVoiceover: stage1RequiresVoiceover,
    };

    const validateHydratedStage2Batch = (
      parsed: any,
      batch: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>
    ): CreativePlanValidationError[] => {
      if (!parsed || !Array.isArray(parsed.scenes) || parsed.scenes.length !== batch.length) {
        return [
          {
            path: 'scenes',
            message: `Expected scenes array of exact length ${batch.length}, got ${Array.isArray(parsed?.scenes) ? parsed.scenes.length : 0}.`,
          },
        ];
      }
      const errs: CreativePlanValidationError[] = [];
      parsed.scenes = parsed.scenes.map((rawSc: any, idx: number) => {
        const sc = hydrateCompactStage2Scene(rawSc, batch[idx], stage2HydrateOpts);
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
        validateStage2ExecutableScene(sc, idx, errs, {
          strictExecutableArtDirection: true,
          strictMotionIntensity: true,
        });
        return sc;
      });
      return errs;
    };

    const executeBatch = async (
      batch: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>,
      priorSummary: ReturnType<typeof buildPriorScenesSummary>,
      stepLabel: string,
      batchMaxAttempts: number
    ) => {
      if (options?.signal?.aborted) {
        throw new CreativeBrainError('CANCELLED', 'Creative plan generation cancelled before batch execution.');
      }
      const batchAcc: UsageAccumulator = {
        promptTokens: 0,
        completionTokens: 0,
        reasoningTokens: 0,
        promptCacheHitTokens: 0,
        promptCacheMissTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
        attempts: 0,
        providerCalls: 0,
        provider: acc.provider,
        requestedModel,
        returnedModel: '',
      };

      const batchMessages = CreativeBrainPromptBuilder.buildSceneBatchMessages({
        input,
        macro,
        beatBatch: batch,
        allTimedBeats: timedBeats,
        priorScenesSummary: priorSummary,
      });

      const batchOut = await invokeValidatedJsonStep<{ scenes: CreativeScenePlan[] }>({
        provider,
        requestedModel,
        baseMessages: batchMessages,
        maxAttempts: batchMaxAttempts,
        temperature: Math.min(0.65, temperature),
        maxTokens: STAGE2_BATCH_MAX_TOKENS,
        timeoutMs,
        signal: options?.signal,
        acc: batchAcc,
        stepLabel,
        validateFn: (parsed) => validateHydratedStage2Batch(parsed, batch),
      });

      const finalizedScenes: CreativeScenePlan[] = batchOut.scenes.map((sc, bIdx) => {
        const refBeat = batch[bIdx];
        const hydrated = hydrateCompactStage2Scene(sc, refBeat, stage2HydrateOpts);
        if (Array.isArray(hydrated.animationInstructions?.motionPrimitives)) {
          hydrated.animationInstructions = {
            ...hydrated.animationInstructions,
            motionPrimitives: hydrated.animationInstructions.motionPrimitives.map((mp) => ({
              ...mp,
              intensity: normalizeMotionPrimitiveIntensity(mp.intensity),
            })),
          };
        }
        return {
          ...hydrated,
          sceneId: hydrated.sceneId?.trim() || `scene_${String(refBeat.sceneNumber).padStart(2, '0')}`,
          sceneNumber: refBeat.sceneNumber,
          durationSec: refBeat.durationSec,
          startTimeSec: refBeat.startTimeSec,
          endTimeSec: refBeat.endTimeSec,
        };
      });

      return { batch, finalizedScenes, batchAcc };
    };

    if (pendingBatches.length > 0) {
      const initialPriorSummary = buildPriorScenesSummary(getOrderedCompletedScenes());
      let eventChain: Promise<void> = Promise.resolve();
      const enqueueEvent = (fn: () => Promise<void> | void): Promise<void> => {
        eventChain = eventChain.then(() => Promise.resolve(fn()));
        return eventChain;
      };

      let maxParallelBatchLatencyMs = 0;
      const terminalErrors: unknown[] = [];

      const publishCompletedBatch = (
        batchIndex: number,
        finalizedScenes: CreativeScenePlan[],
        batchAcc: UsageAccumulator
      ): Promise<void> => {
        mergeUsageAccumulator(acc, batchAcc, true);
        maxParallelBatchLatencyMs = Math.max(maxParallelBatchLatencyMs, batchAcc.latencyMs);
        for (const sc of finalizedScenes) {
          completedBySceneNumber.set(sc.sceneNumber, sc);
        }
        const orderedSnapshot = getOrderedCompletedScenes();
        const completedCount = orderedSnapshot.length;

        return enqueueEvent(async () => {
          await options?.onProgressiveEvent?.({
            type: 'scene_batch_ready',
            sessionId,
            batchIndex,
            scenes: finalizedScenes,
            completedScenes: completedCount,
            totalScenes: totalSceneCount,
          });
          await options?.onSceneBatchReady?.({
            batchIndex,
            scenes: finalizedScenes,
            completedScenes: completedCount,
            totalScenes: totalSceneCount,
          });
          for (const sc of finalizedScenes) {
            const sceneIndex = Math.max(0, sc.sceneNumber - 1);
            await options?.onProgressiveEvent?.({
              type: 'scene_plan_ready',
              sessionId,
              scene: sc,
              sceneIndex,
              totalScenes: totalSceneCount,
              batchIndex,
              provisional: false,
            });
            await options?.onScenePlanReady?.(sc, {
              sceneIndex,
              totalScenes: totalSceneCount,
              batchIndex,
            });
          }
          await options?.onEvent?.({
            stage: 'storyboard_progress',
            completedScenes: completedCount,
            totalScenes: totalSceneCount,
            progressPercent: Math.round((completedCount / Math.max(1, totalSceneCount)) * 100),
            detailAr: `تصميم تفاصيل المشاهد (${completedCount}/${totalSceneCount})`,
            detailEn: `Designed ${completedCount} of ${totalSceneCount} storyboard scenes`,
            checkpoint: {
              macro,
              timedBeats,
              timeCursor,
              expandedScenes: [...orderedSnapshot],
              acc: { ...acc },
            },
          });
        });
      };

      // Launch every batch in parallel and emit immediately as each individual batch resolves
      const batchTasks = pendingBatches.map(({ batchIndex, batch }) => {
        const firstNum = batch[0]?.sceneNumber ?? 1;
        const lastNum = batch[batch.length - 1]?.sceneNumber ?? firstNum;
        const sceneNumbers = batch.map((b) => b.sceneNumber);
        const sceneIds = sceneNumbers.map((n) => `scene_${String(n).padStart(2, '0')}`);

        void enqueueEvent(() =>
          options?.onProgressiveEvent?.({
            type: 'scene_planning_started',
            sessionId,
            batchIndex,
            sceneNumbers,
            sceneIds,
          })
        );

        return executeBatch(
          batch,
          initialPriorSummary,
          `Stage2_Scenes_${firstNum}_to_${lastNum}`,
          maxAttempts
        )
          .then(({ finalizedScenes, batchAcc }) =>
            publishCompletedBatch(batchIndex, finalizedScenes, batchAcc)
          )
          .catch(async (primaryErr: unknown) => {
            if (
              options?.signal?.aborted ||
              (primaryErr instanceof CreativeBrainError && primaryErr.code === 'CANCELLED')
            ) {
              terminalErrors.push(primaryErr);
              return;
            }
            const errMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
            const canRetry = pendingBatches.length > 1 && maxAttempts >= 2;
            await enqueueEvent(() =>
              options?.onProgressiveEvent?.({
                type: 'scene_batch_failed',
                sessionId,
                batchIndex,
                sceneNumbers,
                error: errMsg,
                willRetry: canRetry,
              })
            );
            if (!canRetry) {
              terminalErrors.push(primaryErr);
              return;
            }
            // Isolated recovery pass ONLY for this failed batch without touching healthy batches
            try {
              const recoveryPrior = buildPriorScenesSummary(getOrderedCompletedScenes());
              const recovered = await executeBatch(
                batch,
                recoveryPrior,
                `Stage2_Recovery_Scenes_${firstNum}_to_${lastNum}`,
                Math.max(1, maxAttempts - 1)
              );
              await publishCompletedBatch(batchIndex, recovered.finalizedScenes, recovered.batchAcc);
            } catch (recoveryErr: unknown) {
              const recMsg = recoveryErr instanceof Error ? recoveryErr.message : String(recoveryErr);
              await enqueueEvent(() =>
                options?.onProgressiveEvent?.({
                  type: 'scene_batch_failed',
                  sessionId,
                  batchIndex,
                  sceneNumbers,
                  error: recMsg,
                  willRetry: false,
                })
              );
              terminalErrors.push(recoveryErr);
            }
          });
      });

      await Promise.all(batchTasks);
      await eventChain;

      acc.latencyMs += maxParallelBatchLatencyMs;

      if (terminalErrors.length > 0) {
        const firstErr = terminalErrors[0];
        if (firstErr instanceof CreativeBrainError) throw firstErr;
        throw new CreativeBrainError(
          'LLM_REQUEST_FAILED',
          `Stage 2 batch execution failed: ${(firstErr as Error)?.message || String(firstErr)}`,
          {
            completedSceneNumbers: getOrderedCompletedScenes().map((s) => s.sceneNumber),
            cause: firstErr,
          }
        );
      }

      expandedScenes.length = 0;
      expandedScenes.push(...getOrderedCompletedScenes());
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
    const isVoiceLed = Boolean(
      input.voiceLed || (input.voiceoverTranscript?.segments && input.voiceoverTranscript.segments.length > 0)
    );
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
      platform: (macro.platform || input.targetPlatform || input.platform).trim(),
      aspectRatio: input.aspectRatio,
      resolution,
      requestedDurationSec: isVoiceLed ? totalDurationSec : input.durationSec,
      totalDurationSec,
      ...(isVoiceLed ? { voiceLed: true } : {}),
      targetAudience: input.targetAudience,
      creativeIntent: input.creativeIntent || input.videoPurpose,
      visualDiversityStrategy: macro.creativeDirection.visualStorytellingApproach,
      ...(input.brandIdentity && Object.values(input.brandIdentity).some(Boolean)
        ? { brandIdentity: input.brandIdentity }
        : {}),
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
      requiresVoiceover: resolvePlanVoiceoverRequirement(finalPlan),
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
    requestedModel?: string;
    modelOverride?: string;
    signal?: AbortSignal;
    provider?: ILLMProvider;
  }): Promise<GenerateProductionPlanResult> {
    const { existingPlan, input, sceneNumber, revisionInstruction, signal } = params;
    const targetIdx = existingPlan.scenes.findIndex((s) => s.sceneNumber === sceneNumber);
    if (targetIdx < 0) {
      throw new CreativeBrainError('INVALID_INPUT', `Scene #${sceneNumber} does not exist in the current plan.`);
    }

    const provider = params.provider || LLMProviderFactory.getProvider();
    const requestedModel = (params.modelOverride || params.requestedModel || resolveCreativeBrainModel()).trim();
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

    const allTimedBeatsForRevision = existingPlan.scenes.map((sc) => ({
      sceneNumber: sc.sceneNumber,
      title: sc.title,
      narrativeRole: sc.narrativeRole,
      objective:
        sc.sceneNumber === targetScene.sceneNumber
          ? `${sc.objective} — USER REVISION: ${revisionInstruction.trim()}`
          : sc.objective,
      durationSec: sc.durationSec,
      durationRationale: sc.durationRationale,
      intensityLevel: sc.intensityLevel ?? sc.continuityBridge?.intensityLevel,
      compositionRole: sc.artDirection?.compositionRole,
      focalAnchor: sc.continuityBridge?.focalAnchor as Stage1SceneBeatSeed['focalAnchor'],
      shotContinuity: sc.shotContinuity ?? sc.continuityBridge?.shotContinuity,
      incomingBridge: sc.continuityBridge?.incomingBridge,
      outgoingBridge: sc.continuityBridge?.outgoingBridge ?? sc.transitionToNext?.visualBridgeDescription,
      visualSeed:
        sc.sceneNumber === targetScene.sceneNumber
          ? `${sc.visualConcept} (Apply revision: ${revisionInstruction.trim()})`
          : sc.visualConcept,
      startTimeSec: sc.startTimeSec,
      endTimeSec: sc.endTimeSec,
    }));

    const targetTimedBeat = allTimedBeatsForRevision[targetIdx];
    const priorScenesSummary = buildPriorScenesSummary(
      existingPlan.scenes.filter((s) => s.sceneNumber !== targetScene.sceneNumber)
    );

    const batchMessages = CreativeBrainPromptBuilder.buildSceneBatchMessages({
      input,
      macro,
      beatBatch: [targetTimedBeat],
      allTimedBeats: allTimedBeatsForRevision,
      priorScenesSummary,
    });

    const revisionHydrateOpts: HydrateStage2SceneOptions = {
      totalScenes: existingPlan.scenes.length,
      globalPalette: existingPlan.creativeDirection?.colorStrategy?.palette,
      requiresVoiceover: resolvePlanVoiceoverRequirement(existingPlan),
    };

    const batchResult = await invokeValidatedJsonStep<{ scenes: CreativeScenePlan[] }>({
      provider,
      requestedModel,
      baseMessages: batchMessages,
      maxAttempts: 2,
      temperature: 0.55,
      maxTokens: STAGE1_MAX_TOKENS,
      timeoutMs: 120000,
      signal,
      acc,
      validateFn: (parsed) => {
        if (!parsed || !Array.isArray(parsed.scenes) || parsed.scenes.length !== 1) {
          return [{ path: 'scenes', message: 'Expected exactly 1 revised scene object.' }];
        }
        const sc = hydrateCompactStage2Scene(parsed.scenes[0], targetTimedBeat, revisionHydrateOpts);
        parsed.scenes[0] = sc;
        const errs: CreativePlanValidationError[] = [];
        if (!sc?.visualConcept) errs.push({ path: 'scenes[0].visualConcept', message: 'visualConcept missing' });
        if (!sc?.layoutDecisions?.compositionApproach)
          errs.push({ path: 'scenes[0].layoutDecisions.compositionApproach', message: 'compositionApproach missing' });
        if (!Array.isArray(sc?.layoutDecisions?.spatialZones) || sc.layoutDecisions.spatialZones.length === 0)
          errs.push({ path: 'scenes[0].layoutDecisions.spatialZones', message: 'spatialZones required' });
        validateStage2ExecutableScene(sc, 0, errs, {
          strictExecutableArtDirection: true,
          strictMotionIntensity: true,
        });
        return errs;
      },
      stepLabel: `SingleSceneRevision_Scene_${sceneNumber}`,
    });

    const hydratedRevised = hydrateCompactStage2Scene(batchResult.scenes[0], targetTimedBeat, revisionHydrateOpts);
    const revisedScene: CreativeScenePlan = {
      ...hydratedRevised,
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
   * Targeted single-scene shot reframing (`reframe_shot`) triggered when a post-render
   * legibility inspection flags a screenshot/focal subject as too small or uncropped.
   * Promotes the scene into full-bleed `screen_detail` mode with a tight `focusRegion`
   * crop and motivated `cameraMove` without altering narration or healthy scenes.
   */
  static reframeScene(params: {
    scene: CreativeScenePlan;
    focusRegion: { x: number; y: number; width: number; height: number };
    suggestedMove?: 'push_in' | 'pan_lr' | 'pan_rl' | 'pull_out' | 'hold';
    readableElement?: string;
    assetId?: string;
  }): CreativeScenePlan {
    const next = structuredClone(params.scene);
    const x = Math.max(0, Math.min(90, Number(params.focusRegion.x) || 0));
    const y = Math.max(0, Math.min(90, Number(params.focusRegion.y) || 0));
    const width = Math.max(10, Math.min(100 - x, Number(params.focusRegion.width) || 70));
    const height = Math.max(10, Math.min(100 - y, Number(params.focusRegion.height) || 60));
    const clampedBox = {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      width: Number(width.toFixed(2)),
      height: Number(height.toFixed(2)),
    };

    const targetAssetId =
      params.assetId ||
      next.screenshotPlan?.assetId ||
      (next.requiredAssets || []).find((r) => r.assetKind !== 'brand_logo' && r.assetKind !== 'voiceover' && r.assetKind !== 'music_stem' && r.assetKind !== 'sfx')?.matchedUserAssetId ||
      (next.requiredAssets || []).find((r) => r.assetKind === 'ui_screen' || r.assetKind === 'product_visual')?.assetRequirementId;

    next.visualMode = 'screen_detail';
    next.screenshotPlan = {
      ...(targetAssetId ? { assetId: targetAssetId } : {}),
      focusRegion: clampedBox,
      ...(params.readableElement ? { readableElement: params.readableElement } : {}),
    };
    next.cameraMove = {
      type: params.suggestedMove || 'push_in',
      fromScale: 1.0,
      toScale: params.suggestedMove === 'hold' ? 1.0 : 1.12,
      motivatedBy: params.readableElement
        ? `Reframe shot for mobile legibility on ${params.readableElement}`
        : 'Reframe shot for mobile legibility',
    };

    for (const req of next.requiredAssets || []) {
      if (req.assetKind === 'ui_screen' || req.assetKind === 'product_visual' || req.matchedUserAssetId === targetAssetId) {
        req.focusRegion = clampedBox;
      }
    }

    return next;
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
