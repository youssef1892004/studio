/**
 * Muejam Studio — AI Creative Brain Prompt Builder (Two-Stage Orchestration)
 *
 * Stage 1 (Macro Direction): Devises overall artistic direction, color & editing strategy,
 * dynamic story-driven storyboard beat count, and global audio philosophy (~1.5k–2.5k tokens).
 *
 * Stage 2 (Scene Design): Expands batches of 1..4 storyboard beats into richly detailed,
 * non-template CreativeScenePlan specifications (~2k–4k tokens per batch), eliminating
 * any risk of hitting DeepSeek's 8,192 completion token ceiling even on long Arabic films.
 */

import {
  CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION,
  CreativeBriefInput,
  CreativeDirectionSpec,
  CreativePlanValidationError,
  EXECUTABLE_LAYOUT_ARCHETYPES,
  EXECUTABLE_TEXT_ENTRY_ANIMATIONS,
  EXECUTABLE_TEXT_HIERARCHIES,
  EXECUTABLE_TEXT_PLACEMENTS,
  GlobalAudioDirection,
  SceneFocalAnchor,
  SceneShotContinuity,
  StoryboardArchitecture,
  VISUAL_EXECUTION_MODES,
} from '@/lib/creative-brain/types';
import { formatValidationErrorsForRepair } from '@/lib/creative-brain/validator';
import { LLMMessage } from '@/server/providers/llm/ILLMProvider';
import {
  ASSET_PRIORITY_RULE,
  buildDemoProductionDoctrine,
  VOICEOVER_MASTER_CLOCK_RULE,
} from '../prompts/demo-production-doctrine';

const INFRASTRUCTURE_BRIEF_RE =
  /\b(server|servers|rack|racks|cloud|gpu|cpu|pcb|datacenter|data\s*center|liquid\s*cool\w*|kubernetes|cluster|devops|hardware|hosting|infrastructure|telemetry)\b|سيرفر|خوادم|مركز\s*بيانات|سحابي|تبريد/i;

export function isInfrastructureOrHardwareBrief(input: CreativeBriefInput): boolean {
  const hay = [
    input.brief,
    input.targetAudience,
    input.videoPurpose,
    input.visualPreferences?.aestheticDirection,
    input.visualPreferences?.referenceNotes,
  ]
    .filter(Boolean)
    .join(' ');
  return INFRASTRUCTURE_BRIEF_RE.test(hay);
}

export interface Stage1BeatPaletteMood {
  backgroundMood: string;
  primaryHex?: string;
  accentHex?: string;
  contrastMode?: 'dark' | 'light' | 'mixed_dynamic';
}

export interface Stage1BeatCopyIntent {
  headlineRole: 'hook' | 'claim' | 'proof' | 'brand' | 'breathing_pause';
  keyMessage: string;
}

export interface Stage1SceneBeatSeed {
  sceneNumber: number;
  title: string;
  narrativeRole: string;
  objective: string;
  durationSec: number;
  visualSeed: string;
  durationRationale?: string;
  intensityLevel?: number; // 1..10
  paletteMood?: Stage1BeatPaletteMood;
  compositionRole?:
    | 'hero_plate'
    | 'split_editorial'
    | 'kinetic_statement'
    | 'product_showcase'
    | 'data_story'
    | 'brand_reveal';
  focalAnchor?: SceneFocalAnchor;
  shotContinuity?: SceneShotContinuity;
  incomingBridge?: string;
  outgoingBridge?: string;
  copyIntent?: Stage1BeatCopyIntent;
  assetIntentHint?: string;
}

export interface Stage1MacroOutput {
  title: string;
  logline: string;
  briefSummary: string;
  language: 'ar' | 'en' | 'bilingual';
  textDirection: 'rtl' | 'ltr';
  platform: string;
  totalDurationSec: number;
  creativeDirection: CreativeDirectionSpec;
  storyboard: StoryboardArchitecture;
  sceneBeatSeeds: Stage1SceneBeatSeed[];
  audioDirection: GlobalAudioDirection;
}

export function resolveCanvasGeometry(aspectRatio: CreativeBriefInput['aspectRatio']): {
  width: number;
  height: number;
  fps: number;
} {
  switch (aspectRatio) {
    case '9:16':
      return { width: 1080, height: 1920, fps: 30 };
    case '1:1':
      return { width: 1080, height: 1080, fps: 30 };
    case '4:5':
      return { width: 1080, height: 1350, fps: 30 };
    case '16:9':
    default:
      return { width: 1920, height: 1080, fps: 30 };
  }
}

export function resolveLanguageAndDirection(
  brief: string,
  requested: CreativeBriefInput['language']
): { language: 'ar' | 'en' | 'bilingual'; textDirection: 'rtl' | 'ltr' } {
  if (requested === 'ar') {
    return { language: 'ar', textDirection: 'rtl' };
  }
  if (requested === 'en') {
    return { language: 'en', textDirection: 'ltr' };
  }
  if (requested === 'bilingual') {
    const hasArabic = /[\u0600-\u06FF]/.test(brief);
    return { language: 'bilingual', textDirection: hasArabic ? 'rtl' : 'ltr' };
  }
  const detectedAr = /[\u0600-\u06FF]/.test(brief);
  return {
    language: detectedAr ? 'ar' : 'en',
    textDirection: detectedAr ? 'rtl' : 'ltr',
  };
}

function buildBriefContextBlocks(input: CreativeBriefInput) {
  const { language, textDirection } = resolveLanguageAndDirection(input.brief, input.language);
  const resolution = resolveCanvasGeometry(input.aspectRatio);
  const brand = input.brandIdentity || {};
  const prefs = input.visualPreferences || {};
  const assets = input.availableAssets || [];

  const languageDirective =
    language === 'ar'
      ? `Language: Arabic (ar), textDirection: "rtl". Write all titles, headlines, voiceover lines, and creative explanations in crisp, clean contemporary Arabic WITHOUT optional tashkeel/diacritics (no fatha/shadda/tanween). Keep searchKeywords, generationPrompt, and micro engineering strings concise.`
      : language === 'bilingual'
        ? `Language: Bilingual (ar + en), textDirection: "${textDirection}". Blend clean Arabic (without tashkeel) and English naturally where brand terminology warrants it.`
        : `Language: English (en), textDirection: "ltr". Write all creative direction, headlines, scripts, and rationale in clear idiomatic English.`;

  const brandBlock =
    [
      brand.brandName ? `- Brand Name: ${brand.brandName}` : null,
      brand.websiteUrl ? `- Website: ${brand.websiteUrl}` : null,
      brand.tagline ? `- Tagline: ${brand.tagline}` : null,
      brand.toneOfVoice ? `- Tone of Voice: ${brand.toneOfVoice}` : null,
      brand.primaryColor ? `- Primary Color: ${brand.primaryColor}` : null,
      brand.secondaryColor ? `- Secondary Color: ${brand.secondaryColor}` : null,
      brand.accentColor ? `- Accent Color: ${brand.accentColor}` : null,
      brand.logoUrl ? `- Brand Logo Provided: yes` : null,
      brand.mustInclude?.length ? `- Must Include: ${brand.mustInclude.join('; ')}` : null,
      brand.avoid?.length ? `- Avoid: ${brand.avoid.join('; ')}` : null,
    ]
      .filter(Boolean)
      .join('\n') || '- Infer authentic brand tone from brief.';

  const visualPrefsBlock =
    [
      prefs.aestheticDirection ? `- Aesthetic Direction: ${prefs.aestheticDirection}` : null,
      prefs.pacingPreference && prefs.pacingPreference !== 'auto'
        ? `- Pacing Preference: ${prefs.pacingPreference}`
        : null,
      prefs.colorMood ? `- Color Mood: ${prefs.colorMood}` : null,
      typeof prefs.preferMotionGraphics === 'boolean'
        ? `- Motion Graphics Focus: ${prefs.preferMotionGraphics}`
        : null,
      typeof prefs.preferRealFootage === 'boolean'
        ? `- Live Footage Focus: ${prefs.preferRealFootage}`
        : null,
      prefs.referenceNotes ? `- Creative Reference Notes: ${prefs.referenceNotes}` : null,
    ]
      .filter(Boolean)
      .join('\n') || '- Open to best creative judgment.';

  const assetsBlock =
    assets.length > 0
      ? assets
          .map(
            (a, i) =>
              `${i + 1}. [id="${a.id}"] "${a.name}" (${a.mediaType}, role=${a.role || 'general'})${a.description ? `: ${a.description}` : ''}`
          )
          .join('\n')
      : 'None pre-uploaded — invent required visual assets cleanly.';

  return { language, textDirection, resolution, languageDirective, brandBlock, visualPrefsBlock, assetsBlock };
}

export class CreativeBrainPromptBuilder {
  /**
   * Stage 1: Macro Creative Direction, Dynamic Storyboard & Global Audio Direction.
   */
  public static buildMacroPlanningMessages(input: CreativeBriefInput): LLMMessage[] {
    const ctx = buildBriefContextBlocks(input);
    const hasTranscriptSegments = Boolean(
      input.voiceoverTranscript?.segments && input.voiceoverTranscript.segments.length > 0
    );
    const isVoiceLed = Boolean(input.voiceLed || hasTranscriptSegments);
    const doctrineBlock = buildDemoProductionDoctrine({
      width: ctx.resolution.width,
      height: ctx.resolution.height,
      aspectRatio: input.aspectRatio,
      voiceLed: isVoiceLed,
      includeClassicCardMode: true,
    });
    const transcriptBlock = hasTranscriptSegments
      ? `\nSUPPLIED VOICEOVER TRANSCRIPT SEGMENTS (MASTER CLOCK, total=${input.voiceoverTranscript!.durationSec.toFixed(2)}s):\n` +
        input.voiceoverTranscript!.segments
          .map(
            (seg, idx) =>
              `${idx + 1}. [${seg.startSec.toFixed(2)}s -> ${seg.endSec.toFixed(2)}s] (${Math.max(0.2, seg.endSec - seg.startSec).toFixed(2)}s): "${seg.text}"`
          )
          .join('\n')
      : '';

    const systemPrompt = `You are the Lead Film Director & Creative Strategist at Muejam Studio.
Formulate the MACRO creative architecture (Creative Direction, Storyboard Beats, and Global Audio Direction) for an original video project.

${doctrineBlock}

NON-NEGOTIABLE RULES:
1. NOT A TEMPLATE GENERATOR: Do NOT fall back to formulaic arcs ("Hook -> Problem -> Solution -> Closing Logo CTA Card") unless truly justified. Invent an original artistic thesis and narrative progression fit for this exact brief, audience, and medium.
2. COHESIVE FILM CONTINUITY & VISUAL DIVERSITY: Every beat in "sceneBeatSeeds" MUST connect seamlessly into the next via "incomingBridge", "outgoingBridge", "shotContinuity", "focalAnchor", "intensityLevel" (1-10), "paletteMood", "compositionRole", "copyIntent", and "assetIntentHint" so the video plays as ONE continuous film — NEVER independent disconnected slides and NEVER repeating identical framing/backdrop across adjacent beats.
3. DOMAIN-AUTHENTIC COLOR PROGRESSION: Design "colorStrategy.progressionAcrossScenes" and each beat's "paletteMood" around the actual emotional journey, brand colors, and subject matter (warm editorial, sunlit studio, vibrant kinetic, luxury minimal, or dramatic contrast — never force a uniform palette unless justified by the brief or brand).
4. CONTENT-DRIVEN SCENE COUNT & NON-UNIFORM PACING: Choose how many scenes this story needs (usually 3 to 8 depending on emotional tempo, platform cadence, and ~${input.durationSec}s budget) and justify that count in storyboard.sceneCountRationale. Assign NON-UNIFORM, role-appropriate durations (NEVER split into identical flat slabs like 5s, 5s, 5s, 5s) with a brief "durationRationale" per beat: keep opening hooks crisp, give core demo/proof beats proportional room, and size closing brand/CTA beats to format and duration.
5. ${
      isVoiceLed
        ? VOICEOVER_MASTER_CLOCK_RULE
        : `HARD DURATION CONSTRAINT: The exact sum of sceneBeatSeeds[].durationSec MUST equal ${input.durationSec}s (strict tolerance ±0.5s). Never inflate to ${input.durationSec + 5}s or exceed ${input.durationSec}s.`
    }
6. ${ctx.languageDirective}
7. Output compact JSON only (no markdown fences, no pretty indentation).

JSON SCHEMA:
{
  "title": "string",
  "logline": "string (1-2 sentences)",
  "briefSummary": "string (concise analytical summary)",
  "language": "${ctx.language}",
  "textDirection": "${ctx.textDirection}",
  "platform": "${input.platform}",
  "totalDurationSec": number,
  "creativeDirection": {
    "artisticDirection": "string",
    "visualStorytellingApproach": "string",
    "cinematicLanguage": "string (framing, optics/lens feel, light contrast)",
    "colorStrategy": {
      "concept": "string",
      "palette": {
        "primary": "#RRGGBB",
        "secondary": "#RRGGBB",
        "accent": "#RRGGBB",
        "background": "#RRGGBB",
        "surface": "#RRGGBB",
        "textPrimary": "#RRGGBB",
        "textMuted": "#RRGGBB"
      },
      "contrastMode": "dark" | "light" | "mixed_dynamic",
      "progressionAcrossScenes": "string"
    },
    "editingRhythm": {
      "pacingProfile": "string (descriptive rhythm name)",
      "averageCutCadenceSec": number,
      "energyCurve": [{ "phase": "string", "energyLevel": number (1-10), "description": "string" }],
      "rhythmNotes": "string"
    },
    "overallCreativeConcept": "string",
    "creativeThesisRationale": "string"
  },
  "audioDirection": {
    "overallAudioPhilosophy": "string",
    "voiceoverStrategy": {
      "required": boolean,
      "narratorPersona": "string",
      "deliveryArc": "string",
      "languageAndDialect": "string",
      "pacingGuidelines": "string"
    },
    "musicDirection": {
      "genreAndStyle": "string",
      "emotionalArc": "string",
      "tempoBpmRange": "string",
      "instrumentationPalette": ["string"],
      "duckingStrategy": "string",
      "musicPromptForSourcing": "string (English prompt for music library/gen)"
    },
    "soundDesignDirection": {
      "sonicSignature": "string",
      "transitionAudioGrammar": "string",
      "spatialLayeringNotes": "string"
    },
    "synchronizationPlan": {
      "masterTimingDiscipline": "string",
      "keySyncPoints": [{ "timeSec": number, "visualEvent": "string", "audioEvent": "string", "creativeEffect": "string" }]
    }
  },
  "storyboard": {
    "sceneCount": integer (must equal sceneBeatSeeds.length),
    "sceneCountRationale": "string",
    "narrativeArc": "string",
    "pacingBreakdown": "string",
    "progressionBeats": [{ "sceneIndex": integer (1-based), "beatName": "string", "emotionalShift": "string", "cognitiveGoal": "string" }]
  },
  "sceneBeatSeeds": [
    {
      "sceneNumber": integer (1..N),
      "title": "string",
      "narrativeRole": "string (original dramatic role)",
      "objective": "string",
      "durationSec": number (> 0, non-uniform role-driven pacing),
      "durationRationale": "string (concise reason for this beat's duration)",
      "intensityLevel": integer (1..10 matching editingRhythm.energyCurve),
      "paletteMood": {
        "backgroundMood": "string",
        "primaryHex": "#RRGGBB",
        "accentHex": "#RRGGBB",
        "contrastMode": "dark" | "light" | "mixed_dynamic"
      },
      "compositionRole": "hero_plate" | "split_editorial" | "kinetic_statement" | "product_showcase" | "data_story" | "brand_reveal",
      "focalAnchor": "left" | "right" | "center" | "top" | "bottom",
      "shotContinuity": "continuous" | "new_visual" | "transition",
      "incomingBridge": "string (how this beat visually inherits from the previous beat, or 'opening_hook' for scene 1)",
      "outgoingBridge": "string (how this beat hands motion/light/subject into the next beat, or 'brand_hold' for final scene)",
      "copyIntent": {
        "headlineRole": "hook" | "claim" | "proof" | "brand" | "breathing_pause",
        "keyMessage": "string (short audience-facing core message, empty only on breathing_pause)"
      },
      "assetIntentHint": "string (core semantic subject/action for visual sourcing, separated from renderer FX)",
      "visualSeed": "string (1 sentence describing the core visual idea)"
    }
  ]
}`;

    const targetPlatform = (input.targetPlatform || input.platform || 'youtube').trim();
    const creativeIntent = (input.creativeIntent || input.videoPurpose || '').trim();

    const userPrompt = `BRIEF: ${input.brief.trim()}
AUDIENCE: ${input.targetAudience.trim()}
PURPOSE / INTENT: ${creativeIntent}
PLATFORM & FORMAT: ${targetPlatform} | ${input.aspectRatio} (${ctx.resolution.width}x${ctx.resolution.height} @ ${ctx.resolution.fps}fps) | ~${input.durationSec}s

BRAND IDENTITY:
${ctx.brandBlock}

VISUAL PREFERENCES:
${ctx.visualPrefsBlock}

AVAILABLE ASSETS:
${ctx.assetsBlock}${transcriptBlock}

Generate compact valid JSON now.`;

    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
  }

  /**
   * Stage 2: Scene-Level Design & Choreography for a batch of storyboard beats.
   */
  public static buildSceneBatchMessages(params: {
    input: CreativeBriefInput;
    macro: Stage1MacroOutput;
    beatBatch: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>;
    allTimedBeats?: Array<Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>;
    priorScenesSummary?: Array<{
      sceneNumber: number;
      compositionRole?: string;
      environmentSetting?: string;
      visualMetaphor?: string;
      negativeSpaceZone?: string;
      assetKinds: string[];
    }>;
  }): LLMMessage[] {
    const { input, macro, beatBatch, allTimedBeats = [], priorScenesSummary = [] } = params;
    const ctx = buildBriefContextBlocks(input);
    const allowInfraPrimitives = isInfrastructureOrHardwareBrief(input);

    const primitiveEnumStr = allowInfraPrimitives
      ? '"server_rack_lights" | "data_streams" | "particle_field" | "energy_storm_transform" | "network_expansion" | "volumetric_light_rays" | "heat_stress_pulse" | "logo_reveal_stage" | "kinetic_underline_sweep"'
      : '"volumetric_light_rays" | "particle_field" | "kinetic_underline_sweep" | "logo_reveal_stage" | "data_streams" | "network_expansion" | "energy_storm_transform"';

    const primitiveGuidance = allowInfraPrimitives
      ? 'server_rack_lights, data_streams, energy_storm_transform, network_expansion, volumetric_light_rays, heat_stress_pulse, logo_reveal_stage, kinetic_underline_sweep (reserve particle_field ONLY for restrained ambient dust, never confetti)'
      : 'volumetric_light_rays (soft atmospheric light beams), kinetic_underline_sweep (crisp accent rule), logo_reveal_stage (radial brand spotlight), data_streams (flowing light ribbons/streaks), network_expansion (constellation/connection lines), energy_storm_transform (swirling energy convergence), and particle_field (ONLY for restrained ambient dust, never confetti)';

    const hasTranscriptSegments = Boolean(
      input.voiceoverTranscript?.segments && input.voiceoverTranscript.segments.length > 0
    );
    const isVoiceLed = Boolean(input.voiceLed || hasTranscriptSegments);
    const doctrineBlock = buildDemoProductionDoctrine({
      width: ctx.resolution.width,
      height: ctx.resolution.height,
      aspectRatio: input.aspectRatio,
      voiceLed: isVoiceLed,
      includeClassicCardMode: true,
    });

    const systemPrompt = `You are the Lead Motion Design Director & Cinematographer at Muejam Studio executing Stage 2 of a Creative Production Plan.
You must transform the assigned Storyboard Beat Seeds into compact, executable, domain-authentic CreativeScenePlan JSON objects matching the locked Creative Direction, Brand Identity, Neighbor Continuity Window, and Audio Direction.

${doctrineBlock}

STRICT DESIGN MANDATES:
1. EXECUTABLE ART DIRECTION, CONTINUITY & COLOR PROGRESSION PER SCENE: Every scene MUST specify:
   - "scenePalette": { "background", "surface", "primary", "secondary", "textPrimary" } as valid #RRGGBB colors evolving smoothly from each beat's Stage 1 "paletteMood" and "Color Progression" (with high textPrimary-on-background contrast; never lock every scene to one static hue).
   - "visualExecutionMode": one of ${VISUAL_EXECUTION_MODES.map((m) => `"${m}"`).join(' | ')}.
   - "visualMode": optional high-impact display mode ("screen_hero" | "screen_detail" | "kinetic_text" | "footage" | "brand_reveal"). For product/UI screenshots in tight frames, prefer "screen_hero" or "screen_detail" paired with "screenshotPlan": { "assetId", "focusRegion": { "x", "y", "width", "height" }, "readableElement" } and "cameraMove": { "type": "push_in" | "pan_lr" | "pan_rl" | "pull_out" | "hold", "fromScale", "toScale", "motivatedBy" }.
   - "layoutArchetype": one of ${EXECUTABLE_LAYOUT_ARCHETYPES.map((a) => `"${a}"`).join(' | ')} (vary adjacent scenes).
   - "artDirection": concise unique environmentSetting, lightingDesign, visualMetaphor, compositionRole, focalSubject, negativeSpaceZone. NEVER repeat earlier framing or emit preset enum names inside "layoutDecisions.compositionApproach".
   - "continuityBridge": { "incomingBridge", "outgoingBridge", "focalAnchor", "intensityLevel" (1..10), "relationshipToPrevious", "relationshipToNext", "shotContinuity" } honoring each beat's prevBeat/nextBeat neighbor window so adjacent scenes flow as one continuous film.
2. REAL MOTION, SEMANTIC ASSET INTENT & TEXT-FREE PLATES: ${ASSET_PRIORITY_RULE} Match media to the actual brief ("video_footage", "still_image", "product_visual", "ui_screen", "custom_illustration", or "motion_graphic_primitive"). On visual assets, provide "assetIntent": { "coreSubjectAction", "synthesizableFx", "framingAngle", "optionalAesthetics" } and keep "searchKeywords" focused strictly on 2-4 concrete photographic subject/action words (NEVER put company names or renderer FX words in searchKeywords). Strictly enforce text-free image generationPrompts (no baked-in text, letters, logos, gibberish, or fake widgets). OMIT "generationPrompt" on "sfx", "music_stem", and "texture_overlay" assets.
3. PURPOSEFUL MOTION CHOREOGRAPHY & NORMALIZED INTENSITY: Design cameraMovement (including cameraStyle), animationInstructions (choreographyConcept, timingBeats, continuousMotionNotes, concise initial/final states), transitionToNext (on the final scene use type="hold_on_brand" with a short motivatedBy), and 1..2 purposeful "motionPrimitives" chosen from: ${primitiveGuidance}. Every "motionPrimitives[].intensity" MUST be a decimal strictly in [0.1, 1.0] (e.g., 0.35 to 0.85 — NEVER 1..10). Use exact enum values for typography.hierarchy, typography.entryAnimation, typography.placement (e.g. "bottom_lower_third", not "lower_third"), visualExecutionMode, and layoutArchetype.
4. CANONICAL COMPACT TYPOGRAPHY & AUDIENCE-FACING UI CARDS: Emit canonical "typography" ({ headline, supportingCopy, highlightWords, hierarchy, entryAnimation, placement }) — OMIT redundant "textAndTypography" unless you need specific "calloutElements" (downstream automatically mirrors "typography" into "textAndTypography"). For "product_showcase" / "editorial_ui_showcase" / "data_story_cards" scenes, optionally include 2..3 concise audience-facing "uiShowcaseCards": [{ "title", "subtitle", "badge" }] (NEVER internal technical labels). When voiceover is disabled, key narrative beats MUST carry concise, meaningful typography.headline copy; allow at most 1-2 "breathing_pause" scenes across the whole video.
5. GUARANTEED BRAND REVEAL: For "brand_reveal" / "brand_lockup_reveal" scenes, ALWAYS place the actual project brand name (from BRAND IDENTITY or the brief) in "typography.headline" so a clean typographic wordmark renders even if no logo file is uploaded, and keep any uploaded logo large, centered, and free of placeholder boxes.
6. BOUNDED VISIBLE ZONES & COMPACT PROSE: Provide 2 to 3 "spatialZones" per scene inside safe margins representing ONLY visible content regions. Treat negativeSpaceZone as a layout constraint — NEVER emit "negative_space", "breathing_room", or "safe_area" as a spatialZones entry, and never duplicate a brand logo across two zones. Keep layoutDecisions prose concise and OMIT redundant "layeringAndDepth" unless essential.
7. TIMING & NARRATION WORD BUDGET: Keep each scene's "durationSec", "startTimeSec", and "endTimeSec" EXACTLY equal to its assigned beat timing below. Anchor "timingBeats[].offsetSec" strictly inside [0, durationSec] and respect "maxSpokenWords". Never repeat titles, headlines, spokenScripts, or visualConcepts across scenes.
8. COMPACT JSON DISCIPLINE: Output compact single-line JSON only (no indentation spaces); match asset IDs ONLY from AVAILABLE PROJECT ASSETS if truly relevant.
9. ${ctx.languageDirective}

OUTPUT JSON CONTRACT (COMPACT):
{
  "scenes": [
    {
      "sceneId": "scene_01",
      "sceneNumber": 1,
      "title": "string",
      "narrativeRole": "string",
      "objective": "string",
      "durationSec": number,
      "durationRationale": "string",
      "shotContinuity": "continuous" | "new_visual" | "transition",
      "intensityLevel": integer (1..10),
      "startTimeSec": number,
      "endTimeSec": number,
      "visualConcept": "string (1 concise sentence of concrete visual action onscreen)",
      "visualMode": "screen_hero" | "screen_detail" | "kinetic_text" | "footage" | "brand_reveal",
      "screenshotPlan": {
        "assetId": "optional asset id",
        "focusRegion": { "x": number, "y": number, "width": number, "height": number },
        "readableElement": "optional concise description of key UI panel"
      },
      "cameraMove": {
        "type": "push_in" | "pan_lr" | "pan_rl" | "pull_out" | "hold",
        "fromScale": number,
        "toScale": number,
        "motivatedBy": "string"
      },
      "scenePalette": {
        "background": "#RRGGBB",
        "surface": "#RRGGBB",
        "primary": "#RRGGBB",
        "secondary": "#RRGGBB",
        "textPrimary": "#RRGGBB"
      },
      "visualExecutionMode": ${VISUAL_EXECUTION_MODES.map((m) => `"${m}"`).join(' | ')},
      "layoutArchetype": ${EXECUTABLE_LAYOUT_ARCHETYPES.map((a) => `"${a}"`).join(' | ')},
      "typography": {
        "headline": "string (meaningful display line or brand name; omit only on breathing_pause)",
        "supportingCopy": "string (optional concise supporting line)",
        "highlightWords": ["string"],
        "hierarchy": ${EXECUTABLE_TEXT_HIERARCHIES.map((h) => `"${h}"`).join(' | ')},
        "entryAnimation": ${EXECUTABLE_TEXT_ENTRY_ANIMATIONS.map((e) => `"${e}"`).join(' | ')},
        "placement": ${EXECUTABLE_TEXT_PLACEMENTS.map((p) => `"${p}"`).join(' | ')}
      },
      "continuityBridge": {
        "incomingBridge": "string",
        "outgoingBridge": "string",
        "focalAnchor": "left" | "right" | "center" | "top" | "bottom",
        "intensityLevel": integer (1..10),
        "relationshipToPrevious": "string",
        "relationshipToNext": "string",
        "shotContinuity": "continuous" | "new_visual" | "transition"
      },
      "uiShowcaseCards": [{ "title": "string", "subtitle": "optional string", "badge": "optional string" }],
      "artDirection": {
        "environmentSetting": "string (concise)",
        "lightingDesign": "string (concise)",
        "visualMetaphor": "string (concise)",
        "colorMoodShift": "string",
        "compositionRole": "hero_plate" | "split_editorial" | "kinetic_statement" | "product_showcase" | "data_story" | "brand_reveal",
        "focalSubject": "string",
        "negativeSpaceZone": "left" | "right" | "top" | "bottom" | "center" | "lower_third",
        "avoidMotifs": ["string"]
      },
      "layoutDecisions": {
        "compositionApproach": "string (concise spatial architecture)",
        "focalPoint": "string",
        "visualHierarchy": ["1st read", "2nd read"],
        "spatialZones": [
          {
            "zoneId": "z1",
            "role": "string",
            "boundsPercent": { "x": number, "y": number, "width": number, "height": number },
            "contentDescription": "string",
            "layerDepth": "background" | "midground" | "foreground" | "overlay"
          }
        ],
        "negativeSpaceUsage": "string"
      },
      "requiredAssets": [
        {
          "assetRequirementId": "req_01",
          "assetKind": "video_footage" | "still_image" | "product_visual" | "brand_logo" | "ui_screen" | "custom_illustration" | "motion_graphic_primitive" | "texture_overlay" | "voiceover" | "music_stem" | "sfx",
          "role": "background" | "hero_subject" | "supporting_broll" | "brand_mark" | "data_visual" | "overlay" | "audio",
          "description": "string",
          "visualStyleNotes": "string",
          "searchKeywords": ["english core subject keyword"],
          "assetIntent": {
            "coreSubjectAction": "string (visual assets only)",
            "synthesizableFx": ["optional renderer fx"],
            "framingAngle": "optional framing",
            "optionalAesthetics": "optional mood"
          },
          "generationPrompt": "optional text-free english prompt (visual plates ONLY — omit on sfx/music_stem/texture_overlay)",
          "matchedUserAssetId": "optional asset id",
          "priority": "essential" | "recommended" | "optional"
        }
      ],
      "cameraMovement": {
        "movementType": "string",
        "framing": "string",
        "motionPathDescription": "string",
        "speedCurve": "string",
        "intensity": "subtle" | "moderate" | "dynamic",
        "cameraStyle": "dolly_push" | "dolly_pull" | "tracking_pan" | "orbital_shift" | "crane_aerial" | "handheld_tension" | "controlled_reveal",
        "perspectiveTiltDeg": number
      },
      "animationInstructions": {
        "choreographyConcept": "string",
        "initialVisualState": "string",
        "finalVisualState": "string",
        "motionPrimitives": [
          {
            "primitive": ${primitiveEnumStr},
            "layerDepth": "background" | "midground" | "foreground" | "overlay",
            "intensity": number (0.1..1.0 strictly),
            "direction": "upward" | "inward" | "outward" | "left_to_right" | "right_to_left" | "radial",
            "description": "string"
          }
        ],
        "timingBeats": [
          { "offsetSec": number, "durationSec": number, "target": "string", "action": "string", "easingFeel": "string" }
        ],
        "continuousMotionNotes": "string"
      },
      "transitionToNext": {
        "type": "string",
        "durationSec": number,
        "visualBridgeDescription": "string",
        "motivatedBy": "string"
      },
      "audioInstructions": {
        "narration": {
          "hasVoiceover": boolean,
          "spokenScript": "string",
          "vocalDeliveryTone": "string",
          "pacingWpmTarget": number,
          "syncWithVisualCue": "string"
        },
        "musicCue": {
          "roleInScene": "string",
          "energyLevel": number (1-10),
          "instrumentationFocus": "string",
          "dynamicChange": "string"
        },
        "soundEffects": [
          {
            "cueTimeOffsetSec": number,
            "sfxDescription": "string",
            "sonicPurpose": "string",
            "intensity": "subtle" | "medium" | "prominent",
            "searchKeywords": ["english sfx keyword"]
          }
        ],
        "audioTransitionNote": "string"
      },
      "creativeRationale": "string (1 concise sentence)"
    }
  ]
}`;

    const wordsPerSec = ctx.language === 'ar' ? 2.0 : 2.3;
    const allBeatsByNumber = new Map<number, Stage1SceneBeatSeed & { startTimeSec: number; endTimeSec: number }>();
    for (const b of allTimedBeats) {
      allBeatsByNumber.set(b.sceneNumber, b);
    }
    for (const b of beatBatch) {
      if (!allBeatsByNumber.has(b.sceneNumber)) {
        allBeatsByNumber.set(b.sceneNumber, b);
      }
    }

    const beatsWithContext = beatBatch.map((b) => {
      const prev = allBeatsByNumber.get(b.sceneNumber - 1);
      const next = allBeatsByNumber.get(b.sceneNumber + 1);
      return {
        ...b,
        maxSpokenWords: Math.max(4, Math.floor(Math.max(1.5, b.durationSec) * wordsPerSec)),
        prevBeat: prev
          ? {
              sceneNumber: prev.sceneNumber,
              title: prev.title,
              narrativeRole: prev.narrativeRole,
              outgoingBridge: prev.outgoingBridge,
              focalAnchor: prev.focalAnchor,
              paletteMood: prev.paletteMood,
            }
          : null,
        nextBeat: next
          ? {
              sceneNumber: next.sceneNumber,
              title: next.title,
              narrativeRole: next.narrativeRole,
              incomingBridge: next.incomingBridge,
              visualSeed: next.visualSeed,
            }
          : null,
      };
    });

    const targetPlatform = (input.targetPlatform || input.platform || macro.platform || 'youtube').trim();
    const creativeIntent = (input.creativeIntent || input.videoPurpose || '').trim();

    const userPrompt = `PROJECT TITLE: "${macro.title}"
PLATFORM & INTENT: ${targetPlatform} | ${creativeIntent}
BRAND IDENTITY:
${ctx.brandBlock}

LOCKED CREATIVE DIRECTION:
- Overall Concept: ${macro.creativeDirection.overallCreativeConcept}
- Artistic Direction: ${macro.creativeDirection.artisticDirection}
- Cinematic Language: ${macro.creativeDirection.cinematicLanguage}
- Color Progression: ${macro.creativeDirection.colorStrategy.progressionAcrossScenes} (Primary: ${macro.creativeDirection.colorStrategy.palette.primary}, Accent: ${macro.creativeDirection.colorStrategy.palette.accent}, Bg: ${macro.creativeDirection.colorStrategy.palette.background})
- Editing Rhythm: ${macro.creativeDirection.editingRhythm.pacingProfile}
- Voiceover Strategy: ${macro.audioDirection.voiceoverStrategy.required ? `${macro.audioDirection.voiceoverStrategy.narratorPersona} (${macro.audioDirection.voiceoverStrategy.pacingGuidelines})` : 'Pure visual/music (no voiceover unless marked)'}
- Music Style: ${macro.audioDirection.musicDirection.genreAndStyle} (${macro.audioDirection.musicDirection.tempoBpmRange})
- Canvas: ${ctx.resolution.width}x${ctx.resolution.height} (${input.aspectRatio}), Direction: ${ctx.textDirection}

AVAILABLE PROJECT ASSETS:
${ctx.assetsBlock}

PRIOR EXPANDED SCENES SUMMARY (DO NOT REPEAT THESE COMPOSITIONS OR MOTIFS):
${priorScenesSummary.length > 0 ? JSON.stringify(priorScenesSummary) : 'Use each beat prevBeat/nextBeat neighbor continuity window below to maintain seamless film continuity without repeating adjacent compositions.'}

GENERATE SCENE SPECS FOR THESE EXACT BEATS (honor prevBeat/nextBeat continuity, paletteMood, focalAnchor, copyIntent, and maxSpokenWords strictly):
${JSON.stringify(beatsWithContext)}

Return ONLY valid compact JSON { "scenes": [...] } matching all ${beatBatch.length} scene beats in order.`;

    return [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
  }

  public static buildRepairMessages(
    originalMessages: LLMMessage[],
    rawInvalidResponse: string,
    validationErrors: CreativePlanValidationError[]
  ): LLMMessage[] {
    const formattedErrors = formatValidationErrorsForRepair(validationErrors);
    const trimmedRaw =
      rawInvalidResponse.length > 8000
        ? rawInvalidResponse.slice(0, 8000) + '\n...[truncated]'
        : rawInvalidResponse;

    return [
      ...originalMessages,
      { role: 'assistant', content: trimmedRaw },
      {
        role: 'user',
        content: `Your JSON failed strict validation:\n${formattedErrors}\n\nRepair and return ONLY complete compact JSON matching schemaVersion "${CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION}".`,
      },
    ];
  }
}
