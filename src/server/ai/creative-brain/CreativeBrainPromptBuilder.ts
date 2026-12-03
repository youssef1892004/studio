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
  GlobalAudioDirection,
  StoryboardArchitecture,
} from '@/lib/creative-brain/types';
import { formatValidationErrorsForRepair } from '@/lib/creative-brain/validator';
import { LLMMessage } from '@/server/providers/llm/ILLMProvider';

export interface Stage1SceneBeatSeed {
  sceneNumber: number;
  title: string;
  narrativeRole: string;
  objective: string;
  durationSec: number;
  visualSeed: string;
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

    const systemPrompt = `You are the Lead Film Director & Creative Strategist at Muejam Studio.
Formulate the MACRO creative architecture (Creative Direction, Storyboard Beats, and Global Audio Direction) for an original video project.

NON-NEGOTIABLE RULES:
1. NOT A TEMPLATE GENERATOR: Do NOT fall back to formulaic arcs ("Hook -> Problem -> Solution -> Closing Logo CTA Card") unless truly justified. Invent an original artistic thesis and narrative progression fit for this exact brief, audience, and medium.
2. VISUAL DIVERSITY ACROSS BEATS: Every beat in "sceneBeatSeeds[].visualSeed" MUST describe a concrete, visually distinct environment, subject, or visual metaphor (NEVER repeat the same isometric server grid, dark terminal card, or telemetry chart across multiple scenes).
3. CONTENT-DRIVEN SCENE COUNT: Choose how many scenes this story needs (usually 3 to 8 depending on emotional tempo, platform cadence, and ~${input.durationSec}s budget) and justify that count in storyboard.sceneCountRationale.
4. HARD DURATION CONSTRAINT: The exact sum of sceneBeatSeeds[].durationSec MUST equal ${input.durationSec}s (strict tolerance ±0.5s). Never inflate to ${input.durationSec + 5}s or exceed ${input.durationSec}s.
5. ${ctx.languageDirective}
6. Output compact JSON only (no markdown fences, no pretty indentation).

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
      "durationSec": number (> 0),
      "visualSeed": "string (1 sentence describing the core visual idea)"
    }
  ]
}`;

    const userPrompt = `BRIEF: ${input.brief.trim()}
AUDIENCE: ${input.targetAudience.trim()}
PURPOSE: ${input.videoPurpose.trim()}
PLATFORM & FORMAT: ${input.platform} | ${input.aspectRatio} (${ctx.resolution.width}x${ctx.resolution.height} @ ${ctx.resolution.fps}fps) | ~${input.durationSec}s

BRAND IDENTITY:
${ctx.brandBlock}

VISUAL PREFERENCES:
${ctx.visualPrefsBlock}

AVAILABLE ASSETS:
${ctx.assetsBlock}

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
    priorScenesSummary?: Array<{
      sceneNumber: number;
      compositionRole?: string;
      environmentSetting?: string;
      visualMetaphor?: string;
      negativeSpaceZone?: string;
      assetKinds: string[];
    }>;
  }): LLMMessage[] {
    const { input, macro, beatBatch, priorScenesSummary = [] } = params;
    const ctx = buildBriefContextBlocks(input);

    const systemPrompt = `You are the Lead Motion Design Director & Cinematographer at Muejam Studio executing Stage 2 of a Creative Production Plan.
You must transform the assigned Storyboard Beat Seeds into richly detailed CreativeScenePlan JSON objects matching the locked Creative Direction and Audio Direction.

STRICT DESIGN MANDATES:
1. ORIGINAL ART DIRECTION PER SCENE (NO GENERIC DASHBOARDS OR REPEATED MOTIFS): Give every scene an individual visual identity via "artDirection" (environmentSetting, lightingDesign, visualMetaphor, compositionRole, focalSubject, negativeSpaceZone). Vary compositionRole and negativeSpaceZone across adjacent scenes, NEVER repeat isometric grids, terminal windows, or dark telemetry cards from earlier scenes, and NEVER emit preset enum names ("split_screen", "floating_cards", "cinematic_hero", "timeline_process", "infographic_data", "animated_typography") in "layoutDecisions.compositionApproach".
2. REAL MOTION & TEXT-FREE VISUALS (NOT STATIC SLIDES OR PARTY EFFECTS): Prefer "video_footage" alongside or instead of static "still_image" whenever dynamic movement (data centers, liquid cooling, server hardware, enterprise architecture) strengthens the scene. When generating "still_image" / "custom_illustration" plates, author rich English "generationPrompt" descriptions with dark graphite/navy engineering polish, tactile studio lighting, depth, and clean open negative space matching negativeSpaceZone. Strictly forbid baked-in text, letters, logos, UI widgets, watermarks, static wireframe clouds, static city-with-triangles, golden bokeh, wedding/party lights, confetti, glitter, fireworks, or decorative laser spots inside generationPrompt.
3. PURPOSEFUL PER-SCENE MOTION CHOREOGRAPHY & CONTINUOUS TRANSITIONS: Design every scene's initialVisualState, mainSubjectMovement, cameraMovement (including cameraStyle), secondaryMotion, audioSyncNotes, finalVisualState, transitionToNext (visibly connecting each scene's energy or light into the next scene), and 1..2 purposeful "motionPrimitives" (choose from: server_rack_lights, data_streams, energy_storm_transform, network_expansion, volumetric_light_rays, heat_stress_pulse, logo_reveal_stage, kinetic_underline_sweep — reserve particle_field ONLY for restrained micro dust, never confetti) across distinct depth planes so scenes never look like static images with decorative circles.
4. CLEAN BRAND REVEAL & ADJACENT VARIETY: Keep one cohesive enterprise surface polarity across scenes while varying camera framing and focal subjects. For brand_reveal scenes, keep the official brand logo large, clean, centered, and free of white placeholder boxes with a readable headline/CTA.
5. BOUNDED GEOMETRY & SAFE MARGINS: Provide 2 to 3 "spatialZones" per scene using clean percentage coordinates inside safe margins (x: 8..92, y: 8..92) respecting RTL/LTR hierarchy. Never duplicate a brand logo in two zones of the same scene.
6. TIMING & NARRATION WORD BUDGET: Keep each scene's "durationSec", "startTimeSec", and "endTimeSec" EXACTLY equal to its assigned beat timing below. Anchor "timingBeats[].offsetSec" strictly inside [0, durationSec]. Keep "audioInstructions.narration.spokenScript" strictly within each beat's "maxSpokenWords" ceiling (~2.0 words/sec) so narration fits the exact requested video duration without overflowing.
7. COMPACT JSON DISCIPLINE: Output compact single-line JSON only (no indentation spaces); match asset IDs ONLY from AVAILABLE PROJECT ASSETS if truly relevant.
8. ${ctx.languageDirective}

OUTPUT JSON CONTRACT:
{
  "scenes": [
    {
      "sceneId": "scene_01",
      "sceneNumber": 1,
      "title": "string",
      "narrativeRole": "string",
      "objective": "string",
      "durationSec": number,
      "startTimeSec": number,
      "endTimeSec": number,
      "visualConcept": "string (concrete visual action onscreen)",
      "artDirection": {
        "environmentSetting": "string",
        "lightingDesign": "string (key light, rim glow, contrast, atmosphere)",
        "visualMetaphor": "string",
        "colorMoodShift": "string",
        "compositionRole": "hero_plate" | "split_editorial" | "kinetic_statement" | "product_showcase" | "data_story" | "brand_reveal",
        "focalSubject": "string",
        "negativeSpaceZone": "left" | "right" | "top" | "bottom" | "center" | "lower_third",
        "avoidMotifs": ["string"]
      },
      "layoutDecisions": {
        "compositionApproach": "string (custom spatial architecture)",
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
          "searchKeywords": ["english keyword"],
          "generationPrompt": "optional english generation prompt",
          "matchedUserAssetId": "optional asset id",
          "priority": "essential" | "recommended" | "optional"
        }
      ],
      "layeringAndDepth": {
        "depthStrategy": "string",
        "layers": [
          { "zIndex": integer, "layerName": "string", "layerRole": "string", "treatment": "string", "blendOrOpacityNote": "string" }
        ]
      },
      "cameraMovement": {
        "movementType": "string",
        "framing": "string",
        "motionPathDescription": "string",
        "speedCurve": "string",
        "intensity": "subtle" | "moderate" | "dynamic",
        "cameraStyle": "dolly_push" | "dolly_pull" | "tracking_pan" | "orbital_shift" | "crane_aerial" | "handheld_tension" | "controlled_reveal",
        "perspectiveTiltDeg": number
      },
      "textAndTypography": {
        "headline": {
          "text": "string (optional — omit if pure visual silence works better)",
          "placementNotes": "string",
          "hierarchyRank": 1,
          "visualTreatment": "string",
          "emphasisWords": ["string"]
        },
        "subtext": { "text": "string", "placementNotes": "string", "hierarchyRank": 2 },
        "calloutElements": [{ "label": "string", "purpose": "string", "placementNotes": "string" }],
        "typographyDirection": {
          "fontPairingMood": "string",
          "scaleContrast": "string",
          "alignmentStrategy": "string",
          "kineticTextBehavior": "string"
        }
      },
      "animationInstructions": {
        "choreographyConcept": "string",
        "initialVisualState": "string",
        "mainSubjectMovement": "string",
        "secondaryMotion": "string",
        "finalVisualState": "string",
        "motionTiming": "string",
        "easingStrategy": "string",
        "audioSyncNotes": "string",
        "motionPrimitives": [
          {
            "primitive": "server_rack_lights" | "data_streams" | "particle_field" | "energy_storm_transform" | "network_expansion" | "volumetric_light_rays" | "heat_stress_pulse" | "logo_reveal_stage" | "kinetic_underline_sweep",
            "layerDepth": "background" | "midground" | "foreground" | "overlay",
            "intensity": number,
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
          "pauseCues": ["string"],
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
      "creativeRationale": "string"
    }
  ]
}`;

    const wordsPerSec = ctx.language === 'ar' ? 1.9 : 2.1;
    const beatsWithWordBudget = beatBatch.map((b) => ({
      ...b,
      maxSpokenWords: Math.max(4, Math.floor(Math.max(1.5, b.durationSec) * wordsPerSec)),
    }));

    const userPrompt = `PROJECT TITLE: "${macro.title}"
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
${priorScenesSummary.length > 0 ? JSON.stringify(priorScenesSummary) : 'None yet (this is the opening batch — establish an unforgettable cinematic hook).'}

GENERATE SCENE SPECS FOR THESE EXACT BEATS (respect maxSpokenWords strictly):
${JSON.stringify(beatsWithWordBudget)}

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
