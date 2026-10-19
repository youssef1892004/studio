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

export type PreGenAssetRole = 'logo' | 'product_image' | 'main_footage' | 'supporting_visual' | 'ui_screenshot';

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
  readonly mediaType: 'image' | 'video';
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
  readonly visualAssetType: 'video' | 'image';
  readonly searchKeywords: string[];
  readonly audioIntent: SceneAudioIntent;
  readonly assetSlot: {
    readonly slotId: string;
    readonly label: string;
    readonly description: string;
    readonly mediaType: 'video' | 'image';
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

export interface GeneratedDirectorPlan {
  readonly planId: string;
  readonly title: string;
  readonly targetDuration: number;
  readonly totalDuration: number;
  readonly aspectRatio: '9:16' | '16:9' | '1:1';
  readonly stylePreset: string;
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
    let estimatedSceneCount = Math.max(3, Math.min(8, Math.round(targetDuration / 6.0)));
    if (targetDuration <= 15) estimatedSceneCount = 3;
    else if (targetDuration <= 30) estimatedSceneCount = 4;
    else if (targetDuration <= 60) estimatedSceneCount = 6;
    else estimatedSceneCount = 8;

    // 2. Call LLM to produce structured scene-by-scene script, visual direction, and audio intent
    const rawPlan = await this.queryLLMForPlan({
      prompt,
      targetDuration,
      estimatedSceneCount,
      aspectRatio,
      stylePreset,
      brandAssets: request.brandAssets,
    });

    // 3. Normalize scene durations to match targetDuration exactly
    const normalizedScenes = this.normalizeSceneTimings(rawPlan.scenes, targetDuration);

    // 4. Resolve media and real audio assets (user assets, Pixabay for visuals, SFXMint for SFX, ElevenLabs if requested)
    const scenesWithMediaAndAudio = await this.resolveMediaAndAudioForScenes({
      scenes: normalizedScenes,
      aspectRatio,
      includeStock: includeStockMedia,
      voiceId: request.voiceId,
      voiceName: request.voiceName,
      generateNarration: Boolean(request.generateNarrationAudio),
      projectId: request.projectId,
      rawMusicIntent: rawPlan.musicIntent,
      brandAssets: request.brandAssets,
      generateVisualFallbacks: request.generateVisualFallbacks,
    });

    // 5. Build style tokens matching requested style preset
    const styleTokens = this.resolveStyleTokens(stylePreset);

    // 6. Assemble complete plan
    const planId = `plan_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const totalDuration = normalizedScenes.reduce((acc, s) => acc + s.duration, 0);

    const generatedPlan: GeneratedDirectorPlan = {
      planId,
      title: rawPlan.title || 'مشروع فيديو جديد',
      targetDuration,
      totalDuration: Number(totalDuration.toFixed(2)),
      aspectRatio,
      stylePreset,
      styleTokens,
      aiMetadata: {
        generationPrompt: prompt,
        creativeDirection: rawPlan.creativeDirection || stylePreset,
        generatedAt: new Date().toISOString(),
      },
      brandAssets: request.brandAssets,
      musicPlan: {
        mood: rawPlan.musicIntent?.mood || 'cinematic',
        genre: rawPlan.musicIntent?.genre || 'ambient',
        tempo: rawPlan.musicIntent?.tempo || 'medium',
        prompt: rawPlan.musicIntent?.prompt || 'Atmospheric background music matching video pace',
        coverage: 'full_project',
        volume: 0.15,
        ducking: true,
        status: 'provider_unavailable',
        reasonUnavailable: 'لا يتوفر مزود توليد موسيقى (مثل Suno أو Udio) مثبت في مستودع المشروع حالياً.',
      },
      audioSummary: {
        totalNarrationSegments: scenesWithMediaAndAudio.filter(s => Boolean(s.scriptSegment)).length,
        generatedNarrationCount: scenesWithMediaAndAudio.filter(s => s.audioIntent?.narration?.status === 'generated').length,
        totalSoundEffects: scenesWithMediaAndAudio.reduce((acc, s) => acc + (s.audioIntent?.soundEffects?.length || 0), 0),
        resolvedSoundEffectsCount: scenesWithMediaAndAudio.reduce(
          (acc, s) => acc + (s.audioIntent?.soundEffects?.filter(e => e.status === 'resolved').length || 0),
          0
        ),
        musicStatus: 'provider_unavailable',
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

    const approximateDuration = Math.max(1.5, Number(((text.split(/\s+/).length / 140) * 60).toFixed(2)));

    let result: { assetId?: string; generationId?: string; url: string };
    try {
      result = await assetService.saveGeneratedAudio({
        projectId: params.projectId || '00000000-0000-0000-0000-000000000000',
        textContent: text,
        voiceId,
        voiceName: params.voiceName,
        audioBuffer,
        duration: approximateDuration,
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
      duration: approximateDuration,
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
    brandAssets?: PreGenBrandAsset[];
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
      visualAssetType?: 'video' | 'image';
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
    const isArabic = /[\u0600-\u06FF]/.test(params.prompt);

    const userAssetsInfo = params.brandAssets && params.brandAssets.length > 0
      ? `\nUser Provided Brand Assets (prioritize these assets when creating scenes):\n` +
        params.brandAssets
          .map((a, idx) => {
            let line = `- Asset ${idx + 1}: "${a.name}" (Role: ${a.role}, Type: ${a.mediaType}, Required: ${!!a.required}${a.assignedSceneStage ? `, Assigned Stage: ${a.assignedSceneStage}` : ''})`;
            if (a.visionAnalysis) {
              line += `\n  * Vision Analysis: ${a.visionAnalysis.description} | Visible Objects: ${a.visionAnalysis.objects.join(', ')} | Style: ${a.visionAnalysis.style || 'visual'} | Suggested Stage: ${a.visionAnalysis.suggestedStage || 'core_explanation'} | Usage: ${a.visionAnalysis.suggestedUsageRationale}`;
            }
            return line;
          })
          .join('\n')
      : '';

    const systemPrompt = `You are the master AI Video Director of Muejam Studio (معجم ستوديو).
Your task is to take a user script, topic, or description and generate an authoritative, scene-by-scene video blueprint with visual direction and audio intent.

Target Total Duration: ${params.targetDuration} seconds.
Target Scene Count: ${params.estimatedSceneCount} scenes.
Target Aspect Ratio: ${params.aspectRatio}.
Style Preset: ${params.stylePreset}.${userAssetsInfo}

Output Rules:
1. Return ONLY a valid JSON object matching the requested schema. No markdown outside JSON, no conversational commentary.
2. The narrative arc must flow logically through stages: 'hook', 'setup', 'core_explanation', 'climax', 'payoff', 'cta'.
3. Each scene must have:
   - "name": Concise scene label (e.g. "المشهد 1: المقدمة الجاذبة" or "Hook: The Problem").
   - "narrativeStage": one of ["hook", "setup", "core_explanation", "climax", "payoff", "cta"].
   - "duration": numeric seconds for this scene (sum of durations should be around ${params.targetDuration}s).
   - "scriptSegment": Spoken voiceover / narration script text for this scene (${isArabic ? 'Natural, engaging Arabic text with proper flow' : 'Engaging English script text'}).
   - "headlineText": Short, punchy on-screen title or headline to display in this scene (max 5-7 words).
   - "captionText": Optional subtitle summary or emphasis.
   - "visualPrompt": Detailed visual description of what b-roll footage or visual imagery should be shown.
   - "visualAssetType": "video" or "image" (default "video").
   - "searchKeywords": Array of 2-4 clean English keywords for stock video search (e.g. ["desert highway sunset", "cinematic drone landscape", "middle east business"]).
   - "animationInType": one of ["fade", "slide", "scale", "pop"].
   - "animationInDirection": one of ["up", "down", "left", "right"] (used if slide).
   - "transitionPresetId": one of ["cross_dissolve", "fade_black", "zoom_in", "slide_left"] for the cut to the next scene.
   - "soundEffects": Array of 1-2 realistic sound effects for this scene. Each sound effect has:
     * "description": Semantic purpose (e.g. "Cinematic whoosh on transition", "Subtle digital click")
     * "searchKeywords": Array of 1-3 English keywords for audio library search (e.g. ["whoosh", "swoosh transition"], ["impact", "cinematic sub"])
     * "startOffsetSec": Offset in seconds from scene start (usually 0.0 or 0.5)
     * "durationSec": Desired duration in seconds (0.8 - 2.5)
     * "volume": Relative volume level (0.15 - 0.30)
4. Overall "musicIntent":
   - "mood": e.g. "epic", "inspiring", "corporate", "calm", "dramatic"
   - "genre": e.g. "ambient cinematic", "modern electronic", "orchestral"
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
      "scriptSegment": "Narration text",
      "headlineText": "On-screen Headline",
      "captionText": "Supporting caption",
      "visualPrompt": "Visual scene description",
      "visualAssetType": "video",
      "searchKeywords": ["keyword one", "keyword two"],
      "animationInType": "slide",
      "animationInDirection": "up",
      "transitionPresetId": "cross_dissolve",
      "soundEffects": [
        {
          "description": "Cinematic whoosh on scene intro",
          "searchKeywords": ["cinematic whoosh", "whoosh"],
          "startOffsetSec": 0.0,
          "durationSec": 1.2,
          "volume": 0.25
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
   * Normalizes scene durations so their sum matches targetDuration smoothly.
   */
  private static normalizeSceneTimings(
    rawScenes: any[],
    targetDuration: number
  ): Array<any> {
    if (!rawScenes || rawScenes.length === 0) return [];
    const count = rawScenes.length;
    const minDur = Math.min(1.5, Math.max(1.0, targetDuration / count));

    const rawTotal = rawScenes.reduce((sum, s) => {
      const dur = typeof s.duration === 'number' && Number.isFinite(s.duration) && s.duration > 0
        ? s.duration
        : 5.0;
      return sum + dur;
    }, 0);

    const scale = rawTotal > 0 ? targetDuration / rawTotal : 1;

    const durations = rawScenes.map((s) => {
      const rawDur = typeof s.duration === 'number' && Number.isFinite(s.duration) && s.duration > 0
        ? s.duration
        : 5.0;
      return Math.max(minDur, Math.round(rawDur * scale * 10) / 10);
    });

    let currentSum = durations.reduce((sum, d) => sum + d, 0);
    let delta = Math.round((targetDuration - currentSum) * 10) / 10;

    let i = count - 1;
    let iterations = 0;
    while (Math.abs(delta) >= 0.05 && iterations < count * 50) {
      iterations++;
      const step = delta > 0 ? 0.1 : -0.1;
      if (durations[i] + step >= minDur) {
        durations[i] = Math.round((durations[i] + step) * 10) / 10;
        delta = Math.round((delta - step) * 10) / 10;
      }
      i = (i - 1 + count) % count;
    }

    return rawScenes.map((s, idx) => ({
      ...s,
      duration: durations[idx],
    }));
  }

  /**
   * Resolves visual stock footage and real audio assets for all scenes.
   */
  private static async resolveMediaAndAudioForScenes(params: {
    scenes: any[];
    aspectRatio: string;
    includeStock: boolean;
    voiceId?: string;
    voiceName?: string;
    generateNarration: boolean;
    projectId?: string;
    rawMusicIntent?: any;
    brandAssets?: PreGenBrandAsset[];
    generateVisualFallbacks?: boolean;
  }): Promise<GeneratedDirectorScene[]> {
    const { scenes, aspectRatio, includeStock, voiceId, voiceName, generateNarration, projectId, rawMusicIntent, brandAssets, generateVisualFallbacks } = params;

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

      let visualType: 'video' | 'image' = raw.visualAssetType === 'image' ? 'image' : 'video';
      const searchKeywords: string[] = Array.isArray(raw.searchKeywords) && raw.searchKeywords.length > 0
        ? raw.searchKeywords
        : [raw.name || 'cinematic background'];

      let defaultVisualUrl: string | undefined = undefined;
      let slotFit: 'cover' | 'contain' = 'cover';
      let slotSourceType: 'user_provided' | 'stock' | 'generated' | 'unresolved' = 'stock';
      let slotStatus: 'resolved' | 'unresolved' | 'pending' = 'pending';
      let userAssetId: string | undefined = undefined;
      let userAssetName: string | undefined = undefined;
      let userAssetRole: PreGenAssetRole | undefined = undefined;

      // 1. Try matching User Provided Brand Assets first (excluding logo which is persistent overlay)
      let matchedUserAsset: PreGenBrandAsset | undefined = undefined;
      if (brandAssets && brandAssets.length > 0) {
        // Explicit scene index or narrative stage match
        matchedUserAsset = brandAssets.find(a =>
          a.role !== 'logo' && (
            (typeof a.assignedSceneIndex === 'number' && a.assignedSceneIndex === i) ||
            (a.assignedSceneStage && a.assignedSceneStage === stage)
          )
        );

        // Vision analysis suggested stage match
        if (!matchedUserAsset) {
          matchedUserAsset = brandAssets.find(a =>
            a.role !== 'logo' &&
            !consumedAssetIds.has(a.id) &&
            a.visionAnalysis?.suggestedStage === stage
          );
        }

        // Fallback to unconsumed asset matching narrative role or vision placement
        if (!matchedUserAsset) {
          matchedUserAsset = brandAssets.find(a =>
            a.role !== 'logo' &&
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
        visualType = matchedUserAsset.mediaType;
        slotFit = (matchedUserAsset.role === 'product_image' || matchedUserAsset.role === 'ui_screenshot') ? 'contain' : 'cover';
        slotSourceType = 'user_provided';
        slotStatus = 'resolved';
        userAssetId = matchedUserAsset.id;
        userAssetName = matchedUserAsset.name;
        userAssetRole = matchedUserAsset.role;
        if (!matchedUserAsset.reusable) {
          consumedAssetIds.add(matchedUserAsset.id);
        }
      } else if (pixabay) {
        // 2. Search stock footage via Pixabay if available
        try {
          const primaryQuery = searchKeywords[0] || 'background';
          if (visualType === 'video') {
            const hits = await pixabay.searchVideos({
              query: primaryQuery,
              orientation,
              perPage: 3,
            });
            if (hits && hits.length > 0) {
              defaultVisualUrl = hits[0].downloadUrl || hits[0].previewUrl;
              slotSourceType = 'stock';
              slotStatus = 'resolved';
            }
          } else {
            const hits = await pixabay.searchImages({
              query: primaryQuery,
              orientation,
              perPage: 3,
            });
            if (hits && hits.length > 0) {
              defaultVisualUrl = hits[0].downloadUrl || hits[0].previewUrl;
              slotSourceType = 'stock';
              slotStatus = 'resolved';
            }
          }
        } catch (searchErr) {
          console.warn(`[SceneDirectorService] Stock media search failed for scene ${i + 1}:`, searchErr);
        }
      }

      // 3. AI Image Generation via DeepInfra FLUX.2 Klein 4B for suitable visual gaps
      if (!defaultVisualUrl && process.env.DEEPINFRA_API_KEY && params.generateVisualFallbacks !== false) {
        // Protect required user assets: do NOT generate fake approximations for required product images, screenshots, or logos
        const isProtectedUserAssetSlot = (stage === 'solution' || stage === 'proof') &&
          brandAssets?.some(a => (a.role === 'product_image' || a.role === 'ui_screenshot') && a.required);

        if (!isProtectedUserAssetSlot) {
          try {
            const imageProvider = new DeepInfraImageProvider();
            const promptForGen = `${raw.visualPrompt || raw.name || 'cinematic background'}, professional lighting, high resolution, 8k quality, sharp focus`;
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

      if (!defaultVisualUrl) {
        slotSourceType = 'unresolved';
        slotStatus = 'unresolved';
      }

      // --- AUDIO INTENT RESOLUTION ---
      // A. Narration (Voiceover)
      const scriptText = (raw.scriptSegment || '').trim();
      const narrationTargetDuration = raw.duration;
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

      // C. Music Intent (Explicitly unavailable in repository)
      const musicIntent: SceneMusicIntent = {
        mood: rawMusicIntent?.mood || 'cinematic',
        genre: rawMusicIntent?.genre || 'ambient cinematic',
        tempo: rawMusicIntent?.tempo || 'medium',
        prompt: rawMusicIntent?.prompt || 'Atmospheric background music matching video pace',
        coverage: 'full_project',
        volume: 0.15,
        ducking: true,
        audioUrl: undefined, // Zero fake URLs!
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
      const transPreset = validTransitions.includes(raw.transitionPresetId)
        ? raw.transitionPresetId
        : (i < scenes.length - 1 ? 'cross_dissolve' : undefined);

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
        searchKeywords,
        audioIntent: {
          narration: narrationIntent,
          soundEffects: resolvedSfx,
          music: musicIntent,
        },
        assetSlot: {
          slotId,
          label: `${raw.name || `المشهد ${i + 1}`} (مرئي)`,
          description: raw.visualPrompt || `Visual footage for ${raw.name}`,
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
   * Resolves visual styling tokens (palette, typography, motion) based on stylePreset.
   */
  private static resolveStyleTokens(preset: string): SharedStyleTokens {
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
