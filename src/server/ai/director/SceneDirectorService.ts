/**
 * Muejam Studio — AI Video Director Service (Phase 4 Milestone 2)
 *
 * Turns user script / prompt into a structured, narrative-driven scene plan
 * with native timeline items, AssetSlots, animations, transitions, and real
 * editable audio assets (Voiceover via ElevenLabs, Sound Effects via SFXMint).
 *
 * Invariants:
 * 1. Uses official LLMProviderFactory (DeepSeek / configured LLM).
 * 2. Strictly server-side execution: credentials are never exposed.
 * 3. Declarative, validated output: zero executable JavaScript.
 * 4. Grounded media search: Pixabay for visuals, SFXMint (CC0) for sound effects.
 * 5. Explicit provider availability reporting: voiceover (ElevenLabs), SFX (SFXMint),
 *    music bed (explicitly unavailable in repository; zero fake media URLs).
 * 6. Bounded timing and strict monotonic scene continuity.
 */

import crypto from 'crypto';
import getMP3Duration from 'get-mp3-duration';
import { LLMProviderFactory } from '../../providers/llm/LLMProviderFactory';
import { LLMMessage } from '../../providers/llm/ILLMProvider';
import { PixabayProvider } from '../../providers/stock/PixabayProvider';
import { SFXMintProvider } from '../../providers/sfx/SFXMintProvider';
import { ElevenLabsAdapter } from '../../adapters/ElevenLabsAdapter';
import { AudioAssetService } from '../../services/AudioAssetService';
import { DeepInfraImageProvider } from '../../providers/image/DeepInfraImageProvider';
import { VisionAnalysisResult } from '../../providers/vision/DeepInfraVisionProvider';
import {
  NarrativeStage,
  SharedStyleTokens,
  ProjectAIMetadata,
} from '../../../lib/types';
import { validateScenesAndSlots } from '../../../lib/asset-slots';
import { MotionGraphicsDocument } from '../../../lib/motion-graphics/types';
import { compileMotionGraphicsDocument } from '../../../lib/motion-graphics/compiler';
import {
  ReferenceVideoStyleProfile,
  ReferenceStyleStrength,
  validateAndSanitizeStyleProfile,
} from '../../../lib/director/reference-style-types';
import {
  SceneMotionDesigner,
  SceneVisualDesignSpec,
  CompositionLayoutType,
  BackgroundStyleType,
} from './SceneMotionDesigner';

function isColorLight(hex?: string): boolean {
  if (!hex || typeof hex !== 'string') return false;
  const clean = hex.replace('#', '');
  if (clean.length !== 6 && clean.length !== 3) return false;
  const r = parseInt(clean.length === 3 ? clean[0] + clean[0] : clean.substring(0, 2), 16);
  const g = parseInt(clean.length === 3 ? clean[1] + clean[1] : clean.substring(2, 4), 16);
  const b = parseInt(clean.length === 3 ? clean[2] + clean[2] : clean.substring(4, 6), 16);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.55;
}

export interface SceneSoundEffectIntent {
  readonly id: string;
  readonly description: string;
  readonly searchKeywords: string[];
  readonly startOffsetSec: number;
  readonly durationSec: number;
  readonly volume: number;
  readonly audioUrl?: string;
  readonly title?: string;
  readonly license?: string;
  readonly status: 'resolved' | 'pending' | 'unavailable';
}

export interface SceneNarrationIntent {
  readonly text: string;
  readonly voiceId?: string;
  readonly voiceName?: string;
  readonly targetDuration: number;
  readonly audioUrl?: string;
  readonly assetId?: string;
  readonly generationId?: string;
  readonly status: 'generated' | 'pending' | 'not_requested' | 'failed';
  readonly errorMessage?: string;
}

export interface SceneMusicIntent {
  readonly mood: string;
  readonly genre: string;
  readonly tempo: string;
  readonly prompt: string;
  readonly coverage: 'full_project' | 'scene_only';
  readonly volume: number;
  readonly ducking: boolean;
  readonly audioUrl?: string;
  readonly status: 'provider_unavailable' | 'pending' | 'assigned';
  readonly reasonUnavailable?: string;
}

export type PreGenAssetRole = 'logo' | 'product_image' | 'main_footage' | 'supporting_visual' | 'ui_screenshot' | 'background_music';

export interface PreGenLogoPlacement {
  readonly position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'custom';
  readonly sizePercent?: number; // e.g. 10 - 25%, default 14%
  readonly marginPercent?: number; // e.g. 2 - 10%, default 4%
  readonly customX?: number; // 0 - 100%
  readonly customY?: number; // 0 - 100%
  readonly opacity?: number; // 0.0 - 1.0, default 1.0
}

export interface PreGenBrandAsset {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly mediaType: 'image' | 'video' | 'audio';
  readonly role: PreGenAssetRole;
  readonly required?: boolean;
  readonly reusable?: boolean;
  readonly assignedSceneStage?: NarrativeStage | 'any' | 'outro' | 'intro' | 'hook' | 'core_content';
  readonly assignedSceneIndex?: number;
  readonly logoPlacement?: PreGenLogoPlacement;
  readonly width?: number;
  readonly height?: number;
  readonly visionAnalysis?: VisionAnalysisResult;
  readonly visionStatus?: 'idle' | 'analyzing' | 'completed' | 'failed' | 'skipped';
  readonly visionError?: string;
}

export interface SceneAudioIntent {
  readonly narration: SceneNarrationIntent;
  readonly soundEffects: SceneSoundEffectIntent[];
  readonly music: SceneMusicIntent;
}

export interface GenerateScenePlanRequest {
  readonly prompt: string;
  readonly targetDuration?: number; // In seconds, e.g. 15, 30, 60
  readonly aspectRatio?: '9:16' | '16:9' | '1:1';
  readonly stylePreset?: 'cinematic' | 'modern' | 'bold' | 'minimal' | 'story';
  readonly language?: 'ar' | 'en' | 'auto';
  readonly voiceId?: string;
  readonly voiceName?: string;
  readonly generateNarrationAudio?: boolean;
  readonly projectId?: string;
  readonly includeStockMedia?: boolean;
  readonly brandAssets?: PreGenBrandAsset[];
  readonly generateVisualFallbacks?: boolean;
  readonly backgroundMusicUrl?: string;
  readonly backgroundMusicName?: string;
  readonly referenceStyleProfile?: ReferenceVideoStyleProfile;
  readonly referenceStyleStrength?: ReferenceStyleStrength;
  readonly enableReferenceStyling?: boolean;
}

export interface GeneratedDirectorScene {
  readonly sceneId: string;
  readonly name: string;
  readonly order: number;
  readonly duration: number;
  readonly narrativeStage: NarrativeStage;
  readonly scriptSegment: string;
  readonly voiceoverText?: string;
  readonly headlineText: string;
  readonly captionText?: string;
  readonly visualPrompt: string;
  readonly visualAssetType: 'video' | 'image' | 'motion' | 'scene';
  readonly motionKind?: 'kinetic_title' | 'saas_features' | 'stats_counter' | 'logo_reveal' | 'cta_outro' | 'custom';
  readonly motionData?: any;
  readonly motionGraphics?: MotionGraphicsDocument;
  readonly visualDesign?: SceneVisualDesignSpec;
  readonly searchKeywords: string[];
  readonly audioIntent: SceneAudioIntent;
  readonly assetSlot: {
    readonly slotId: string;
    readonly label: string;
    readonly description: string;
    readonly mediaType: 'video' | 'image' | 'motion' | 'scene';
    readonly defaultAssetUrl?: string;
    readonly fit: 'cover' | 'contain';
    readonly sourceType?: 'user_provided' | 'stock' | 'generated' | 'unresolved';
    readonly userAssetId?: string;
    readonly userAssetName?: string;
    readonly userAssetRole?: PreGenAssetRole;
    readonly status?: 'resolved' | 'unresolved' | 'pending';
  };
  readonly animation?: {
    readonly in?: {
      readonly type: 'fade' | 'slide' | 'scale' | 'pop';
      readonly direction?: 'up' | 'down' | 'left' | 'right';
      readonly duration: number;
    };
    readonly out?: {
      readonly type: 'fade' | 'slide' | 'scale' | 'pop';
      readonly direction?: 'up' | 'down' | 'left' | 'right';
      readonly duration: number;
    };
  };
  readonly transitionToNext?: {
    readonly presetId: string;
    readonly duration: number;
    readonly direction?: 'left' | 'right' | 'up' | 'down';
  };
}

export interface StoryboardIntegrityReport {
  readonly isValid: boolean;
  readonly briefTopic: string;
  readonly language: 'ar' | 'en';
  readonly sanitizedScenesCount: number;
  readonly detectedDiagnosticLeaks: string[];
  readonly warnings: string[];
}

export interface GeneratedDirectorPlan {
  readonly planId: string;
  readonly title: string;
  readonly targetDuration: number;
  readonly totalDuration: number;
  readonly aspectRatio: '9:16' | '16:9' | '1:1';
  readonly stylePreset: string;
  readonly language?: 'ar' | 'en' | 'auto';
  readonly styleTokens: SharedStyleTokens;
  readonly aiMetadata: ProjectAIMetadata;
  readonly brandAssets?: PreGenBrandAsset[];
  readonly musicPlan?: SceneMusicIntent;
  readonly audioSummary?: {
    readonly totalNarrationSegments: number;
    readonly generatedNarrationCount: number;
    readonly totalSoundEffects: number;
    readonly resolvedSoundEffectsCount: number;
    readonly musicStatus: string;
  };
  readonly scenes: GeneratedDirectorScene[];
  readonly integrityReport?: StoryboardIntegrityReport;
  readonly referenceStyleProfile?: ReferenceVideoStyleProfile;
  readonly referenceStyleStrength?: ReferenceStyleStrength;
}

export class SceneDirectorService {
  /**
   * Generates a complete, structured video scene plan from user script/prompt
   * with integrated audio intent (voiceover, SFX, music) and real resolved audio assets.
   */
  public static async generateScenePlan(
    request: GenerateScenePlanRequest
  ): Promise<GeneratedDirectorPlan> {
    const prompt = (request.prompt || '').trim();
    if (!prompt) {
      throw new Error('A script or prompt is required to generate a video project.');
    }

    const targetDuration = Math.max(10, Math.min(180, Number(request.targetDuration) || 30));
    const aspectRatio = request.aspectRatio || '16:9';
    const stylePreset = request.stylePreset || 'cinematic';
    const includeStockMedia = request.includeStockMedia !== false;

    // 1. Determine optimal scene count based on duration
    let estimatedSceneCount = Math.max(3, Math.min(10, Math.round(targetDuration / 8.0)));
    if (targetDuration <= 15) estimatedSceneCount = 3;
    else if (targetDuration <= 30) estimatedSceneCount = 4;
    else if (targetDuration <= 45) estimatedSceneCount = 5;
    else if (targetDuration <= 60) estimatedSceneCount = 6;
    else if (targetDuration <= 90) estimatedSceneCount = 8;
    else estimatedSceneCount = 10;

    const isArabic = request.language === 'ar' || (/[\u0600-\u06FF]/.test(prompt) && request.language !== 'en');

    // 1b. Validate / sanitize reference style profile if provided and enabled
    let sanitizedReferenceProfile: ReferenceVideoStyleProfile | undefined;
    if (request.enableReferenceStyling !== false && request.referenceStyleProfile) {
      try {
        sanitizedReferenceProfile = validateAndSanitizeStyleProfile(request.referenceStyleProfile);
      } catch (err) {
        console.warn('[SceneDirectorService] Reference style profile validation warning:', err);
      }
    }
    const referenceStyleStrength = request.referenceStyleStrength || 'balanced';

    // 2. Call LLM to produce structured scene-by-scene script, visual direction, and audio intent
    const rawPlan = await this.queryLLMForPlan({
      prompt,
      targetDuration,
      estimatedSceneCount,
      aspectRatio,
      stylePreset,
      language: request.language || (isArabic ? 'ar' : 'en'),
      brandAssets: request.brandAssets,
      referenceStyleProfile: sanitizedReferenceProfile,
      referenceStyleStrength,
    });

    // 2b. CRITICAL INTEGRITY CHECK: Sanitize storyboard against brief pollution, diagnostic leaks, and language drift
    const { sanitizedScenes, integrityReport } = this.sanitizeAndValidateStoryboard(
      rawPlan.scenes,
      prompt,
      isArabic
    );

    // 3. Normalize scene durations to match targetDuration exactly
    const normalizedScenes = this.normalizeSceneTimings(sanitizedScenes, targetDuration);

    // 4. Resolve media and real audio assets (user assets, Pixabay for visuals, SFXMint for SFX, ElevenLabs if requested)
    const scenesWithMediaAndAudio = await this.resolveMediaAndAudioForScenes({
      scenes: normalizedScenes,
      creativeBrief: prompt,
      aspectRatio,
      includeStock: includeStockMedia,
      voiceId: request.voiceId,
      voiceName: request.voiceName,
      generateNarration: Boolean(request.generateNarrationAudio),
      projectId: request.projectId,
      rawMusicIntent: rawPlan.musicIntent,
      brandAssets: request.brandAssets,
      generateVisualFallbacks: request.generateVisualFallbacks,
      referenceStyleProfile: sanitizedReferenceProfile,
      referenceStyleStrength,
    });

    // 5. Build style tokens matching requested style preset and reference style
    const styleTokens = this.resolveStyleTokens(stylePreset, sanitizedReferenceProfile, referenceStyleStrength);

    // 6. Assemble complete plan
    const planId = `plan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const totalDuration = normalizedScenes.reduce((acc, s) => acc + s.duration, 0);

    const generatedPlan: GeneratedDirectorPlan = {
      planId,
      title: rawPlan.title || (isArabic ? 'مشروع فيديو جديد' : 'New Video Project'),
      targetDuration,
      totalDuration: Number(totalDuration.toFixed(2)),
      aspectRatio,
      stylePreset,
      language: isArabic ? 'ar' : 'en',
      styleTokens,
      referenceStyleProfile: sanitizedReferenceProfile,
      referenceStyleStrength,
      aiMetadata: {
        generationPrompt: prompt,
        creativeDirection: rawPlan.creativeDirection || stylePreset,
        generatedAt: new Date().toISOString(),
      },
      brandAssets: request.brandAssets,
      integrityReport,
      musicPlan: (() => {
        const providedMusic = request.brandAssets?.find(a => a.role === 'background_music' || a.mediaType === 'audio')
          || (request.backgroundMusicUrl ? { url: request.backgroundMusicUrl, name: request.backgroundMusicName || 'Background Music' } : undefined);

        if (providedMusic?.url) {
          return {
            mood: rawPlan.musicIntent?.mood || 'cinematic',
            genre: rawPlan.musicIntent?.genre || 'ambient cinematic',
            tempo: rawPlan.musicIntent?.tempo || 'medium',
            prompt: rawPlan.musicIntent?.prompt || 'Atmospheric background music bed matching promotional video pace',
            coverage: 'full_project' as const,
            volume: 0.15,
            ducking: true,
            audioUrl: providedMusic.url,
            status: 'assigned' as const,
          };
        }

        return {
          mood: rawPlan.musicIntent?.mood || 'cinematic',
          genre: rawPlan.musicIntent?.genre || 'ambient',
          tempo: rawPlan.musicIntent?.tempo || 'medium',
          prompt: rawPlan.musicIntent?.prompt || 'Atmospheric background music matching video pace',
          coverage: 'full_project' as const,
          volume: 0.15,
          ducking: true,
          status: 'provider_unavailable' as const,
          reasonUnavailable: 'لا يتوفر مزود توليد موسيقى بالذكاء الاصطناعي (مثل Suno أو Udio) مثبت في مستودع المشروع حالياً. يمكن رفع ملف صوتي مرخص كخلفية موسيقية متصلة.',
        };
      })(),
      audioSummary: {
        totalNarrationSegments: scenesWithMediaAndAudio.filter(s => Boolean(s.scriptSegment)).length,
        generatedNarrationCount: scenesWithMediaAndAudio.filter(s => s.audioIntent?.narration?.status === 'generated').length,
        totalSoundEffects: scenesWithMediaAndAudio.reduce((acc, s) => acc + (s.audioIntent?.soundEffects?.length || 0), 0),
        resolvedSoundEffectsCount: scenesWithMediaAndAudio.reduce(
          (acc, s) => acc + (s.audioIntent?.soundEffects?.filter(e => e.status === 'resolved').length || 0),
          0
        ),
        musicStatus: (request.brandAssets?.some(a => a.role === 'background_music' || a.mediaType === 'audio') || request.backgroundMusicUrl)
          ? 'assigned'
          : 'provider_unavailable',
      },
      scenes: scenesWithMediaAndAudio,
    };

    return generatedPlan;
  }

  /**
   * Generates real audio speech for a specific scene script via ElevenLabs and AudioAssetService.
   */
  public static async generateVoiceoverForScene(params: {
    text: string;
    voiceId?: string;
    voiceName?: string;
    projectId?: string;
  }): Promise<{ audioUrl: string; assetId?: string; generationId?: string; duration: number }> {
    const text = (params.text || '').trim();
    if (!text) {
      throw new Error('Narration text cannot be empty.');
    }

    const apiKey = process.env.ELEVENLABS_API_KEY || '';
    if (!apiKey || apiKey === 'dummy' || apiKey.length < 5) {
      throw new Error('ELEVENLABS_API_KEY is not configured on the server. Please add your ElevenLabs API key to .env.local to generate voiceover.');
    }

    const voiceId = params.voiceId || '21m00Tcm4TlvDq8ikWAM'; // Default ElevenLabs voice (Rachel)
    const adapter = new ElevenLabsAdapter();
    const assetService = new AudioAssetService();

    const audioBuffer = await adapter.generateSpeech({
      text,
      voiceId,
      modelId: 'eleven_multilingual_v2',
    });

    let measuredDuration: number | null = null;
    try {
      const ms = getMP3Duration(audioBuffer);
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
        measuredDuration = Number((ms / 1000).toFixed(2));
      }
    } catch (durErr) {
      console.warn('[SceneDirectorService] Failed to read exact mp3 duration:', durErr);
    }

    const approximateDuration = Math.max(1.5, Number(((text.split(/\s+/).length / 140) * 60).toFixed(2)));
    const finalDuration = measuredDuration || approximateDuration;

    let result: { assetId?: string; generationId?: string; url: string };
    try {
      result = await assetService.saveGeneratedAudio({
        projectId: params.projectId || '00000000-0000-0000-0000-000000000000',
        textContent: text,
        voiceId,
        voiceName: params.voiceName,
        audioBuffer,
        duration: finalDuration,
      });
    } catch (saveErr: any) {
      console.warn('[SceneDirectorService] saveGeneratedAudio GraphQL warning:', saveErr?.message);
      // Fallback to direct Wasabi S3 upload if GraphQL record creation fails
      const { uploadToS3 } = await import('@/lib/s3-server');
      const s3Url = await uploadToS3(
        audioBuffer,
        'audio/mpeg',
        params.projectId || '00000000-0000-0000-0000-000000000000',
        'mp3'
      );
      result = { url: s3Url };
    }

    return {
      audioUrl: result.url,
      assetId: result.assetId,
      generationId: result.generationId,
      duration: finalDuration,
    };
  }

  /**
   * Queries the configured server-side LLM provider with schema constraints.
   */
  private static async queryLLMForPlan(params: {
    prompt: string;
    targetDuration: number;
    estimatedSceneCount: number;
    aspectRatio: string;
    stylePreset: string;
    language?: 'ar' | 'en' | 'auto';
    brandAssets?: PreGenBrandAsset[];
    referenceStyleProfile?: ReferenceVideoStyleProfile;
    referenceStyleStrength?: ReferenceStyleStrength;
  }): Promise<{
    title: string;
    creativeDirection?: string;
    musicIntent?: {
      mood?: string;
      genre?: string;
      tempo?: string;
      prompt?: string;
      ducking?: boolean;
    };
    scenes: Array<{
      name: string;
      narrativeStage: string;
      duration: number;
      scriptSegment: string;
      headlineText: string;
      captionText?: string;
      visualPrompt: string;
      visualAssetType?: 'video' | 'image' | 'motion';
      motionKind?: string;
      visualDesign?: SceneVisualDesignSpec;
      motionData?: any;
      searchKeywords: string[];
      animationInType?: string;
      animationInDirection?: string;
      transitionPresetId?: string;
      soundEffects?: Array<{
        description: string;
        searchKeywords: string[];
        startOffsetSec?: number;
        durationSec?: number;
        volume?: number;
      }>;
    }>;
  }> {
    const isArabic = params.language === 'ar' || (/[\u0600-\u06FF]/.test(params.prompt) && params.language !== 'en');

    // CRITICAL BRIEF ISOLATION: Sanitize vision analysis of brand assets before feeding into LLM.
    // Never allow internal diagnostics, stacktraces, or error strings from screenshots to enter the prompt.
    const userAssetsInfo = params.brandAssets && params.brandAssets.length > 0
      ? `\nUser Provided Brand Assets (media placement references only):\n` +
        params.brandAssets
          .map((a, idx) => {
            let line = `- Asset ${idx + 1} [ID: "${a.id}"]: "${a.name}" (Role: ${a.role}, Type: ${a.mediaType}, Required: ${!!a.required}${a.assignedSceneStage ? `, Assigned Stage: ${a.assignedSceneStage}` : ''})`;
            if (a.visionAnalysis) {
              const rawDesc = a.visionAnalysis.description || '';
              // Purge diagnostic/troubleshooting language from description
              const cleanDesc = rawDesc
                .replace(/\b(deepinfra|error|exception|stacktrace|trace the|image-transfer|failed to download|400|500|bug|debug)\b.*/gi, '')
                .trim() || (a.role === 'ui_screenshot' ? 'Muejam Studio application user interface' : 'Brand media asset');
              const cleanStyle = a.visionAnalysis.style || 'visual';
              const stage = a.visionAnalysis.suggestedStage || 'core_explanation';
              line += `\n  * Visual Reference: ${cleanDesc} | Style: ${cleanStyle} | Target Stage: ${stage}`;
            }
            return line;
          })
          .join('\n')
      : '';

    const referenceStyleInfo = params.referenceStyleProfile
      ? `\n\nREFERENCE VIDEO VISUAL STYLE GUIDANCE (Presentation & Design Language ONLY):
The user uploaded a reference video whose aesthetic and animation language should guide the visual presentation of this project:
- Style Family: ${params.referenceStyleProfile.visualStyle.styleFamily}
- Palette: Primary: ${params.referenceStyleProfile.visualStyle.palette.primary}, Secondary: ${params.referenceStyleProfile.visualStyle.palette.secondary}, Background: ${params.referenceStyleProfile.visualStyle.palette.background}, Accent: ${params.referenceStyleProfile.visualStyle.palette.accent}
- Background Treatment: ${params.referenceStyleProfile.visualStyle.backgroundTreatment}
- Visual Density & Whitespace: ${params.referenceStyleProfile.visualStyle.visualDensity} density, ${params.referenceStyleProfile.visualStyle.whitespace} whitespace
- Typography Guidance: ${params.referenceStyleProfile.visualStyle.typography.weight}, Alignment: ${params.referenceStyleProfile.visualStyle.typography.alignment}, Highlight: ${params.referenceStyleProfile.visualStyle.typography.highlightTreatment}
- Composition & Accents: ${params.referenceStyleProfile.visualStyle.composition.productPresentation}, Card Style: ${params.referenceStyleProfile.visualStyle.composition.cardStyle}, Graphic Accents: ${params.referenceStyleProfile.visualStyle.composition.graphicAccents}
- Motion Language: ${params.referenceStyleProfile.visualStyle.motionLanguage.character} (primitives: ${params.referenceStyleProfile.visualStyle.motionLanguage.supportedPrimitives.join(', ')})
- Transitions: ${params.referenceStyleProfile.visualStyle.transitions.character} (patterns: ${params.referenceStyleProfile.visualStyle.transitions.preferredPatterns.join(', ')})
- Ending Card: ${params.referenceStyleProfile.visualStyle.ending.character} (${params.referenceStyleProfile.visualStyle.ending.whitespace} whitespace)
- Style Strength: ${params.referenceStyleStrength || 'balanced'}

STRICT SEPARATION OF STYLE FROM CONTENT:
- The user's Creative Brief below remains the EXCLUSIVE authority for the narrative, subject, brand name, script, and headlines.
- NEVER copy any product names, company names, logos, or marketing claims from the reference video.
- For example, if the reference video was a fintech/banking promo with floating blue cards and the user's brief is about Muejam Studio, produce an advertisement for Muejam Studio using the clean minimalist light/blue aesthetic, floating cards, kinetic highlights, and fluid transitions—NEVER a banking ad!
- Extrapolate these design principles across the full ${params.targetDuration}s duration. Do not loop the reference video or repeat the same scene.`
      : '';

    const systemPrompt = `You are the master AI Video Director of Muejam Studio (معجم ستوديو) — a professional video editing and AI media platform.
Your task is to take the user's Creative Brief and generate an authoritative, scene-by-scene video blueprint with visual direction and audio intent.

Target Total Duration: EXACTLY ${params.targetDuration} seconds.
Target Scene Count: ${params.estimatedSceneCount} scenes.
Target Aspect Ratio: ${params.aspectRatio}.
Style Preset: ${params.stylePreset}.${userAssetsInfo}${referenceStyleInfo}

CRITICAL BRIEF ISOLATION & INTEGRITY MANDATES:
1. SOLE AUTHORITY OF THE USER'S CREATIVE BRIEF:
   - The user's Creative Brief provided below is the ABSOLUTE and EXCLUSIVE authority for the subject, narrative arc, narration script, and on-screen headlines of this video.
   - NEVER allow any visible text, error message, debugging dialog, code snippet, API issue, or diagnostic string from an uploaded screenshot or vision analysis to become the topic of the video or appear in any headline, script, or search keywords!
   - If an uploaded UI screenshot happens to show code, a terminal, an error, or technical text, treat it STRICTLY as a visual background asset showing the user's software. DO NOT make the video about debugging, errors, code tracing, or internal troubleshooting unless the creative brief explicitly and specifically asks for a programming tutorial.

2. DOMAIN RELEVANCE & VISUAL DIVERSITY:
   For software, SaaS, apps, video editing tools, and Muejam Studio commercials:
   - Visual imagery MUST depict diverse creator perspectives across scenes: professional video editing suites, wide workstation desks with active dual monitors, macro details of video timelines and waveform cuts, software project libraries, creative director workstations, and the user's actual product interface screenshot.
   - AVOID REPETITIVE KEYBOARD FOOTAGE: Do NOT select multiple scenes showing hands typing on a keyboard. The opening must NOT be dominated by repetitive typing clips. If a keyboard is shown at all, it must be limited to at most one brief cut; other footage must show timeline editing, software interfaces, dual screens, and video production setups.
   - For Scene 1 (index 0): Show an active video editing workstation or creative studio suite.
   - For Scene 2 (index 1): Show a modern video editing software timeline, waveforms, or project library.
   - For the demonstration scene: Use the actual uploaded product screenshot (role: ui_screenshot).
   - ABSOLUTE PROHIBITIONS: STRICTLY FORBIDDEN unless explicitly asked in the brief:
     * Internal troubleshooting, error codes, "DeepInfra", "trace the image", "send real image", stack traces, and code bug fixes.
     * Green terminal code, matrix code screens, and programming overlays (unless brief explicitly asks for coding/developer tools).
     * Cosmetics, lipstick, makeup, beauty salon, mascara, skincare, jewelry, and fashion modeling clips.
     * Empty office chairs, spinning chairs, and deserted, unpopulated office spaces.
     * Explosions, fire, smoke, energy bursts, sci-fi cyborgs, generic futuristic faces with glowing headphones, fantasy landscapes, and unrelated action footage.
   - DO NOT fabricate fake screenshots. When a product interface is shown, reference the uploaded user screenshot asset.

3. LANGUAGE FIDELITY:
   ${isArabic ? `CRITICAL LANGUAGE REQUIREMENT: ARABIC.
   - ALL scene names, headlineTexts, scriptSegments, and calls to action MUST be in natural, fluent, professional Arabic.
   - NEVER output English headlines (such as "Save. Browse. Reuse." or "Trace the Image Path") when language is Arabic.
   - Closing CTA headline MUST be: "جرّب معجم ستوديو مجاناً | studio.muejam.com". NEVER output generic English CTAs like "Try Muejam Studio Free".` : `Language: English. All text in clean English.`}

4. NARRATION PACING & CONTINUOUS AUDIO COVERAGE (TARGET: 75%–85% OF EACH SCENE):
   - Narration is the central audio anchor of this video. To eliminate awkward dead silence or near-silent intervals:
   - Every scene MUST have engaging, continuous narration covering approximately 75% to 85% of its duration.
   - Arabic speech in ElevenLabs reads at approximately 2.3 to 2.6 words per second.
   - STRICT DURATION-TO-WORD CALIBRATION:
     * 3.5 to 4.5 seconds scene (e.g. final CTA): 8 to 11 words (~3.2 - 4.0s speech).
     * 5.0 to 6.5 seconds scene: 12 to 16 words (~4.5 - 5.5s speech).
     * 7.0 to 8.5 seconds scene: 17 to 21 words (~6.0 - 7.5s speech).
     * 9.0 to 11.0 seconds scene: 22 to 27 words (~8.0 - 9.5s speech).
     * 11.5 to 14.0 seconds scene: 28 to 34 words (~10.0 - 12.0s speech).
   - NEVER provide a tiny 4-word or 6-word sentence for an 8+ second scene. Write complete, persuasive Arabic sentences that elaborate on the feature or value proposition, finishing naturally 0.5–1.0s before the scene cut.
   - The final outro scene MUST have an inspiring, concise call-to-action resolving cleanly before the project's final frame.

5. BRAND ASSET BINDING:
   - If user brand assets are provided, you MUST bind them to the appropriate scenes using "assignedAssetId": "<asset id>".
   - An asset with role 'ui_screenshot' or 'product_image' MUST be assigned to the primary demonstration scene (narrativeStage: 'core_explanation' or 'solution').
   - An asset with role 'logo' MUST be assigned to the final closing brand card (narrativeStage: 'cta').

6. DEDICATED CLOSING BRAND CARD (OUTRO):
   - The final scene (Scene ${params.estimatedSceneCount}) MUST be a dedicated closing brand card with narrativeStage: 'cta'.
   - Duration: 3.5 to 4.5 seconds (within the ${params.targetDuration}s budget).
   - Headline: "${isArabic ? 'جرّب معجم ستوديو مجاناً | studio.muejam.com' : 'Try Muejam Studio Free | studio.muejam.com'}"
   - Narration: An inspiring closing call to action that resolves cleanly before the final frame at exactly ${params.targetDuration}s.
   - Visual: Clean, centered brand logo composition on a dark modern studio backdrop. No unrelated footage appended after it.
   - Transitions: The cut leading into this closing card MUST be 'cross_dissolve'. NEVER use 'fade_black' right before the closing outro card.

7. SCENE-SPECIFIC VISUAL COMPOSITION & STORYBOARD DIVERSITY (32 SUPPORTED LAYOUTS):
   - For each scene, design a tailored visual composition matching its narrative role.
   - DO NOT reuse the same layout across adjacent scenes! Select from the rich library of 32 supported layouts:
     * Category A (Kinetic Typography & Editorial):
       - "kinetic_centered_headline" (or "hero_showcase"): Centered bold kinetic headline with glowing platform and pill badge.
       - "word_progressive_reveal": Progressive word-by-word reveal for rhythmic emphasis.
       - "highlight_keyword_sweep": Bold headline with animated color highlighter sweeping across key words.
       - "split_typography_statement": High-contrast split typographic layout with asymmetric hierarchy.
       - "stacked_editorial_headline": Editorial-style multi-tier stacked typography with staggered entrance.
       - "side_accent_statement": Left or right aligned statement with dynamic moving accent line.
       - "oversized_numeric_statement": Giant numeric stat statement with explanatory caption.
       - "kinetic_quote_trust": Testimonial or bold quote with oversized quotation marks and speaker badge.
     * Category B (Split-Screen & Media Choreography):
       - "split_full_to_bottom_two_thirds": Media starts full-screen and smoothly shrinks to bottom 62% at 1.2s, revealing top diagram and animated divider.
       - "split_full_to_top_two_thirds": Media smoothly transitions to top 62% with lower explanatory panel.
       - "split_vertical_left_panel": 62% media on right with 38% information card sliding in from left.
       - "split_vertical_right_panel": 62% media on left with 38% information card sliding in from right.
       - "split_horizontal_50_50": Symmetrical top/bottom split with animated horizontal divider.
       - "split_vertical_50_50_comparison": Side-by-side comparison with animated center divider.
       - "pip_corner_callout": Full-bleed media with floating picture-in-picture inset card.
       - "pip_relocating_badge": Center floating card that animates smoothly into corner PIP position.
       - "three_panel_editorial": Three synchronized vertical media columns with staggered entrance.
       - "four_panel_grid": 2x2 responsive grid of animated feature/media cards.
     * Category C (Product Presentation & UI):
       - "product_browser_frame": Framed desktop browser window with macOS controls and URL pill framing product.
       - "product_callout_annotations": Screenshot with animated glowing pin callouts highlighting features.
       - "product_feature_zoom": Ken Burns pan and zoom into a feature detail of the UI screenshot.
       - "product_expanding_card": Product card smoothly expanding from center card into full presentation.
       - "product_layered_depth": Layered isometric cards with controlled 2D depth and staggered pop entrance.
       - "product_side_diagram": Product interface paired with an explanatory diagram panel.
       - "software_workflow_pipeline": Illustrative 3-node software workflow pipeline diagram (Prompt -> AI Engine -> GPU Export).
     * Category D (Explainer, Infographics & Data):
       - "workflow_sequential_steps": 3 sequential numbered step cards with connecting process lines.
       - "horizontal_process_timeline": Horizontal timeline nodes with pulse animations and progress line.
       - "vertical_journey_timeline": Vertical roadmap with pulsating milestone nodes and connecting track.
       - "metric_counter_progress": High-impact animated counter scaled to 70–80% duration with glowing progress fill bar.
       - "comparison_matrix": Multi-row comparison table comparing legacy methods vs. Muejam Studio.
       - "waveform_audio_narration": Animated multi-bar dynamic audio waveform synced with narration.
       - "brand_outro_cta" (or "brand_outro"): Closing brand card with centered logo, concluding headline, glowing CTA button, and website pill.
   - In "captionSpec", specify:
     * preset: one of ["clean_professional", "dynamic_creator", "cinematic", "educational", "minimal_subtitle", "bold_impact", "neon_pulse", "typewriter"].
     * semanticRole: one of ["hook", "normal", "important_point", "technical_term", "statistic", "question", "conclusion", "call_to_action"].
     * emphasisWords: array of 1-3 impactful keywords from the spoken narration to highlight.
     * position: "lower_third" (default) or "bottom".

Output Rules:
1. Return ONLY a valid JSON object matching the requested schema. No markdown outside JSON, no conversational commentary.
2. The narrative arc must flow logically through stages: 'hook', 'setup', 'core_explanation', 'climax', 'payoff', 'cta'.
3. Each scene must have:
   - "name": Concise scene label (e.g. "المشهد 1: المقدمة الجاذبة" or "Hook: The Problem").
   - "narrativeStage": one of ["hook", "setup", "core_explanation", "climax", "payoff", "cta"].
   - "duration": numeric seconds for this scene (sum of durations should be exactly ${params.targetDuration}s).
   - "assignedAssetId": Optional ID of the user brand asset to feature in this scene.
   - "scriptSegment": Spoken voiceover / narration script text for this scene (${isArabic ? 'Natural, engaging Arabic text with proper flow' : 'Engaging English script text'}).
   - "headlineText": Short, punchy on-screen title or headline to display in this scene (max 5-7 words).
   - "captionText": Optional subtitle summary or emphasis.
   - "visualPrompt": Detailed visual description of what b-roll footage or visual imagery should be shown.
   - "visualAssetType": one of ["video", "image", "motion"].
   - "visualDesign": Object specifying:
     * "compositionLayout": one of the 32 supported layout IDs (e.g. "split_full_to_bottom_two_thirds", "kinetic_centered_headline", "product_browser_frame", "metric_counter_progress", "four_panel_grid", "workflow_sequential_steps", "brand_outro_cta"). Adjacent scenes MUST have different layouts!
     * "backgroundStyle": one of ["ambient_glow", "geometric_layers", "gradient", "abstract_grid", "product_studio"].
     * "captionSpec": { "preset": "clean_professional", "semanticRole": "normal", "emphasisWords": ["keyword"] }
   - "motionData": optional object for motion scenes (e.g. badgeText, statValue, statSuffix, featureCards array with [{icon, title, description}]).
   - "searchKeywords": Array of 2-4 clean English keywords for stock video search (e.g. ["video editing studio", "creator workspace desk", "timeline software detail"]).
   - "animationInType": one of ["fade", "slide", "scale", "pop"].
   - "animationInDirection": one of ["up", "down", "left", "right"] (used if slide).
   - "transitionPresetId": "cross_dissolve" (default) or "slide_left" or "zoom_in". Do NOT use "fade_black" before the final outro.
   - "soundEffects": Array of 1-2 realistic sound effects for this scene. Each sound effect has:
     * "description": Semantic purpose (e.g. "Cinematic whoosh on transition", "Subtle digital click")
     * "searchKeywords": Array of 1-3 English keywords for audio library search (e.g. ["whoosh", "swoosh transition"], ["impact", "subtle click"])
     * "startOffsetSec": Offset in seconds from scene start (usually 0.0 or 0.5)
     * "durationSec": Desired duration in seconds (0.8 - 2.5)
     * "volume": Relative volume level (0.15 - 0.25)
4. Overall "musicIntent":
   - "mood": e.g. "inspiring", "corporate", "calm", "modern"
   - "genre": e.g. "ambient cinematic", "modern electronic"
   - "tempo": "slow", "medium", "fast"
   - "prompt": Description of ideal music bed
   - "ducking": true

JSON Schema format:
{
  "title": "Video Project Title",
  "creativeDirection": "Short aesthetic summary",
  "musicIntent": {
    "mood": "inspiring",
    "genre": "ambient cinematic",
    "tempo": "medium",
    "prompt": "Uplifting modern background track",
    "ducking": true
  },
  "scenes": [
    {
      "name": "Scene Title",
      "narrativeStage": "hook",
      "duration": 6.5,
      "assignedAssetId": "optional_asset_id",
      "scriptSegment": "Narration text matching word budget",
      "headlineText": "On-screen Headline",
      "captionText": "Supporting caption",
      "visualPrompt": "Visual scene description",
      "visualAssetType": "motion",
      "visualDesign": {
        "compositionLayout": "hero_showcase",
        "backgroundStyle": "ambient_glow",
        "captionSpec": {
          "preset": "dynamic_creator",
          "semanticRole": "hook",
          "emphasisWords": ["معجم ستوديو", "ذكاء"]
        }
      },
      "motionData": {
        "badgeText": "🚀 AI VIDEO CREATIVE ENGINE"
      },
      "searchKeywords": ["video editing studio", "creator workspace"],
      "animationInType": "slide",
      "animationInDirection": "up",
      "transitionPresetId": "cross_dissolve",
      "soundEffects": [
        {
          "description": "Cinematic whoosh on scene intro",
          "searchKeywords": ["cinematic whoosh", "whoosh"],
          "startOffsetSec": 0.0,
          "durationSec": 1.2,
          "volume": 0.20
        }
      ]
    }
  ]
}`;

    const userPrompt = `Script / Concept Request:\n"""\n${params.prompt}\n"""\n\nGenerate the complete JSON scene plan now.`;

    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];

    const provider = LLMProviderFactory.getProvider();
    const rawResponse = await provider.generateCompletion(messages, true);

    try {
      const parsed = JSON.parse(rawResponse);
      if (!parsed || !Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
        throw new Error('LLM response JSON did not contain a valid scenes array.');
      }
      return parsed;
    } catch (parseErr) {
      const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed && Array.isArray(parsed.scenes)) {
          return parsed;
        }
      }
      throw new Error(`Failed to parse AI Director JSON response: ${(parseErr as Error).message}`);
    }
  }

  /**
   * Normalizes scene durations so their sum matches targetDuration smoothly
   * with a dedicated 3.5s - 4.5s closing brand card outro allocation.
   */
  private static normalizeSceneTimings(
    rawScenes: any[],
    targetDuration: number
  ): Array<any> {
    if (!rawScenes || rawScenes.length === 0) return [];
    const count = rawScenes.length;
    const minDur = Math.min(1.5, Math.max(1.0, targetDuration / count));

    // Allocate dedicated 3.5s - 4.5s for the final outro scene (CTA / Brand Card)
    let outroTargetDur = 0;
    if (count >= 3 && targetDuration >= 20) {
      outroTargetDur = targetDuration <= 30 ? 4.0 : 4.5;
    }

    const nonOutroTarget = outroTargetDur > 0 ? (targetDuration - outroTargetDur) : targetDuration;
    const nonOutroCount = outroTargetDur > 0 ? (count - 1) : count;

    const rawTotalNonOutro = rawScenes.slice(0, nonOutroCount).reduce((sum, s) => {
      const dur = typeof s.duration === 'number' && Number.isFinite(s.duration) && s.duration > 0
        ? s.duration
        : 5.0;
      return sum + dur;
    }, 0);

    const scale = rawTotalNonOutro > 0 ? nonOutroTarget / rawTotalNonOutro : 1;

    const durations = rawScenes.map((s, idx) => {
      if (outroTargetDur > 0 && idx === count - 1) {
        return outroTargetDur;
      }
      const rawDur = typeof s.duration === 'number' && Number.isFinite(s.duration) && s.duration > 0
        ? s.duration
        : 5.0;
      return Math.max(minDur, Math.round(rawDur * scale * 10) / 10);
    });

    let currentSum = durations.reduce((sum, d) => sum + d, 0);
    let delta = Math.round((targetDuration - currentSum) * 10) / 10;

    let i = nonOutroCount - 1;
    let iterations = 0;
    while (Math.abs(delta) >= 0.05 && iterations < count * 50) {
      iterations++;
      const step = delta > 0 ? 0.1 : -0.1;
      if (durations[i] + step >= minDur) {
        durations[i] = Math.round((durations[i] + step) * 10) / 10;
        delta = Math.round((delta - step) * 10) / 10;
      }
      i = (i - 1 + nonOutroCount) % nonOutroCount;
    }

    return rawScenes.map((s, idx) => ({
      ...s,
      duration: durations[idx],
    }));
  }

  /**
   * Validates storyboard scenes against the user's primary creative brief.
   * Strips any leaked diagnostic, troubleshooting, error, or stack-trace content,
   * enforcing language fidelity (Arabic when requested) and domain relevance.
   */
  private static sanitizeAndValidateStoryboard(
    rawScenes: any[],
    creativeBrief: string,
    isArabic: boolean
  ): {
    sanitizedScenes: any[];
    integrityReport: StoryboardIntegrityReport;
  } {
    const DIAGNOSTIC_LEAK_PATTERNS = [
      /deepinfra/i,
      /vision\s*error/i,
      /trace\s*the\s*image/i,
      /image\s*path/i,
      /send\s*real\s*image/i,
      /image-transfer/i,
      /failed\s*to\s*download/i,
      /stack\s*trace/i,
      /api\s*error/i,
      /400\s*failed/i,
      /referenceerror/i,
      /debugging/i,
      /troubleshoot/i,
    ];

    const briefLower = creativeBrief.toLowerCase();
    const briefHasDiagnostics = DIAGNOSTIC_LEAK_PATTERNS.some(p => p.test(briefLower));

    const detectedLeaks: string[] = [];
    const warnings: string[] = [];
    let sanitizedCount = 0;

    const sanitizedScenes = rawScenes.map((scene, idx) => {
      let name = scene.name || `المشهد ${idx + 1}`;
      let headline = (scene.headlineText || '').trim();
      let script = (scene.scriptSegment || '').trim();
      let visualPrompt = scene.visualPrompt || '';
      let searchKeywords = Array.isArray(scene.searchKeywords) ? [...scene.searchKeywords] : [];
      let wasSanitized = false;

      // 1. Diagnostic leak purge
      if (!briefHasDiagnostics) {
        for (const pattern of DIAGNOSTIC_LEAK_PATTERNS) {
          if (
            pattern.test(name) ||
            pattern.test(headline) ||
            pattern.test(script) ||
            pattern.test(visualPrompt) ||
            searchKeywords.some(k => pattern.test(k))
          ) {
            const matchStr = pattern.source.replace(/\\s\*/g, ' ');
            if (!detectedLeaks.includes(matchStr)) detectedLeaks.push(matchStr);
            wasSanitized = true;
          }
        }

        if (wasSanitized) {
          sanitizedCount++;
          // Replace hijacked diagnostic headline & script with clean marketing copy matching the narrative stage
          if (idx === 0) {
            headline = isArabic ? 'أسرع تجربة مونتاج بالذكاء الاصطناعي' : 'Smart AI Video Creation Suite';
            script = isArabic
              ? 'معجم ستوديو يمنحك القوة لتحويل أفكارك الإبداعية إلى مقاطع فيديو متكاملة واحترافية في ثوانٍ معدودة.'
              : 'Muejam Studio empowers creators to transform ideas into stunning, production-ready videos in seconds.';
            visualPrompt = 'Active content creator working at modern video editing workstation with dual timeline screens';
            searchKeywords = ['video editing studio workspace', 'creative content production'];
          } else if (idx === 1) {
            headline = isArabic ? 'احفظ. تصفح. أعد الاستخدام.' : 'Save. Browse. Reuse.';
            script = isArabic
              ? 'تصفح مكتبة القوالب المتطورة، نظم أصولك، وأعد استخدام أفضل اللقطات بسلاسة تامة داخل مشاريعك.'
              : 'Browse advanced template libraries, organize your creative assets, and reuse winning styles effortlessly.';
            visualPrompt = 'Video editing software timeline, project media library browsing, smooth template organization';
            searchKeywords = ['video editing timeline software', 'project media asset library'];
          } else if (idx === rawScenes.length - 1) {
            headline = isArabic ? 'جرّب معجم ستوديو مجاناً | studio.muejam.com' : 'Try Muejam Studio Free | studio.muejam.com';
            script = isArabic
              ? 'ابدأ مشروعك القادم الآن واكتشف مستقبل صناعة الفيديو الرقمي مع معجم ستوديو.'
              : 'Start your next video project now and experience the future of AI video editing with Muejam Studio.';
            visualPrompt = 'Prestigious centered brand logo card on sleek studio dark background';
            searchKeywords = ['creative brand outro', 'studio motion background'];
          } else {
            headline = isArabic ? 'واجهة ذكية مصممة خصيصاً للمبدعين' : 'Advanced Creative Studio Workflow';
            script = isArabic
              ? 'أدوات مونتاج متقدمة، مؤثرات صوتية دقيقة، وتحكم كامل بكل تفاصيل الفيديو عبر منصة واحدة.'
              : 'Advanced editing tools, precise audio mixing, and complete creative control in one unified platform.';
            visualPrompt = 'Modern video editor timeline interface, professional color grading and waveform monitors';
            searchKeywords = ['video editing software interface', 'creator workstation monitors'];
          }
        }
      }

      // 2. Arabic Language Fidelity Enforcement
      if (isArabic) {
        // If headline is purely English or default English outro, rewrite in Arabic
        if (headline.includes('Try Muejam Studio Free') || (idx === rawScenes.length - 1 && !headline.includes('معجم'))) {
          headline = 'جرّب معجم ستوديو مجاناً | studio.muejam.com';
        } else if (headline === 'Save. Browse. Reuse.' || headline.toLowerCase().includes('save. browse')) {
          headline = 'احفظ. تصفح. أعد الاستخدام.';
        } else if (!/[\u0600-\u06FF]/.test(headline)) {
          // If headline has zero Arabic characters, provide a localized title
          headline = idx === 0
            ? 'المونتاج الاحترافي بلمسة ذكاء اصطناعي'
            : (idx === 1 ? 'احفظ. تصفح. أعد الاستخدام.' : 'أدوات متطورة لإنتاج أسرع');
        }

        if (!/[\u0600-\u06FF]/.test(script)) {
          script = 'معجم ستوديو يمنحك كل ما تحتاجه لإنتاج فيديوهات احترافية مميزة تروي قصتك بأعلى جودة.';
        }
      }

      // 3. Stock Keyword Sanitization: purge code/error keywords if not in brief
      const briefMentionsCode = /code|coding|programming|developer|برمجة|مطور/i.test(creativeBrief);
      if (!briefMentionsCode) {
        searchKeywords = searchKeywords.filter(k => {
          const lk = k.toLowerCase();
          return !lk.includes('code') && !lk.includes('programming') && !lk.includes('hacker') && !lk.includes('error') && !lk.includes('terminal');
        });
        if (searchKeywords.length === 0) {
          searchKeywords = idx === 1 ? ['video editing software timeline', 'project library'] : ['video editing studio workspace', 'creator desk'];
        }
      }

      return {
        ...scene,
        name,
        headlineText: headline,
        scriptSegment: script,
        visualPrompt,
        searchKeywords,
      };
    });

    const isValid = detectedLeaks.length === 0;
    if (sanitizedCount > 0) {
      warnings.push(`تم تطهير ${sanitizedCount} مشاهد من نصوص تشخيصية أو برمجية دخيلة وإعادتها لمسار البريف التسويقي.`);
    }

    return {
      sanitizedScenes,
      integrityReport: {
        isValid,
        briefTopic: creativeBrief.slice(0, 100),
        language: isArabic ? 'ar' : 'en',
        sanitizedScenesCount: sanitizedCount,
        detectedDiagnosticLeaks: detectedLeaks,
        warnings,
      },
    };
  }

  /**
   * Generates a structured, deterministic MotionGraphicsDocument tailored to a specific scene's brief.
   * Delegates to SceneMotionDesigner for bespoke compositions, real multi-layer backgrounds, and dynamic choreography.
   */
  public static generateMotionDocumentForScene(params: {
    scene: any;
    duration: number;
    aspectRatio: string;
    stylePreset?: string;
    isArabic: boolean;
    brandName?: string;
    primaryColor?: string;
    logoUrl?: string;
    screenshotUrl?: string;
    referenceStyleProfile?: ReferenceVideoStyleProfile;
    referenceStyleStrength?: ReferenceStyleStrength;
    visualDesignSpec?: SceneVisualDesignSpec;
  }): MotionGraphicsDocument {
    return SceneMotionDesigner.designMotionDocumentForScene(params);
  }

  /**
   * Resolves visual stock footage and real audio assets for all scenes.
   */
  private static async resolveMediaAndAudioForScenes(params: {
    scenes: any[];
    creativeBrief?: string;
    aspectRatio: string;
    includeStock: boolean;
    voiceId?: string;
    voiceName?: string;
    generateNarration: boolean;
    projectId?: string;
    rawMusicIntent?: any;
    brandAssets?: PreGenBrandAsset[];
    generateVisualFallbacks?: boolean;
    referenceStyleProfile?: ReferenceVideoStyleProfile;
    referenceStyleStrength?: ReferenceStyleStrength;
  }): Promise<GeneratedDirectorScene[]> {
    const { scenes, creativeBrief, aspectRatio, includeStock, voiceId, voiceName, generateNarration, projectId, rawMusicIntent, brandAssets, generateVisualFallbacks, referenceStyleProfile, referenceStyleStrength } = params;

    // 1. Stock Visual Provider (Pixabay)
    let pixabay: PixabayProvider | null = null;
    const hasPixabayKey = Boolean(process.env.PIXABAY_API_KEY && process.env.PIXABAY_API_KEY.length > 5);
    if (includeStock && hasPixabayKey) {
      try {
        pixabay = new PixabayProvider();
      } catch (err) {
        console.warn('[SceneDirectorService] Pixabay provider init skipped:', err);
      }
    }

    // 2. Sound Effects Provider (SFXMint - CC0)
    const sfxProvider = new SFXMintProvider();

    const orientation = aspectRatio === '9:16' ? 'vertical' : (aspectRatio === '16:9' ? 'horizontal' : 'all');
    const resolvedScenes: GeneratedDirectorScene[] = [];
    const consumedAssetIds = new Set<string>();
    const usedStockUrls = new Set<string>();
    let hasUsedKeyboardClip = false;
    let previousLayout: any = undefined;

    for (let i = 0; i < scenes.length; i++) {
      const raw = scenes[i];
      const sceneId = `scene_${i + 1}_${crypto.randomBytes(3).toString('hex')}`;
      const slotId = `slot_${sceneId}_visual`;

      const narrativeStages: NarrativeStage[] = [
        'hook', 'setup', 'core_explanation', 'climax', 'payoff', 'cta', 'problem', 'solution', 'proof', 'custom'
      ];
      const stage: NarrativeStage = narrativeStages.includes(raw.narrativeStage)
        ? raw.narrativeStage
        : (i === 0 ? 'hook' : i === scenes.length - 1 ? 'cta' : 'core_explanation');

      // Reference-guided visual fidelity: when referenceStyleProfile is active,
      // narrative scenes default to 'motion' so the reference style's palette, typography,
      // and motion primitives drive the visual design without stock video contamination.
      const isReferenceDriven = Boolean(referenceStyleProfile);
      let visualType: 'video' | 'image' | 'motion' | 'scene' = (raw.visualAssetType === 'motion' || raw.visualAssetType === 'scene' || isReferenceDriven)
        ? 'motion'
        : (raw.visualAssetType === 'image' ? 'image' : 'video');
      const searchKeywords: string[] = Array.isArray(raw.searchKeywords) && raw.searchKeywords.length > 0
        ? raw.searchKeywords
        : [raw.name || 'video editing studio'];

      let defaultVisualUrl: string | undefined = undefined;
      let slotFit: 'cover' | 'contain' = 'cover';
      let slotSourceType: 'user_provided' | 'stock' | 'generated' | 'unresolved' = 'stock';
      let slotStatus: 'resolved' | 'unresolved' | 'pending' = 'pending';
      let userAssetId: string | undefined = undefined;
      let userAssetName: string | undefined = undefined;
      let userAssetRole: PreGenAssetRole | undefined = undefined;
      let resolvedMotionDoc: MotionGraphicsDocument | undefined = undefined;

      // 1. Match User Provided Brand Assets
      let matchedUserAsset: PreGenBrandAsset | undefined = undefined;
      if (brandAssets && brandAssets.length > 0) {
        // Direct LLM assignment via assignedAssetId
        if (raw.assignedAssetId) {
          matchedUserAsset = brandAssets.find(a => a.id === raw.assignedAssetId);
        }

        // Dedicated Outro Brand Card: Bind user logo to final CTA scene
        if (!matchedUserAsset && (stage === 'cta' || i === scenes.length - 1)) {
          matchedUserAsset = brandAssets.find(a => a.role === 'logo');
        }

        // UI Screenshot or Product Demo: Bind to core demonstration scene
        if (!matchedUserAsset && (stage === 'core_explanation' || stage === 'solution' || stage === 'setup' || i === 2)) {
          matchedUserAsset = brandAssets.find(a =>
            (a.role === 'ui_screenshot' || a.role === 'product_image') && !consumedAssetIds.has(a.id)
          );
        }

        // Explicit scene index or narrative stage match
        if (!matchedUserAsset) {
          matchedUserAsset = brandAssets.find(a =>
            a.role !== 'logo' && a.role !== 'background_music' && (
              (typeof a.assignedSceneIndex === 'number' && a.assignedSceneIndex === i) ||
              (a.assignedSceneStage && a.assignedSceneStage === stage)
            )
          );
        }

        // Vision analysis suggested stage match
        if (!matchedUserAsset) {
          matchedUserAsset = brandAssets.find(a =>
            a.role !== 'logo' && a.role !== 'background_music' &&
            !consumedAssetIds.has(a.id) &&
            a.visionAnalysis?.suggestedStage === stage
          );
        }

        // Fallback to unconsumed asset matching narrative role
        if (!matchedUserAsset) {
          matchedUserAsset = brandAssets.find(a =>
            a.role !== 'logo' && a.role !== 'background_music' &&
            !consumedAssetIds.has(a.id) &&
            (
              (a.role === 'main_footage' && (stage === 'hook' || stage === 'setup')) ||
              (a.role === 'product_image' && (stage === 'solution' || stage === 'proof' || stage === 'core_explanation')) ||
              (a.role === 'ui_screenshot' && (stage === 'core_explanation' || stage === 'setup')) ||
              (a.role === 'supporting_visual')
            )
          );
        }
      }

      if (matchedUserAsset) {
        defaultVisualUrl = matchedUserAsset.url;
        visualType = matchedUserAsset.mediaType === 'audio' ? 'image' : matchedUserAsset.mediaType;
        slotFit = (matchedUserAsset.role === 'product_image' || matchedUserAsset.role === 'ui_screenshot' || matchedUserAsset.role === 'logo') ? 'contain' : 'cover';
        slotSourceType = 'user_provided';
        slotStatus = 'resolved';
        userAssetId = matchedUserAsset.id;
        userAssetName = matchedUserAsset.name;
        userAssetRole = matchedUserAsset.role;
        if (!matchedUserAsset.reusable && matchedUserAsset.role !== 'logo') {
          consumedAssetIds.add(matchedUserAsset.id);
        }

        if (matchedUserAsset.role === 'ui_screenshot' || raw.visualAssetType === 'motion' || raw.visualDesign?.compositionLayout === 'product_walkthrough' || raw.visualDesign?.compositionLayout === 'product_browser_frame') {
          // Wrap UI screenshot in a high-fidelity desktop app / browser frame
          visualType = 'motion';
          const isArabicText = /[\u0600-\u06FF]/.test(raw.headlineText || raw.name || raw.scriptSegment || creativeBrief || '');
          try {
            resolvedMotionDoc = this.generateMotionDocumentForScene({
              scene: raw,
              duration: raw.duration,
              aspectRatio,
              isArabic: isArabicText,
              primaryColor: referenceStyleProfile?.visualStyle?.palette?.primary || '#00B4D8',
              logoUrl: brandAssets?.find(a => a.role === 'logo')?.url,
              screenshotUrl: matchedUserAsset.url,
              referenceStyleProfile,
              referenceStyleStrength,
              visualDesignSpec: raw.visualDesign,
            });
            slotSourceType = 'user_provided';
            slotStatus = 'resolved';
            if (resolvedMotionDoc?.layoutId) {
              previousLayout = resolvedMotionDoc.layoutId;
            }
          } catch (mErr) {
            console.warn(`[SceneDirectorService] Motion document compilation for UI screenshot failed:`, mErr);
          }
        }
      } else if (visualType === 'motion') {
        const logoAsset = brandAssets?.find(a => a.role === 'logo');
        const screenshotAsset = brandAssets?.find(a => a.role === 'ui_screenshot' || a.role === 'product_image');
        const isArabicText = /[\u0600-\u06FF]/.test(raw.headlineText || raw.name || raw.scriptSegment || creativeBrief || '');
        try {
          resolvedMotionDoc = this.generateMotionDocumentForScene({
            scene: raw,
            duration: raw.duration,
            aspectRatio,
            isArabic: isArabicText,
            primaryColor: referenceStyleProfile?.visualStyle?.palette?.primary || '#00B4D8',
            logoUrl: logoAsset?.url,
            screenshotUrl: screenshotAsset?.url,
            referenceStyleProfile,
            referenceStyleStrength,
            visualDesignSpec: raw.visualDesign,
          });
          slotSourceType = 'generated';
          const isDemoGenuinelyMissing = (stage === 'core_explanation' || stage === 'solution') && !screenshotAsset;
          slotStatus = isDemoGenuinelyMissing ? 'unresolved' : 'resolved';
          if (isDemoGenuinelyMissing) {
            userAssetRole = 'ui_screenshot';
          }
          defaultVisualUrl = undefined;
          if (resolvedMotionDoc?.layoutId) {
            previousLayout = resolvedMotionDoc.layoutId;
          }
        } catch (mErr) {
          console.warn(`[SceneDirectorService] Motion document compilation failed for scene ${i + 1}:`, mErr);
          visualType = 'video';
        }
      }

      if (!matchedUserAsset && !resolvedMotionDoc && pixabay) {
        // 2. Search stock footage via Pixabay with semantic grounding and strict negative filtering
        const FORBIDDEN_STOCK_TAGS = [
          'cosmetics', 'lipstick', 'makeup', 'mascara', 'beauty', 'skincare', 'lotion', 'perfume',
          'fashion model', 'fashion show', 'glamour', 'runway', 'dress', 'clothing store',
          'supermarket', 'groceries', 'cashier', 'shopping cart', 'retail store',
          'cooking', 'recipe', 'kitchen food', 'restaurant chef',
          'jewelry', 'necklace', 'hair salon', 'manicure', 'nail art',
          'surgery', 'syringe', 'pills',
          'empty office', 'office chair', 'empty desk', 'spinning chair', 'abandoned office',
          'green screen', 'greenscreen', 'chroma', 'chromakey', 'chroma key',
          'green background', 'isolated on green', 'lightbulb', 'light bulb', 'bulb',
          'vector animation', 'cartoon'
        ];

        const sanitizedKeywords = searchKeywords
          .map(k => k.trim())
          .filter(k => {
            const lk = k.toLowerCase();
            if (lk.includes('explosion') || lk.includes('fire') || lk.includes('burst') || lk.includes('blast')) return false;
            if (lk.includes('cyborg') || lk.includes('futuristic face') || lk.includes('robot') || lk.includes('cyberpunk')) return false;
            if (FORBIDDEN_STOCK_TAGS.some(t => lk.includes(t))) return false;
            return true;
          });

        // Contextually anchor queries: Never search bare generic verbs/nouns like "browse", "reuse", "save", "chair"
        let effectiveQuery = 'video editing software workspace';
        const rawQueryCandidate = sanitizedKeywords.length > 0 ? sanitizedKeywords[0] : (raw.name || '');
        const lq = rawQueryCandidate.toLowerCase();

        const GENERIC_WORDS = ['browse', 'reuse', 'save', 'template', 'templates', 'library', 'workspace', 'tools', 'click', 'quick', 'fast', 'media', 'files'];
        const isGeneric = GENERIC_WORDS.some(w => lq === w || lq.split(' ').every((p: string) => GENERIC_WORDS.includes(p)));

        if (isGeneric || lq.includes('browse') || lq.includes('reuse') || lq.includes('template')) {
          effectiveQuery = 'video editing software templates interface';
        } else if (lq.includes('chair') || lq.includes('empty office')) {
          effectiveQuery = 'creator video editing computer workstation';
        } else if (sanitizedKeywords.length > 0) {
          if (!lq.includes('video') && !lq.includes('software') && !lq.includes('screen') && !lq.includes('computer') && !lq.includes('edit')) {
            effectiveQuery = `${rawQueryCandidate} video editing software`;
          } else {
            effectiveQuery = rawQueryCandidate;
          }
        }

        // Pacing & Diversity: If Scene 2, pivot to digital timeline / templates / software interface
        if (i === 1) {
          effectiveQuery = 'video editing software timeline monitor';
        }

        const isHitRelevant = (hit: any): boolean => {
          if (!hit) return false;
          const hitTags = (hit.tags || []).map((t: string) => t.toLowerCase());
          const hitTitle = (hit.title || '').toLowerCase();
          const allText = `${hitTitle} ${hitTags.join(' ')}`;

          for (const forbidden of FORBIDDEN_STOCK_TAGS) {
            if (allText.includes(forbidden)) return false;
          }

          // Strict rejection of chroma-key, green screen, or isolated lightbulb clips
          const CHROMA_TERMS = ['green screen', 'greenscreen', 'chroma', 'chromakey', 'chroma key', 'green background', 'isolated on green', 'lightbulb', 'light bulb', 'bulb'];
          if (CHROMA_TERMS.some(c => allText.includes(c))) return false;

          // If brief does NOT explicitly request coding/programming, reject code footage
          const briefRequestsCode = /code|coding|programming|developer|برمجة|مطور/i.test(creativeBrief || '');
          if (!briefRequestsCode) {
            const CODE_TAGS = ['code', 'programming', 'hacker', 'matrix', 'terminal', 'source code', 'cyber', 'binary'];
            if (CODE_TAGS.some(c => allText.includes(c))) return false;
          }

          // Avoid repetitive keyboard footage across opening scenes
          const isKeyboardHit = allText.includes('keyboard') || allText.includes('typing') || allText.includes('typewriter');
          if (hasUsedKeyboardClip && isKeyboardHit) {
            return false;
          }

          const POSITIVE_TECH_TERMS = [
            'computer', 'software', 'screen', 'monitor', 'keyboard', 'laptop', 'video',
            'editing', 'timeline', 'digital', 'technology', 'workflow', 'creator',
            'media', 'desk', 'workspace', 'typing', 'mouse', 'interface', 'studio', 'production'
          ];
          return POSITIVE_TECH_TERMS.some(t => allText.includes(t));
        };

        try {
          if (visualType === 'video') {
            let hits = await pixabay.searchVideos({
              query: effectiveQuery,
              orientation,
              perPage: 10,
            });

            let validHits = (hits || []).filter(h => isHitRelevant(h));

            if (validHits.length === 0) {
              const fallbackQuery = i === 1 ? 'video editing timeline computer' : 'digital video editing software interface';
              const fallbackHits = await pixabay.searchVideos({
                query: fallbackQuery,
                orientation,
                perPage: 6,
              });
              validHits = (fallbackHits || []).filter(h => isHitRelevant(h));
            }

            // Sort to prioritize video editing timeline, software interface, and monitors over hands typing
            validHits.sort((a, b) => {
              const textA = `${a.title || ''} ${(a.tags || []).join(' ')}`.toLowerCase();
              const textB = `${b.title || ''} ${(b.tags || []).join(' ')}`.toLowerCase();
              const scoreA = (textA.includes('timeline') ? 4 : 0) + (textA.includes('software') ? 3 : 0) + (textA.includes('monitor') ? 2 : 0) + (textA.includes('editing') ? 2 : 0) - (textA.includes('keyboard') ? 3 : 0);
              const scoreB = (textB.includes('timeline') ? 4 : 0) + (textB.includes('software') ? 3 : 0) + (textB.includes('monitor') ? 2 : 0) + (textB.includes('editing') ? 2 : 0) - (textB.includes('keyboard') ? 3 : 0);
              return scoreB - scoreA;
            });

            if (validHits.length > 0) {
              const bestHit = validHits.find(h => !usedStockUrls.has(h.downloadUrl || h.previewUrl || '')) || validHits[0];
              const hitUrl = bestHit.downloadUrl || bestHit.previewUrl;
              if (hitUrl) {
                defaultVisualUrl = hitUrl;
                usedStockUrls.add(hitUrl);
                const hitAllText = `${bestHit.title || ''} ${(bestHit.tags || []).join(' ')}`.toLowerCase();
                if (hitAllText.includes('keyboard') || hitAllText.includes('typing')) {
                  hasUsedKeyboardClip = true;
                }
                slotSourceType = 'stock';
                slotStatus = 'resolved';
              }
            }
          } else {
            let hits = await pixabay.searchImages({
              query: effectiveQuery,
              orientation,
              perPage: 10,
            });
            let validHits = (hits || []).filter(h => isHitRelevant(h));
            if (validHits.length === 0) {
              const fallbackHits = await pixabay.searchImages({
                query: 'digital video editing software interface',
                orientation,
                perPage: 6,
              });
              validHits = (fallbackHits || []).filter(h => isHitRelevant(h));
            }

            if (validHits.length > 0) {
              const bestHit = validHits.find(h => !usedStockUrls.has(h.downloadUrl || h.previewUrl || '')) || validHits[0];
              const hitUrl = bestHit.downloadUrl || bestHit.previewUrl;
              if (hitUrl) {
                defaultVisualUrl = hitUrl;
                usedStockUrls.add(hitUrl);
                slotSourceType = 'stock';
                slotStatus = 'resolved';
              }
            }
          }
        } catch (searchErr) {
          console.warn(`[SceneDirectorService] Stock media search failed for scene ${i + 1}:`, searchErr);
        }
      }

      // 3. AI Image Generation via DeepInfra FLUX.2 Klein 4B for suitable visual gaps
      if (!defaultVisualUrl && !resolvedMotionDoc && process.env.DEEPINFRA_API_KEY && params.generateVisualFallbacks !== false) {
        // Protect required user assets: do NOT generate fake approximations for required product images, screenshots, or logos
        const isProtectedUserAssetSlot = (stage === 'solution' || stage === 'proof' || stage === 'cta') &&
          brandAssets?.some(a => (a.role === 'product_image' || a.role === 'ui_screenshot' || a.role === 'logo') && a.required);

        if (!isProtectedUserAssetSlot) {
          try {
            const imageProvider = new DeepInfraImageProvider();
            const promptForGen = `${raw.visualPrompt || raw.name || 'modern software video editing workspace'}, professional clean aesthetic, minimalist design, high resolution, 8k quality, sharp focus --no explosions, fire, sci-fi cyborg, distorted faces`;
            const genRes = await imageProvider.generateImage({
              prompt: promptForGen,
              aspectRatio: params.aspectRatio,
            });

            if (genRes.imageBuffer && genRes.imageBuffer.length > 0) {
              const { uploadToS3 } = await import('@/lib/s3-server');
              const ext = genRes.mimeType === 'image/jpeg' ? 'jpg' : (genRes.mimeType === 'image/webp' ? 'webp' : 'png');
              try {
                defaultVisualUrl = await uploadToS3(genRes.imageBuffer, genRes.mimeType, params.projectId || '00000000-0000-0000-0000-000000000000', ext);
              } catch {
                defaultVisualUrl = `data:${genRes.mimeType};base64,${genRes.imageBuffer.toString('base64')}`;
              }
              visualType = 'image';
              slotFit = 'cover';
              slotSourceType = 'generated';
              slotStatus = 'resolved';
            }
          } catch (genErr) {
            console.warn(`[SceneDirectorService] AI image generation fallback skipped for scene ${i + 1}:`, genErr);
          }
        }
      }

      if (!defaultVisualUrl && !resolvedMotionDoc) {
        slotSourceType = 'unresolved';
        slotStatus = 'unresolved';
      }

      // --- AUDIO INTENT RESOLUTION ---
      // A. Narration (Voiceover)
      const scriptText = (raw.scriptSegment || '').trim();
      let narrationTargetDuration = raw.duration;
      let narrationAudioUrl: string | undefined = undefined;
      let narrationAssetId: string | undefined = undefined;
      let narrationGenId: string | undefined = undefined;
      let narrationStatus: 'generated' | 'pending' | 'not_requested' | 'failed' = 'pending';
      let narrationError: string | undefined = undefined;

      if (scriptText) {
        if (generateNarration && process.env.ELEVENLABS_API_KEY) {
          try {
            const voiceResult = await this.generateVoiceoverForScene({
              text: scriptText,
              voiceId,
              voiceName,
              projectId,
            });
            narrationAudioUrl = voiceResult.audioUrl;
            narrationAssetId = voiceResult.assetId;
            narrationGenId = voiceResult.generationId;
            narrationTargetDuration = voiceResult.duration;
            narrationStatus = 'generated';
          } catch (voiceErr: any) {
            console.warn(`[SceneDirectorService] Voiceover generation failed for scene ${i + 1}:`, voiceErr?.message);
            narrationStatus = 'failed';
            narrationError = voiceErr?.message || 'Voiceover generation failed';
          }
        } else if (!process.env.ELEVENLABS_API_KEY) {
          narrationStatus = 'pending';
          narrationError = 'مفتاح ELEVENLABS_API_KEY غير مهيأ على الخادم';
        } else {
          narrationStatus = 'not_requested';
        }
      }

      const narrationIntent: SceneNarrationIntent = {
        text: scriptText,
        voiceId,
        voiceName,
        targetDuration: narrationTargetDuration,
        audioUrl: narrationAudioUrl,
        assetId: narrationAssetId,
        generationId: narrationGenId,
        status: narrationStatus,
        errorMessage: narrationError,
      };

      // B. Sound Effects (SFX via SFXMint CC0)
      const rawSfxList: any[] = Array.isArray(raw.soundEffects) && raw.soundEffects.length > 0
        ? raw.soundEffects
        : [
            // Default subtle transition whoosh for scene transition if none suggested
            {
              description: `مؤثر انتقالي للمشهد ${i + 1}`,
              searchKeywords: ['whoosh transition', 'swoosh'],
              startOffsetSec: 0.0,
              durationSec: 1.2,
              volume: 0.25,
            },
          ];

      const resolvedSfx: SceneSoundEffectIntent[] = [];
      for (let sfxIdx = 0; sfxIdx < rawSfxList.length; sfxIdx++) {
        const rawSfx = rawSfxList[sfxIdx];
        const sfxId = `sfx_${sceneId}_${sfxIdx + 1}`;
        const sfxKeywords = Array.isArray(rawSfx.searchKeywords) && rawSfx.searchKeywords.length > 0
          ? rawSfx.searchKeywords
          : ['whoosh'];

        let matchedAudioUrl: string | undefined = undefined;
        let matchedTitle: string | undefined = undefined;
        let matchedLicense: string | undefined = undefined;
        let matchedDuration: number = Number(rawSfx.durationSec) || 1.5;
        let sfxStatus: 'resolved' | 'pending' | 'unavailable' = 'pending';

        try {
          const candidates = await sfxProvider.search({
            queries: sfxKeywords,
            limit: 1,
            targetDuration: matchedDuration,
          });

          if (candidates && candidates.length > 0) {
            const best = candidates[0];
            matchedAudioUrl = best.downloadUrl || best.previewUrl;
            matchedTitle = best.title;
            matchedLicense = best.license || 'CC0-1.0';
            matchedDuration = best.duration || matchedDuration;
            sfxStatus = 'resolved';
          } else {
            sfxStatus = 'unavailable';
          }
        } catch (sfxErr) {
          console.warn(`[SceneDirectorService] SFX search failed for query "${sfxKeywords.join(', ')}":`, sfxErr);
          sfxStatus = 'unavailable';
        }

        resolvedSfx.push({
          id: sfxId,
          description: rawSfx.description || `مؤثر صوتي للمشهد ${i + 1}`,
          searchKeywords: sfxKeywords,
          startOffsetSec: Math.max(0, Math.min(raw.duration - 0.5, Number(rawSfx.startOffsetSec) || 0)),
          durationSec: Math.min(raw.duration, matchedDuration),
          volume: Math.max(0.10, Math.min(0.35, Number(rawSfx.volume) || 0.25)),
          audioUrl: matchedAudioUrl,
          title: matchedTitle,
          license: matchedLicense,
          status: sfxStatus,
        });
      }

      // C. Music Intent
      const providedMusicAsset = brandAssets?.find(a => a.role === 'background_music' || (a.mediaType === 'audio' && a.url));
      const musicIntent: SceneMusicIntent = providedMusicAsset?.url ? {
        mood: rawMusicIntent?.mood || 'cinematic',
        genre: rawMusicIntent?.genre || 'ambient cinematic',
        tempo: rawMusicIntent?.tempo || 'medium',
        prompt: rawMusicIntent?.prompt || 'Atmospheric background music matching video pace',
        coverage: 'full_project',
        volume: 0.15,
        ducking: true,
        audioUrl: providedMusicAsset.url,
        status: 'assigned',
      } : {
        mood: rawMusicIntent?.mood || 'cinematic',
        genre: rawMusicIntent?.genre || 'ambient cinematic',
        tempo: rawMusicIntent?.tempo || 'medium',
        prompt: rawMusicIntent?.prompt || 'Atmospheric background music matching video pace',
        coverage: 'full_project',
        volume: 0.15,
        ducking: true,
        audioUrl: undefined,
        status: 'provider_unavailable',
        reasonUnavailable: 'لا يتوفر مزود توليد موسيقى (Music Provider) مثبت في مستودع المشروع حالياً.',
      };

      // Valid animation
      const validAnimTypes = ['fade', 'slide', 'scale', 'pop'];
      const inType = validAnimTypes.includes(raw.animationInType) ? raw.animationInType : 'slide';
      const validDirs = ['up', 'down', 'left', 'right'];
      const inDir = validDirs.includes(raw.animationInDirection) ? raw.animationInDirection : 'up';

      // Valid transition to next
      const validTransitions = ['cross_dissolve', 'fade_black', 'zoom_in', 'slide_left'];
      let transPreset = validTransitions.includes(raw.transitionPresetId)
        ? raw.transitionPresetId
        : (i < scenes.length - 1 ? 'cross_dissolve' : undefined);

      // STRICT CONTINUITY GUARD: Prevent black gap before outro brand card or any motion graphics scene
      const nextScene = scenes[i + 1];
      const isNextMotion = nextScene?.visualAssetType === 'motion' || nextScene?.visualAssetType === 'scene';
      if ((i === scenes.length - 2 || isNextMotion) && transPreset === 'fade_black') {
        transPreset = 'cross_dissolve';
      }

      resolvedScenes.push({
        sceneId,
        name: raw.name || `المشهد ${i + 1}`,
        order: i,
        duration: raw.duration,
        narrativeStage: stage,
        scriptSegment: scriptText,
        voiceoverText: scriptText,
        headlineText: raw.headlineText || raw.name || '',
        captionText: raw.captionText,
        visualPrompt: raw.visualPrompt || `Visual footage for ${raw.name}`,
        visualAssetType: visualType,
        motionKind: raw.motionKind,
        motionData: raw.motionData,
        motionGraphics: resolvedMotionDoc,
        visualDesign: raw.visualDesign,
        searchKeywords,
        audioIntent: {
          narration: narrationIntent,
          soundEffects: resolvedSfx,
          music: musicIntent,
        },
        assetSlot: {
          slotId,
          label: visualType === 'motion'
            ? `${raw.name || `المشهد ${i + 1}`} (موشن جرافيك)`
            : `${raw.name || `المشهد ${i + 1}`} (مرئي)`,
          description: raw.visualPrompt || `Visual for ${raw.name}`,
          mediaType: visualType,
          defaultAssetUrl: defaultVisualUrl,
          fit: slotFit,
          sourceType: slotSourceType,
          status: slotStatus,
          userAssetId,
          userAssetName,
          userAssetRole,
        },
        animation: {
          in: {
            type: inType as any,
            direction: inDir as any,
            duration: 0.5,
          },
          out: {
            type: 'fade',
            duration: 0.4,
          },
        },
        transitionToNext: transPreset ? {
          presetId: transPreset,
          duration: 0.5,
        } : undefined,
      });
    }

    return resolvedScenes;
  }

  /**
   * Resolves visual styling tokens (palette, typography, motion) based on stylePreset and referenceStyle.
   */
  private static resolveStyleTokens(
    preset: string,
    referenceStyle?: ReferenceVideoStyleProfile,
    strength?: ReferenceStyleStrength
  ): SharedStyleTokens {
    if (referenceStyle) {
      const palette = referenceStyle.visualStyle.palette;
      const typography = referenceStyle.visualStyle.typography;
      const motion = referenceStyle.visualStyle.motionLanguage;

      return {
        palette: {
          primary: palette.primary,
          accent: palette.accent,
          background: palette.background,
        },
        typography: {
          headlineFont: 'Cairo',
          bodyFont: 'Almarai',
          fontWeight: typography.weight.includes('ultra') ? 900 : 800,
        },
        motion: {
          defaultEasing: motion.character.includes('smooth') ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'easeOut',
          defaultTransitionDuration: strength === 'subtle' ? 0.4 : (strength === 'strong' ? 0.6 : 0.5),
        },
      };
    }

    switch (preset) {
      case 'modern':
        return {
          palette: {
            primary: '#00B4D8',
            accent: '#90E0EF',
            background: '#0A1128',
          },
          typography: {
            headlineFont: 'Cairo',
            bodyFont: 'Almarai',
            fontWeight: 800,
          },
          motion: {
            defaultEasing: 'easeOut',
            defaultTransitionDuration: 0.5,
          },
        };

      case 'bold':
        return {
          palette: {
            primary: '#FFD166',
            accent: '#EF476F',
            background: '#070A0E',
          },
          typography: {
            headlineFont: 'Tajawal',
            bodyFont: 'Cairo',
            fontWeight: 900,
          },
          motion: {
            defaultEasing: 'easeOut',
            defaultTransitionDuration: 0.4,
          },
        };

      case 'minimal':
        return {
          palette: {
            primary: '#FFFFFF',
            accent: '#A0AEC0',
            background: '#000000',
          },
          typography: {
            headlineFont: 'Almarai',
            bodyFont: 'Inter',
            fontWeight: 700,
          },
          motion: {
            defaultEasing: 'easeOut',
            defaultTransitionDuration: 0.6,
          },
        };

      case 'cinematic':
      default:
        return {
          palette: {
            primary: '#F6F8FA',
            accent: '#38BDF8',
            background: '#0B0F17',
          },
          typography: {
            headlineFont: 'Cairo',
            bodyFont: 'Cairo',
            fontWeight: 800,
          },
          motion: {
            defaultEasing: 'easeOut',
            defaultTransitionDuration: 0.5,
          },
        };
    }
  }
}
