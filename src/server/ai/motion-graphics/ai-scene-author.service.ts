import { v4 as uuidv4 } from 'uuid';
import { LLMProviderFactory } from '../../providers/llm/LLMProviderFactory';
import { LLMMessage } from '../../providers/llm/ILLMProvider';
import {
  MotionGraphicsDocument,
  MotionElement,
  MotionGraphicsBaseline,
  MotionArtDirection,
} from '../../../lib/motion-graphics/types';
import { compileMotionGraphicsDocument } from '../../../lib/motion-graphics/compiler';
import {
  CodeAuthoredSceneContract,
  CodeAuthoredCapability,
} from '../../../lib/motion-graphics/code-authored/types';
import { CodeAuthoredSceneValidator } from '../../../lib/motion-graphics/code-authored/validator';
import {
  buildDemoProductionDoctrine,
  computeAspectSafeZones,
  computeReadableTypeFloors,
} from '../prompts/demo-production-doctrine';

export interface AIAuthorSceneRequest {
  prompt: string;
  duration?: number;
  aspectRatio?: '16:9' | '9:16' | '1:1';
  language?: 'ar' | 'en';
  primaryColor?: string;
  accentColor?: string;
  referenceStyle?: string;
  assets?: Array<{ url: string; name?: string; type?: string }>;
}

export interface AIAuthorSceneResponse {
  success: boolean;
  contract: CodeAuthoredSceneContract;
  document: MotionGraphicsDocument;
  artDirection: MotionArtDirection;
  designConcept: string;
  capabilitiesUsed: CodeAuthoredCapability[];
  elementCount: number;
  unsupportedEffectsReported: string[];
  html: string;
  css: string;
  js: string;
  fullDocument: string;
  providerUsed?: 'deepseek-chat' | 'semantic_creative_synthesis';
  providerNote?: string;
}

// =============================================================================
// PREDEFINED ART DIRECTION ARCHETYPES (VISUAL IDENTITIES)
// =============================================================================

export const ART_DIRECTIONS: Record<string, MotionArtDirection> = {
  // A. Dark Teal Technical
  dark_teal_technical: {
    themeName: 'Dark Teal Technical',
    palette: {
      primary: '#0D9488', // rich teal
      secondary: '#115E59',
      accent: '#2DD4BF', // luminous cyan-teal
      background: '#041619', // deep midnight teal
      backgroundGradient: 'radial-gradient(ellipse at 50% 25%, #082F35 0%, #031215 80%)',
      surface: 'rgba(8, 47, 53, 0.92)',
      surfaceBorder: 'rgba(45, 212, 191, 0.40)',
      text: '#F0FDFA',
      textMuted: '#99F6E4',
      highlight: 'rgba(45, 212, 191, 0.30)',
    },
    backgroundTreatment: {
      type: 'grid',
      description: 'Luminous cyan-teal technical perspective grid',
    },
    typographyDirection: 'technical',
    compositionLanguage: 'modular',
    shapeLanguage: 'geometric',
    lightingAtmosphere: 'high-contrast',
  },

  // B. Cinematic Warm
  cinematic_warm: {
    themeName: 'Cinematic Warm',
    palette: {
      primary: '#F59E0B', // amber gold
      secondary: '#B45309',
      accent: '#FB923C', // incandescent warm orange
      background: '#0C0A09', // deep obsidian charcoal
      backgroundGradient: 'radial-gradient(circle at 60% 20%, #2A170A 0%, #0A0807 85%)',
      surface: 'rgba(28, 25, 23, 0.92)',
      surfaceBorder: 'rgba(245, 158, 11, 0.35)',
      text: '#FFFBEB',
      textMuted: '#D6D3D1',
      highlight: 'rgba(245, 158, 11, 0.35)',
    },
    backgroundTreatment: {
      type: 'gradient',
      description: 'Deep obsidian charcoal with warm amber bloom',
    },
    typographyDirection: 'cinematic',
    compositionLanguage: 'asymmetric',
    shapeLanguage: 'organic',
    lightingAtmosphere: 'subtle-glow',
  },

  // C. Editorial Minimal
  editorial_minimal: {
    themeName: 'Editorial Minimal',
    palette: {
      primary: '#0F172A', // slate black
      secondary: '#334155',
      accent: '#DC2626', // editorial crimson
      background: '#F8FAFC', // clean off-white porcelain
      backgroundGradient: 'linear-gradient(180deg, #FFFFFF 0%, #F1F5F9 100%)',
      surface: 'rgba(255, 255, 255, 0.95)',
      surfaceBorder: 'rgba(15, 23, 42, 0.14)',
      text: '#0F172A',
      textMuted: '#64748B',
      highlight: 'rgba(220, 38, 38, 0.18)',
    },
    backgroundTreatment: {
      type: 'solid',
      description: 'High-contrast clean porcelain surface',
    },
    typographyDirection: 'editorial',
    compositionLanguage: 'editorial',
    shapeLanguage: 'lines',
    lightingAtmosphere: 'clean-flat',
  },

  // D. Bold Monochrome
  bold_monochrome: {
    themeName: 'Bold Monochrome',
    palette: {
      primary: '#FFFFFF',
      secondary: '#A1A1AA',
      accent: '#E11D48', // laser rose accent
      background: '#09090B', // pitch black
      backgroundGradient: 'radial-gradient(circle at 50% 50%, #18181B 0%, #09090B 90%)',
      surface: 'rgba(24, 24, 27, 0.94)',
      surfaceBorder: 'rgba(255, 255, 255, 0.22)',
      text: '#FAFAFA',
      textMuted: '#A1A1AA',
      highlight: 'rgba(225, 29, 72, 0.35)',
    },
    backgroundTreatment: {
      type: 'solid',
      description: 'Stark pitch-black high contrast background',
    },
    typographyDirection: 'bold',
    compositionLanguage: 'asymmetric',
    shapeLanguage: 'geometric',
    lightingAtmosphere: 'clean-flat',
  },

  // E. Vibrant Creative
  vibrant_creative: {
    themeName: 'Vibrant Creative',
    palette: {
      primary: '#8B5CF6', // electric violet
      secondary: '#6366F1',
      accent: '#EC4899', // hot magenta
      background: '#0B0717', // deep night violet
      backgroundGradient: 'radial-gradient(ellipse at 70% 30%, #2E1065 0%, #0B0717 85%)',
      surface: 'rgba(30, 20, 55, 0.92)',
      surfaceBorder: 'rgba(139, 92, 246, 0.40)',
      text: '#FAF5FF',
      textMuted: '#DDD6FE',
      highlight: 'rgba(236, 72, 153, 0.35)',
    },
    backgroundTreatment: {
      type: 'mesh',
      description: 'Ambient violet-to-magenta mesh gradient blooms',
    },
    typographyDirection: 'expressive',
    compositionLanguage: 'immersive',
    shapeLanguage: 'layered-depth',
    lightingAtmosphere: 'subtle-glow',
  },

  // F. Premium Product Showcase
  premium_product: {
    themeName: 'Premium Product Showcase',
    palette: {
      primary: '#38BDF8', // sky cyan
      secondary: '#0284C7',
      accent: '#818CF8', // indigo lavender
      background: '#0F172A', // deep slate obsidian
      backgroundGradient: 'radial-gradient(ellipse at 50% 20%, #1E293B 0%, #0A0F1D 90%)',
      surface: 'rgba(30, 41, 59, 0.92)',
      surfaceBorder: 'rgba(56, 189, 248, 0.32)',
      text: '#F8FAFC',
      textMuted: '#94A3B8',
      highlight: 'rgba(56, 189, 248, 0.25)',
    },
    backgroundTreatment: {
      type: 'layered',
      description: 'Frosted glassmorphism layered depth atmosphere',
    },
    typographyDirection: 'minimal',
    compositionLanguage: 'split-screen',
    shapeLanguage: 'circles',
    lightingAtmosphere: 'soft-ambient',
  },

  // G. Data Visualization
  data_visualization: {
    themeName: 'Data Visualization',
    palette: {
      primary: '#10B981', // emerald data
      secondary: '#059669',
      accent: '#06B6D4', // cyan metric
      background: '#03100D', // deep dark evergreen
      backgroundGradient: 'radial-gradient(circle at 40% 30%, #064E3B 0%, #020C0A 85%)',
      surface: 'rgba(6, 78, 59, 0.70)',
      surfaceBorder: 'rgba(16, 185, 129, 0.38)',
      text: '#ECFDF5',
      textMuted: '#A7F3D0',
      highlight: 'rgba(16, 185, 129, 0.35)',
    },
    backgroundTreatment: {
      type: 'grid',
      description: 'Matrix telemetry data grid with emerald accents',
    },
    typographyDirection: 'technical',
    compositionLanguage: 'modular',
    shapeLanguage: 'diagrammatic',
    lightingAtmosphere: 'high-contrast',
  },
};

export class AISceneAuthorService {
  /**
   * Main authoring pipeline:
   * User Brief → Establish Art Direction → AI Generation (LLM / Fallback) → Collision Resolver → Native Document → Deterministic HTML/CSS/JS Source → Ready
   */
  public async authorScene(request: AIAuthorSceneRequest): Promise<AIAuthorSceneResponse> {
    const isArabic = request.language === 'ar' || (!request.language && /[\u0600-\u06FF]/.test(request.prompt));
    const duration = Math.min(90, Math.max(2, request.duration || 10.0));
    const aspectRatio = request.aspectRatio || '16:9';
    const width = aspectRatio === '9:16' ? 1080 : aspectRatio === '1:1' ? 1080 : 1920;
    const height = aspectRatio === '9:16' ? 1920 : aspectRatio === '1:1' ? 1080 : 1080;

    // 1. Establish the Art Direction (visual identity) based on user prompt, custom colors, or reference style
    const establishedArtDirection = this.determineArtDirection(
      request.prompt,
      request.referenceStyle,
      request.primaryColor,
      request.accentColor
    );

    let spec: any = null;
    let providerUsed: 'deepseek-chat' | 'semantic_creative_synthesis' = 'semantic_creative_synthesis';
    let providerNote: string | undefined = undefined;

    // 2. Attempt LLM generation through LLMProviderFactory
    try {
      const provider = LLMProviderFactory.getProvider();
      const systemPrompt = this.buildSystemPrompt(width, height, duration, isArabic, establishedArtDirection, request.assets);
      const userPrompt = `Creative Brief: "${request.prompt}"\nTarget Duration: ${duration}s\nAspect Ratio: ${aspectRatio}\nLanguage: ${isArabic ? 'Arabic (ar)' : 'English (en)'}\nArt Direction Theme: ${establishedArtDirection.themeName}\nPalette: Primary ${establishedArtDirection.palette.primary}, Accent ${establishedArtDirection.palette.accent}, Background ${establishedArtDirection.palette.background}`;

      const messages: LLMMessage[] = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ];

      const rawJson = await provider.generateCompletion(messages, true);
      const parsed = JSON.parse(rawJson);
      if (parsed && Array.isArray(parsed.elements) && parsed.elements.length > 0) {
        spec = parsed;
        providerUsed = 'deepseek-chat';
        providerNote = 'Generated via DeepSeek Chat LLM';
      }
    } catch (llmErr: any) {
      providerUsed = 'semantic_creative_synthesis';
      providerNote = llmErr?.message || 'Generated via high-fidelity local semantic motion synthesis';
      console.warn('[AISceneAuthorService] LLM provider note:', providerNote);
    }

    // 3. If LLM was unavailable or returned empty, generate using the Semantic Creative Synthesis Engine
    if (!spec) {
      spec = this.synthesizeCreativeSceneSpec(request.prompt, duration, width, height, isArabic, establishedArtDirection, request.assets);
      providerUsed = 'semantic_creative_synthesis';
      providerNote = 'Generated via semantic creative motion synthesis engine (deterministic artistic fallback)';
    }

    // Ensure artDirection is attached to spec
    const effectiveArtDirection: MotionArtDirection = spec.artDirection || establishedArtDirection;

    // 4. Assemble raw MotionElements with normalized timing
    const sceneId = `ai_scene_${uuidv4().substring(0, 8)}`;
    const authoredDur = typeof spec.duration === 'number' && spec.duration > 0 ? spec.duration : duration;
    const timeScale = authoredDur > 0 && Math.abs(authoredDur - duration) > 0.5 ? (duration / authoredDur) : 1;

    const rawElements: MotionElement[] = (spec.elements || []).map((rawEl: any, idx: number) => {
      const elId = rawEl.id ? String(rawEl.id).trim() : `element_${idx + 1}`;
      let elStart = typeof rawEl.startTime === 'number' ? rawEl.startTime * timeScale : idx * 0.4;
      let elDur = typeof rawEl.duration === 'number' ? rawEl.duration * timeScale : (duration - elStart);

      elStart = Math.max(0, Math.min(duration - 0.2, elStart));
      elDur = Math.max(0.2, Math.min(duration - elStart, elDur));

      // Scale all internal animation timestamps and durations proportionally
      let transformAnimation = rawEl.transformAnimation;
      if (transformAnimation && typeof transformAnimation === 'object') {
        transformAnimation = {
          ...transformAnimation,
          startTime: typeof transformAnimation.startTime === 'number' ? transformAnimation.startTime * timeScale : 0,
          duration: typeof transformAnimation.duration === 'number' ? transformAnimation.duration * timeScale : elDur,
        };
      }

      let animations = rawEl.animations;
      if (Array.isArray(animations)) {
        animations = animations.map((anim: any) => ({
          ...anim,
          startTime: typeof anim.startTime === 'number' ? anim.startTime * timeScale : 0,
          duration: typeof anim.duration === 'number' ? anim.duration * timeScale : elDur,
        }));
      }

      let animation = rawEl.animation;
      if (animation && typeof animation === 'object') {
        animation = {
          ...animation,
          ...(animation.entrance ? {
            entrance: {
              ...animation.entrance,
              startTime: typeof animation.entrance.startTime === 'number' ? animation.entrance.startTime * timeScale : 0,
              duration: typeof animation.entrance.duration === 'number' ? animation.entrance.duration * timeScale : 0.5,
            }
          } : {}),
          ...(animation.exit ? {
            exit: {
              ...animation.exit,
              startTime: typeof animation.exit.startTime === 'number' ? animation.exit.startTime * timeScale : Math.max(0, elDur - 0.5),
              duration: typeof animation.exit.duration === 'number' ? animation.exit.duration * timeScale : 0.5,
            }
          } : {}),
          ...(animation.continuous ? {
            continuous: {
              ...animation.continuous,
              duration: typeof animation.continuous.duration === 'number' ? animation.continuous.duration * timeScale : elDur,
            }
          } : {}),
        };
      }

      let keyframes = rawEl.keyframes;
      if (Array.isArray(keyframes)) {
        keyframes = keyframes.map((kf: any) => ({
          ...kf,
          time: typeof kf.time === 'number' ? kf.time * timeScale : kf.time,
        }));
      }

      let transition = rawEl.transition;
      if (transition && typeof transition === 'object') {
        transition = {
          ...transition,
          inDuration: typeof transition.inDuration === 'number' ? transition.inDuration * timeScale : transition.inDuration,
          outDuration: typeof transition.outDuration === 'number' ? transition.outDuration * timeScale : transition.outDuration,
        };
      }

      return {
        ...rawEl,
        id: elId,
        coordinateSpace: 'px',
        x: typeof rawEl.x === 'number' ? Math.round(rawEl.x) : 100,
        y: typeof rawEl.y === 'number' ? Math.round(rawEl.y) : 100,
        width: typeof rawEl.width === 'number' ? Math.round(rawEl.width) : 400,
        height: typeof rawEl.height === 'number' ? Math.round(rawEl.height) : 200,
        zIndex: typeof rawEl.zIndex === 'number' ? rawEl.zIndex : idx + 1,
        startTime: elStart,
        duration: elDur,
        ...(transformAnimation ? { transformAnimation } : {}),
        ...(animations ? { animations } : {}),
        ...(animation ? { animation } : {}),
        ...(keyframes ? { keyframes } : {}),
        ...(transition ? { transition } : {}),
      };
    });

    // 5. Spatial Layout Overlap & Collision Resolver Pass
    const elements: MotionElement[] = this.preventElementCollisions(rawElements, width, height, duration);

    // 5b. Metric Sanitization, Deduplication & Motion Continuity Pass (Phase 7E Parity)
    this.sanitizeMetricsAndEnsureMotionContinuity(elements, duration, isArabic);

    const baseline: MotionGraphicsBaseline = {
      elements: JSON.parse(JSON.stringify(elements)),
      backgroundColor: spec.background?.backgroundColor || effectiveArtDirection.palette.background,
      backgroundGradient: spec.background?.backgroundGradient || effectiveArtDirection.palette.backgroundGradient,
      backgroundMediaUrl: spec.background?.backgroundMediaUrl,
      backgroundType: spec.background?.type || 'gradient',
      backgroundAnimation: spec.background?.backgroundAnimation || 'subtle-zoom',
      backgroundMediaFit: 'cover',
      duration,
    };

    const nativeDoc: MotionGraphicsDocument = {
      version: '1.0',
      id: sceneId,
      name: spec.sceneName || (isArabic ? 'مشهد موشن جرافيك مولّد بالذكاء الاصطناعي' : 'AI-Authored Motion Scene'),
      description: spec.designConcept || request.prompt,
      aspectRatio,
      width,
      height,
      duration,
      fps: 30,
      backgroundColor: baseline.backgroundColor,
      backgroundGradient: baseline.backgroundGradient,
      backgroundMediaUrl: baseline.backgroundMediaUrl,
      backgroundType: baseline.backgroundType,
      backgroundAnimation: baseline.backgroundAnimation,
      backgroundMediaFit: baseline.backgroundMediaFit,
      artDirection: effectiveArtDirection,
      styleTokens: spec.styleTokens || {
        primaryColor: effectiveArtDirection.palette.primary,
        accentColor: effectiveArtDirection.palette.accent,
        backgroundColor: effectiveArtDirection.palette.background,
        textColor: effectiveArtDirection.palette.text,
        fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif',
      },
      layoutId: spec.compositionLayout || 'custom',
      elements,
      baseline,
    };

    // 6. Compile into deterministic HTML, CSS, and JavaScript
    const compiled = compileMotionGraphicsDocument(nativeDoc);

    nativeDoc.compiledHtml = compiled.fullDocument;
    nativeDoc.compiledCss = compiled.css;
    nativeDoc.compiledJs = compiled.js;

    // 7. Capability declarations and validation
    const capabilitiesUsed: CodeAuthoredCapability[] = this.deriveCapabilities(elements, spec);
    const sourceBundle = {
      html: compiled.html,
      css: compiled.css,
      js: compiled.js,
      fullDocument: compiled.fullDocument,
    };

    const validation = CodeAuthoredSceneValidator.validate(sourceBundle, duration, elements.length, {
      maxDuration: 90,
      maxElements: 80,
    });

    const contract: CodeAuthoredSceneContract = {
      schemaVersion: '1.0',
      sceneId,
      name: nativeDoc.name,
      prompt: request.prompt,
      language: isArabic ? 'ar' : 'en',
      width,
      height,
      fps: 30,
      duration,
      aspectRatio: aspectRatio as any,
      capabilities: capabilitiesUsed,
      source: sourceBundle,
      elements,
      runtimeInterface: {
        durationProperty: 'window.DURATION',
        renderFrameMethod: 'window.renderFrame(timeSeconds)',
        readyProperty: 'window.__ready',
        seekFrameMethod: 'window.__SEEK_FRAME(timeSeconds)',
      },
      validation,
      nativeDocument: nativeDoc,
    };

    return {
      success: true,
      contract,
      document: nativeDoc,
      artDirection: effectiveArtDirection,
      designConcept: spec.designConcept || `تصميم موشن جرافيك بهوية بصرية: ${effectiveArtDirection.themeName}`,
      capabilitiesUsed,
      elementCount: elements.length,
      unsupportedEffectsReported: [],
      html: compiled.html,
      css: compiled.css,
      js: compiled.js,
      fullDocument: compiled.fullDocument,
      providerUsed,
      providerNote,
    };
  }

  /**
   * Evaluates the brief and user inputs to determine a distinctive visual art direction.
   * Eliminates the hardcoded blue default.
   */
  public determineArtDirection(
    prompt: string,
    referenceStyle?: string,
    primaryColor?: string,
    accentColor?: string
  ): MotionArtDirection {
    const p = (prompt + ' ' + (referenceStyle || '')).toLowerCase();

    // If explicit custom brand colors were provided (e.g. from an existing project or user preference),
    // build a coherent art direction honoring those colors
    if (primaryColor && accentColor) {
      return {
        themeName: 'Custom Brand Identity',
        palette: {
          primary: primaryColor,
          secondary: primaryColor,
          accent: accentColor,
          background: '#0B0F17',
          backgroundGradient: `radial-gradient(ellipse at 50% 25%, ${primaryColor}22 0%, #07090E 80%)`,
          surface: 'rgba(15, 23, 42, 0.90)',
          surfaceBorder: `${accentColor}44`,
          text: '#FFFFFF',
          textMuted: '#94A3B8',
          highlight: `${accentColor}35`,
        },
        backgroundTreatment: {
          type: 'gradient',
          description: 'Custom brand radial glow',
        },
        typographyDirection: 'minimal',
        compositionLanguage: 'centered',
        shapeLanguage: 'geometric',
        lightingAtmosphere: 'subtle-glow',
      };
    }

    // 1. Cinematic Warm (Documentary, History, Warmth, Amber, Gold, Storytelling)
    if (
      p.includes('cinematic') ||
      p.includes('warm') ||
      p.includes('amber') ||
      p.includes('gold') ||
      p.includes('history') ||
      p.includes('documentary') ||
      p.includes('story') ||
      p.includes('سينمائي') ||
      p.includes('دافئ') ||
      p.includes('ذهبي') ||
      p.includes('وثائقي') ||
      p.includes('تاريخ') ||
      p.includes('قصة')
    ) {
      return ART_DIRECTIONS.cinematic_warm;
    }

    // 2. Editorial Minimal (Minimalist, Newspaper, Magazine, Clean, White, Architecture, Finance)
    if (
      p.includes('editorial') ||
      p.includes('minimal') ||
      p.includes('clean') ||
      p.includes('white') ||
      p.includes('cream') ||
      p.includes('magazine') ||
      p.includes('finance') ||
      p.includes('architecture') ||
      p.includes('تحريري') ||
      p.includes('بسيط') ||
      p.includes('مينيمال') ||
      p.includes('أبيض') ||
      p.includes('صحفي') ||
      p.includes('مالي') ||
      p.includes('معماري')
    ) {
      return ART_DIRECTIONS.editorial_minimal;
    }

    // 3. Bold Monochrome (High-contrast, Black & White, Stark, Brutalist, Big Impact)
    if (
      p.includes('monochrome') ||
      p.includes('black and white') ||
      p.includes('stark') ||
      p.includes('brutalist') ||
      p.includes('أبيض وأسود') ||
      p.includes('مونوكروم') ||
      p.includes('جريء')
    ) {
      return ART_DIRECTIONS.bold_monochrome;
    }

    // 4. Vibrant Creative (Design Studio, Showreel, Portfolio, Purple/Pink, Neon)
    if (
      p.includes('creative') ||
      p.includes('agency') ||
      p.includes('showreel') ||
      p.includes('portfolio') ||
      p.includes('vibrant') ||
      p.includes('neon') ||
      p.includes('purple') ||
      p.includes('violet') ||
      p.includes('إبداعي') ||
      p.includes('وكالة') ||
      p.includes('استعراض') ||
      p.includes('أعمال') ||
      p.includes('أرجواني') ||
      p.includes('نيون')
    ) {
      return ART_DIRECTIONS.vibrant_creative;
    }

    // 5. Data Visualization (Metrics, Analytics, Charts, Growth, KPIs, Statistics)
    if (
      p.includes('data') ||
      p.includes('metric') ||
      p.includes('analytics') ||
      p.includes('growth') ||
      p.includes('chart') ||
      p.includes('graph') ||
      p.includes('kpi') ||
      p.includes('بيانات') ||
      p.includes('إحصائيات') ||
      p.includes('أرقام') ||
      p.includes('نمو') ||
      p.includes('مؤشرات') ||
      p.includes('رسم بياني')
    ) {
      return ART_DIRECTIONS.data_visualization;
    }

    // 6. Premium Product Showcase (App, SaaS, Browser, Mobile, Split Screen Demo)
    if (
      p.includes('product') ||
      p.includes('saas') ||
      p.includes('app') ||
      p.includes('software') ||
      p.includes('browser') ||
      p.includes('mobile') ||
      p.includes('split') ||
      p.includes('منتج') ||
      p.includes('تطبيق') ||
      p.includes('برنامج') ||
      p.includes('شاشة منقسمة') ||
      p.includes('متصفح')
    ) {
      return ART_DIRECTIONS.premium_product;
    }

    // 7. Dark Teal Technical (AI, Algorithms, Neural, Tech, Cyber, Cloud)
    return ART_DIRECTIONS.dark_teal_technical;
  }

  /**
   * Builds the comprehensive LLM prompt defining the art-direction requirements, capabilities, and schema.
   */
  private buildSystemPrompt(
    w: number,
    h: number,
    dur: number,
    isArabic: boolean,
    artDir: MotionArtDirection,
    assets?: Array<{ url: string; name?: string; type?: string }>
  ): string {
    const assetsList = assets && assets.length > 0
      ? assets.map((a) => `- ${a.name || 'User Asset'}: ${a.url}`).join('\n')
      : 'No explicit media assets provided. Use code-authored shapes, cards, diagrams, badges, and counters.';
    const safe = computeAspectSafeZones(w, h);
    const floors = computeReadableTypeFloors(w, h);
    const sharedDoctrine = buildDemoProductionDoctrine({
      width: w,
      height: h,
      aspectRatio: safe.aspectRatio,
      includeClassicCardMode: true,
    });

    return `You are Muejam Studio's AI Motion Design Director and Code Author.
Your mission is to establish a GENUINE, SCENE-SPECIFIC visual art direction and motion graphics specification in JSON format based on the user's creative brief.

${sharedDoctrine}

CORE ART DIRECTION MANDATE:
- Do NOT use the same generic dark blue palette. Every scene must have an intentional visual identity.
- Target Art Direction: "${artDir.themeName}"
  * Primary Accent: ${artDir.palette.primary}
  * Secondary: ${artDir.palette.secondary}
  * Luminous Accent: ${artDir.palette.accent}
  * Background: ${artDir.palette.background}
  * Surface Container: ${artDir.palette.surface}
  * Typography Direction: ${artDir.typographyDirection}
  * Composition Language: ${artDir.compositionLanguage}
  * Shape Language: ${artDir.shapeLanguage}
  * Lighting & Atmosphere: ${artDir.lightingAtmosphere}

STRICT INVARIANTS:
1. Coordinates are design-space pixels: 0..${w} on X, 0..${h} on Y (keep headlines >= ${floors.headlineMinPx}px and labels >= ${floors.labelMinPx}px inside safe margins ${safe.leftMarginPercent}..${100 - safe.rightMarginPercent}%). Total duration: ${dur} seconds.
2. Every element must have a unique stable "id".
3. Typography for ${isArabic ? 'Arabic must have direction: "rtl", textAlign: "right" (or "center")' : 'English must have direction: "ltr"'}.
4. Use keyword highlighting ("highlightWords": ["word1", "word2"], "highlightColor": "${artDir.palette.highlight}") on core concepts.
5. Available uploaded assets:
${assetsList}
If you use an asset, reference its actual URL in mediaUrl or content.

TRUTH IN CONTENT & FACTUAL INTEGRITY (CRITICAL):
- NEVER invent factual business claims, growth percentages (e.g. '300% growth'), market expansion numbers (e.g. '5 markets'), funding rounds ('Series A'), revenue figures, or customer statistics unless they are explicitly provided in the user brief.
- When the user brief lacks statistics, use qualitative storytelling, narrative pillars, company vision, or clearly marked conceptual milestones (e.g. 'الرؤية والريادة', 'التميز والجودة', 'شراكات استراتيجية').

LABELED METRICS & NUMBERS MANDATE:
- Every metric, statistic, or counter MUST have an explicit, visible descriptive label (via 'counterSuffix', 'counterPrefix', or an adjacent label text element) explaining what the number represents.
- NEVER output a bare unadorned number like "100" without context.
- NEVER place two identical or unlabeled numbers side by side.

MOTION CONTINUITY & PACING (Full Scene Lifecycle):
- Motion must NOT stop prematurely (e.g., stopping all movement at 3.0s or 3.5s in a 5-second scene).
- Maintain kinetic life and intentional visual motion across the ENTIRE duration:
  * Background: "backgroundAnimation": "subtle-zoom" for constant slow camera push.
  * Visual elements: Primary showcase cards or images must maintain subtle floating or slow pan-zoom ("continuous": { "type": "float", "intensity": 3 } or "panZoom": { "startScale": 1.0, "endScale": 1.04 }).
  * Staggered Entrances: Space element entrances smoothly across the first 65% of scene duration.
  * Outro / Ending Resolution: Provide a cohesive closing state or ending milestone in the final 1.0s to complete the narrative arc.

SPATIAL & TEMPORAL SAFETY RULES:
- Never assign overlapping Y coordinates to simultaneously visible text or card elements.
- Container cards should be pure surfaces (no text inside the card itself) if child text elements are placed on top of them.
- All element start times must be between 0 and ${Math.max(0, dur - 0.5)}s.
- Element "duration" is the total visibility lifespan on screen (so for elements that stay in the final composition, set "duration": ${dur} - startTime so startTime + duration === ${dur}). Do NOT confuse element "duration" with entrance animation "duration".

JSON RESPONSE SCHEMA (Return ONLY valid JSON):
{
  "sceneName": "Descriptive Scene Name",
  "designConcept": "A short 1-2 sentence explanation of the design concept and motion choreography.",
  "compositionLayout": "${artDir.compositionLanguage}",
  "artDirection": {
    "themeName": "${artDir.themeName}",
    "palette": {
      "primary": "${artDir.palette.primary}",
      "secondary": "${artDir.palette.secondary}",
      "accent": "${artDir.palette.accent}",
      "background": "${artDir.palette.background}",
      "backgroundGradient": "${artDir.palette.backgroundGradient || ''}",
      "surface": "${artDir.palette.surface}",
      "surfaceBorder": "${artDir.palette.surfaceBorder}",
      "text": "${artDir.palette.text}",
      "textMuted": "${artDir.palette.textMuted}",
      "highlight": "${artDir.palette.highlight}"
    },
    "typographyDirection": "${artDir.typographyDirection}",
    "compositionLanguage": "${artDir.compositionLanguage}",
    "shapeLanguage": "${artDir.shapeLanguage}",
    "lightingAtmosphere": "${artDir.lightingAtmosphere}"
  },
  "background": {
    "type": "gradient",
    "backgroundColor": "${artDir.palette.background}",
    "backgroundGradient": "${artDir.palette.backgroundGradient || ''}",
    "backgroundAnimation": "subtle-zoom"
  },
  "styleTokens": {
    "primaryColor": "${artDir.palette.primary}",
    "accentColor": "${artDir.palette.accent}",
    "backgroundColor": "${artDir.palette.background}",
    "textColor": "${artDir.palette.text}",
    "fontFamily": "${isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif'}"
  },
  "elements": [
    {
      "id": "string",
      "name": "string",
      "type": "text | card | shape | image | counter | progress_bar | badge | divider",
      "groupId": "background | typography | diagram | media | transitions",
      "x": number,
      "y": number,
      "width": number,
      "height": number,
      "zIndex": number,
      "startTime": number,
      "duration": number,
      "text": "string (for text/badge)",
      "content": "string",
      "fontSize": number,
      "fontWeight": "400 | 600 | 700 | 800 | 900",
      "textColor": "${artDir.palette.text}",
      "textAlign": "left | center | right",
      "direction": "${isArabic ? 'rtl' : 'ltr'}",
      "highlightWords": ["string"],
      "highlightColor": "${artDir.palette.highlight}",
      "backgroundColor": "${artDir.palette.surface}",
      "borderColor": "${artDir.palette.surfaceBorder}",
      "borderWidth": number,
      "borderRadius": number,
      "boxShadow": "string",
      "animations": [
        {
          "id": "anim_1",
          "type": "entrance",
          "preset": "fade_in | slide_in_up | scale_up | pop_in | ...",
          "startTime": number,
          "duration": number,
          "easing": "easeOutCubic | easeInOutQuad | easeOutBack"
        }
      ]
    }
  ]
}`;
  }

  /**
   * Semantic Creative Synthesis Engine:
   * Generates bespoke visual layouts for 7 distinct art directions with zero hardcoded blue defaults.
   */
  private synthesizeCreativeSceneSpec(
    prompt: string,
    duration: number,
    w: number,
    h: number,
    isArabic: boolean,
    artDir: MotionArtDirection,
    assets?: Array<{ url: string; name?: string }>
  ): any {
    const mediaAssetUrl = assets && assets.length > 0 ? assets[0].url : '/feature.png';
    const isVertical = h > w;
    const D = duration;
    const pal = artDir.palette;

    // Proportional dynamic timing ratios (Phase 7E Motion Continuity)
    const tBadge = 0.15;
    const tHeadline = Math.min(0.6, D * 0.12);
    const tBody = Math.min(1.2, D * 0.24);
    const tSecondary = Math.min(2.0, D * 0.44);
    const tClimax = Math.min(2.8, D * 0.58);
    const tOutro = Math.min(3.3, D * 0.66);
    const tCounter = tOutro;
    const animDur = Math.max(0.4, Math.min(0.8, D * 0.12));

    // =========================================================================
    // 1. CINEMATIC WARM (Dramatic lighting, amber gold, asymmetric layout)
    // =========================================================================
    if (artDir.themeName === 'Cinematic Warm') {
      const elements: any[] = [
        // Warm Spotlight Platform with subtle continuous breathing
        {
          id: 'warm-ambient-spotlight',
          name: isArabic ? 'إضاءة سينمائية دافئة' : 'Warm Ambient Spotlight',
          type: 'card',
          groupId: 'background',
          x: Math.round(w * 0.20),
          y: -50,
          width: Math.round(w * 0.60),
          height: Math.round(h * 0.55),
          zIndex: 1,
          startTime: 0,
          duration: D,
          backgroundColor: 'radial-gradient(ellipse at 50% 0%, rgba(245, 158, 11, 0.22) 0%, rgba(12, 10, 9, 0) 75%)',
          borderRadius: 999,
          animations: [{ id: 'a_bg_glow', type: 'continuous', preset: 'glow_pulse', startTime: 0, duration: D, easing: 'easeInOutQuad', params: { intensity: 1.08 } }],
        },
        // Documentary Badge
        {
          id: 'cinematic-category-badge',
          name: isArabic ? 'شارة التصنيف السينمائي' : 'Documentary Category Badge',
          type: 'badge',
          groupId: 'typography',
          x: Math.round((w - 280) / 2),
          y: Math.round(h * 0.06),
          width: 280,
          height: 42,
          zIndex: 10,
          startTime: tBadge,
          duration: D - tBadge,
          text: isArabic ? '✦ وثائقي وسينمائي خاص' : '✦ Cinematic Special',
          content: isArabic ? '✦ وثائقي وسينمائي خاص' : '✦ Cinematic Special',
          fontSize: 15,
          fontWeight: '700',
          textColor: pal.primary,
          backgroundColor: 'rgba(245, 158, 11, 0.15)',
          borderColor: pal.surfaceBorder,
          borderWidth: 1.5,
          borderRadius: 999,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a0', type: 'entrance', preset: 'badge_drop', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
        },
        // Bold Asymmetric Headline with Entrance and Subtle Kinetic Life
        {
          id: 'cinematic-main-headline',
          name: isArabic ? 'العنوان السينمائي الرئيسي' : 'Cinematic Master Headline',
          type: 'text',
          groupId: 'typography',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.14),
          width: Math.round(w * 0.84),
          height: 85,
          zIndex: 12,
          startTime: tHeadline,
          duration: D - tHeadline,
          text: isArabic ? 'لحظات استثنائية تصنع الفارق التاريخي' : 'Moments That Define the Arc of History',
          content: isArabic ? 'لحظات استثنائية تصنع الفارق التاريخي' : 'Moments That Define the Arc of History',
          fontSize: isVertical ? 30 : 42,
          fontWeight: '900',
          textColor: pal.text,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          highlightWords: isArabic ? ['لحظات استثنائية', 'الفارق التاريخي'] : ['Moments', 'History'],
          highlightColor: pal.highlight,
          animations: [
            { id: 'a1', type: 'entrance', preset: 'fade_in', startTime: 0, duration: animDur, easing: 'easeOutCubic' },
            { id: 'a1_pulse', type: 'continuous', preset: 'pulse', startTime: 0, duration: D, easing: 'easeInOutQuad', params: { intensity: 1.015 } },
          ],
        },
        // Primary Editorial Showcase Frame with Continuous Slow Push-in & Float
        {
          id: 'cinematic-focal-frame',
          name: isArabic ? 'إطار المشهد المحوري' : 'Focal Cinema Frame',
          type: 'card',
          groupId: 'media',
          x: Math.round(w * 0.10),
          y: Math.round(h * 0.28),
          width: Math.round(w * 0.80),
          height: Math.round(h * 0.44),
          zIndex: 5,
          startTime: tBody,
          duration: D - tBody,
          backgroundColor: pal.surface,
          borderColor: pal.surfaceBorder,
          borderWidth: 1.5,
          borderRadius: 24,
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.8)',
          content: mediaAssetUrl,
          mediaUrl: mediaAssetUrl,
          mediaFit: 'cover',
          panZoom: { startScale: 1.0, endScale: 1.05 },
          animations: [
            { id: 'a_cin_frame', type: 'entrance', preset: 'scale_up', startTime: 0, duration: animDur * 1.2, easing: 'easeOutBack' },
            { id: 'a_cin_float', type: 'continuous', preset: 'float', startTime: 0, duration: D, easing: 'easeInOutQuad', params: { intensity: 3 } },
          ],
        },
        // Warm Outro Narrative Milestone: Graceful Entry & Glowing Presence in Final Composition
        {
          id: 'cinematic-stat-callout',
          name: isArabic ? 'شارة التميز والريادة' : 'Historical Milestone Callout',
          type: 'badge',
          groupId: 'typography',
          x: Math.round((w - 440) / 2),
          y: Math.round(h * 0.77),
          width: 440,
          height: 60,
          zIndex: 14,
          startTime: tOutro,
          duration: D - tOutro,
          text: isArabic ? '✦ معيار التميز والريادة التاريخية ✦' : '✦ The Standard of Historical Excellence ✦',
          content: isArabic ? '✦ معيار التميز والريادة التاريخية ✦' : '✦ The Standard of Historical Excellence ✦',
          fontSize: 18,
          fontWeight: '800',
          textColor: pal.accent,
          backgroundColor: 'rgba(28, 25, 23, 0.90)',
          borderColor: pal.surfaceBorder,
          borderWidth: 1.5,
          borderRadius: 999,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [
            { id: 'a_stat', type: 'entrance', preset: 'pop_in', startTime: 0, duration: 0.6, easing: 'easeOutBack' },
            { id: 'a_stat_float', type: 'continuous', preset: 'float', startTime: 0, duration: D, easing: 'easeInOutQuad', params: { intensity: 2 } },
          ],
        },
      ];

      return {
        sceneName: isArabic ? 'مشهد سينمائي دافئ' : 'Cinematic Warm Scene',
        designConcept: isArabic
          ? 'تكوين سينمائي بألوان دافئة (عنبر، برتقالي، كربون)، وإضاءة موجهة درامية وتباين عالٍ.'
          : 'Dramatic cinematic composition with warm amber, deep charcoal obsidian, and strong contrast.',
        compositionLayout: 'editorial_showcase',
        artDirection: artDir,
        background: {
          type: 'gradient',
          backgroundColor: pal.background,
          backgroundGradient: pal.backgroundGradient,
          backgroundAnimation: 'subtle-zoom',
        },
        styleTokens: {
          primaryColor: pal.primary,
          accentColor: pal.accent,
          backgroundColor: pal.background,
          textColor: pal.text,
          fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif',
        },
        elements,
      };
    }

    // =========================================================================
    // 2. EDITORIAL MINIMAL (High-key off-white, crimson accent, ample whitespace)
    // =========================================================================
    if (artDir.themeName === 'Editorial Minimal') {
      const elements: any[] = [
        // Top Thin Red Editorial Rule
        {
          id: 'editorial-rule-top',
          name: isArabic ? 'خط تحريري قرمزي' : 'Editorial Red Line',
          type: 'divider',
          groupId: 'transitions',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.08),
          width: Math.round(w * 0.84),
          height: 3,
          zIndex: 8,
          startTime: tBadge,
          duration: D - tBadge,
          backgroundColor: pal.accent,
          animations: [{ id: 'a_ed_line', type: 'entrance', preset: 'slide_in_left', startTime: 0, duration: animDur, easing: 'easeOutCubic' }],
        },
        // Bold Asymmetric Headline
        {
          id: 'editorial-statement-title',
          name: isArabic ? 'عنوان التقرير التحريري' : 'Editorial Statement Headline',
          type: 'text',
          groupId: 'typography',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.12),
          width: Math.round(w * 0.84),
          height: 100,
          zIndex: 12,
          startTime: tHeadline,
          duration: D - tHeadline,
          text: isArabic ? 'التحول الرقمي وإعادة رسم ملامح المستقبل' : 'The Definitive Shift in Modern Architecture',
          content: isArabic ? 'التحول الرقمي وإعادة رسم ملامح المستقبل' : 'The Definitive Shift in Modern Architecture',
          fontSize: isVertical ? 32 : 46,
          fontWeight: '900',
          textColor: pal.primary,
          textAlign: isArabic ? 'right' : 'left',
          direction: isArabic ? 'rtl' : 'ltr',
          highlightWords: isArabic ? ['التحول الرقمي', 'المستقبل'] : ['Definitive', 'Architecture'],
          highlightColor: pal.highlight,
          animations: [{ id: 'a_ed_title', type: 'entrance', preset: 'slide_in_down', startTime: 0, duration: animDur, easing: 'easeOutCubic' }],
        },
        // Editorial Subtitle
        {
          id: 'editorial-subtitle-narration',
          name: isArabic ? 'الشرح التحليلي للتقرير' : 'Editorial Analysis Body',
          type: 'text',
          groupId: 'typography',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.26),
          width: Math.round(w * 0.84),
          height: 60,
          zIndex: 10,
          startTime: tBody,
          duration: D - tBody,
          text: isArabic ? 'قراءة تحليلية استراتيجية تسلط الضوء على الفرص غير المسبوقة في الأسواق.' : 'A strategic analysis highlighting unparalleled efficiency and scale across global markets.',
          content: isArabic ? 'قراءة تحليلية استراتيجية تسلط الضوء على الفرص غير المسبوقة في الأسواق.' : 'A strategic analysis highlighting unparalleled efficiency and scale across global markets.',
          fontSize: 22,
          fontWeight: '600',
          textColor: pal.textMuted,
          textAlign: isArabic ? 'right' : 'left',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a_ed_sub', type: 'entrance', preset: 'fade_in', startTime: 0, duration: animDur, easing: 'easeInOut' }],
        },
        // Dual Statistics Blocks (Side-by-Side)
        {
          id: 'editorial-stat-block-1',
          name: isArabic ? 'رقم الإحصائية الأولى' : 'Key Stat 1',
          type: 'counter',
          groupId: 'typography',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.44),
          width: Math.round(w * 0.38),
          height: 140,
          zIndex: 12,
          startTime: tSecondary,
          duration: D - tSecondary,
          counterStart: 0,
          counterEnd: 84.5,
          counterPrefix: '',
          counterSuffix: '%',
          counterDecimals: 1,
          text: '84.5%',
          content: '84.5%',
          fontSize: 54,
          fontWeight: '900',
          textColor: pal.accent,
          backgroundColor: 'rgba(255, 255, 255, 0.8)',
          borderColor: pal.surfaceBorder,
          borderWidth: 1,
          borderRadius: 16,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a_ed_c1', type: 'entrance', preset: 'count_up', startTime: 0, duration: 1.2, easing: 'easeOutCubic' }],
        },
        {
          id: 'editorial-stat-block-2',
          name: isArabic ? 'رقم الإحصائية الثانية' : 'Key Stat 2',
          type: 'counter',
          groupId: 'typography',
          x: Math.round(w * 0.54),
          y: Math.round(h * 0.44),
          width: Math.round(w * 0.38),
          height: 140,
          zIndex: 12,
          startTime: tClimax,
          duration: D - tClimax,
          counterStart: 0,
          counterEnd: 12,
          counterPrefix: '×',
          counterSuffix: isArabic ? ' تسارع' : ' Speed',
          text: '×12',
          content: '×12',
          fontSize: 54,
          fontWeight: '900',
          textColor: pal.primary,
          backgroundColor: 'rgba(255, 255, 255, 0.8)',
          borderColor: pal.surfaceBorder,
          borderWidth: 1,
          borderRadius: 16,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a_ed_c2', type: 'entrance', preset: 'count_up', startTime: 0, duration: 1.2, easing: 'easeOutCubic' }],
        },
      ];

      return {
        sceneName: isArabic ? 'مشهد تحريري بسيط' : 'Editorial Minimal Scene',
        designConcept: isArabic
          ? 'تكوين تحريري سويسري راقٍ بخلفية بيضاء عاجية، خط قرمزي فاخر، ومساحات بيضاء واسعة دون بطاقات مكدسة.'
          : 'High-key Swiss editorial layout with porcelain white background, crimson accent rule, and ample whitespace.',
        compositionLayout: 'editorial_showcase',
        artDirection: artDir,
        background: {
          type: 'solid',
          backgroundColor: pal.background,
          backgroundGradient: pal.backgroundGradient,
          backgroundAnimation: 'none',
        },
        styleTokens: {
          primaryColor: pal.primary,
          accentColor: pal.accent,
          backgroundColor: pal.background,
          textColor: pal.text,
          fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif',
        },
        elements,
      };
    }

    // =========================================================================
    // 3. BOLD MONOCHROME (Pitch black, stark white, laser rose accent)
    // =========================================================================
    if (artDir.themeName === 'Bold Monochrome') {
      const elements: any[] = [
        // Stark Accent Banner
        {
          id: 'mono-laser-accent-tag',
          name: isArabic ? 'شارة الليزر الجريئة' : 'Laser Accent Tag',
          type: 'badge',
          groupId: 'typography',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.08),
          width: 220,
          height: 38,
          zIndex: 10,
          startTime: tBadge,
          duration: D - tBadge,
          text: isArabic ? '● بيان حاسم' : '● DEFINITIVE',
          content: isArabic ? '● بيان حاسم' : '● DEFINITIVE',
          fontSize: 14,
          fontWeight: '900',
          textColor: pal.accent,
          backgroundColor: 'rgba(225, 29, 72, 0.15)',
          borderColor: pal.accent,
          borderWidth: 1.5,
          borderRadius: 6,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a_m0', type: 'entrance', preset: 'pop_in', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
        },
        // Giant Brutalist Title
        {
          id: 'mono-huge-headline',
          name: isArabic ? 'العنوان الأحادي الجريء' : 'Giant Monochrome Title',
          type: 'text',
          groupId: 'typography',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.16),
          width: Math.round(w * 0.84),
          height: 120,
          zIndex: 12,
          startTime: tHeadline,
          duration: D - tHeadline,
          text: isArabic ? 'القوة في التبسيط والوضوح المطلق' : 'PRECISION THROUGH RADICAL CLARITY',
          content: isArabic ? 'القوة في التبسيط والوضوح المطلق' : 'PRECISION THROUGH RADICAL CLARITY',
          fontSize: isVertical ? 34 : 50,
          fontWeight: '900',
          textColor: pal.text,
          textAlign: isArabic ? 'right' : 'left',
          direction: isArabic ? 'rtl' : 'ltr',
          highlightWords: isArabic ? ['التبسيط', 'المطلق'] : ['RADICAL', 'CLARITY'],
          highlightColor: pal.highlight,
          animations: [{ id: 'a_m1', type: 'entrance', preset: 'slide_in_up', startTime: 0, duration: animDur, easing: 'easeOutCubic' }],
        },
        // Geometric High-Contrast Divider
        {
          id: 'mono-geometric-divider',
          name: isArabic ? 'فاصل هندسي متباين' : 'High Contrast Divider',
          type: 'divider',
          groupId: 'transitions',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.38),
          width: Math.round(w * 0.84),
          height: 4,
          zIndex: 8,
          startTime: tBody,
          duration: D - tBody,
          backgroundColor: pal.accent,
          boxShadow: `0 0 20px ${pal.accent}`,
          animations: [{ id: 'a_m_line', type: 'entrance', preset: 'fade_in', startTime: 0, duration: animDur, easing: 'easeInOut' }],
        },
        // Brutalist Numeric Metric
        {
          id: 'mono-oversized-stat',
          name: isArabic ? 'الرقم القياسي الجريء' : 'Oversized Stat Metric',
          type: 'counter',
          groupId: 'typography',
          x: Math.round(w * 0.08),
          y: Math.round(h * 0.44),
          width: Math.round(w * 0.84),
          height: 160,
          zIndex: 14,
          startTime: tClimax,
          duration: D - tClimax,
          counterStart: 0,
          counterEnd: 99.9,
          counterPrefix: '',
          counterSuffix: '%',
          counterDecimals: 1,
          text: '99.9%',
          content: '99.9%',
          fontSize: isVertical ? 64 : 96,
          fontWeight: '900',
          textColor: pal.text,
          textAlign: isArabic ? 'right' : 'left',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a_m_num', type: 'entrance', preset: 'count_up', startTime: 0, duration: 1.5, easing: 'easeOutCubic' }],
        },
      ];

      return {
        sceneName: isArabic ? 'مشهد أحادي جريء' : 'Bold Monochrome Scene',
        designConcept: isArabic
          ? 'تكوين مونوكروم حاسم يجمع بين الأسود الفاحم والأبيض الساطع مع لمسة ليزرية باللون الوردي الداكن.'
          : 'High-contrast brutalist monochrome layout with stark white typography and laser rose accent.',
        compositionLayout: 'asymmetric',
        artDirection: artDir,
        background: {
          type: 'solid',
          backgroundColor: pal.background,
          backgroundGradient: pal.backgroundGradient,
          backgroundAnimation: 'none',
        },
        styleTokens: {
          primaryColor: pal.primary,
          accentColor: pal.accent,
          backgroundColor: pal.background,
          textColor: pal.text,
          fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif',
        },
        elements,
      };
    }

    // =========================================================================
    // 4. VIBRANT CREATIVE (Electric violet, hot magenta, multi-stop neon gradients)
    // =========================================================================
    if (artDir.themeName === 'Vibrant Creative') {
      const elements: any[] = [
        // Ambient Neon Glow
        {
          id: 'creative-ambient-glow',
          name: isArabic ? 'توهج أرجواني فاخر' : 'Royal Violet Ambient Glow',
          type: 'card',
          groupId: 'background',
          x: Math.round(w * 0.20),
          y: Math.round(h * 0.08),
          width: Math.round(w * 0.60),
          height: Math.round(h * 0.60),
          zIndex: 1,
          startTime: 0,
          duration: D,
          backgroundColor: 'radial-gradient(circle, rgba(139, 92, 246, 0.20) 0%, rgba(11, 7, 23, 0) 70%)',
          borderRadius: 999,
        },
        // Header Headline
        {
          id: 'creative-master-headline',
          name: isArabic ? 'عنوان الوكالة الإبداعي' : 'Agency Master Headline',
          type: 'text',
          groupId: 'typography',
          x: Math.round(w * 0.06),
          y: Math.round(h * 0.05),
          width: Math.round(w * 0.88),
          height: 75,
          zIndex: 10,
          startTime: tHeadline,
          duration: D - tHeadline,
          text: isArabic ? 'نُصمّم هويات رقمية وتجارب بصرية استثنائية' : 'We Craft Award-Winning Digital Motion & Products',
          content: isArabic ? 'نُصمّم هويات رقمية وتجارب بصرية استثنائية' : 'We Craft Award-Winning Digital Motion & Products',
          fontSize: isVertical ? 28 : 38,
          fontWeight: '900',
          textColor: pal.text,
          textAlign: isArabic ? 'right' : 'left',
          direction: isArabic ? 'rtl' : 'ltr',
          highlightWords: isArabic ? ['تجارب بصرية', 'استثنائية'] : ['Digital Motion', 'Award-Winning'],
          highlightColor: pal.highlight,
          animations: [{ id: 'a_cr1', type: 'entrance', preset: 'slide_in_up', startTime: 0, duration: animDur, easing: 'easeOutCubic' }],
        },
      ];

      const browserW = Math.round(w * 0.56);
      const browserH = Math.round(h * 0.54);
      const browserY = Math.round(h * 0.16);

      if (!isVertical) {
        elements.push(
          // Desktop Browser Frame
          {
            id: 'creative-browser-frame',
            name: isArabic ? 'إطار متصفح الويب' : 'Web Browser Window Frame',
            type: 'card',
            groupId: 'media',
            x: Math.round(w * 0.06),
            y: browserY,
            width: browserW,
            height: browserH,
            zIndex: 4,
            startTime: tBody,
            duration: D - tBody,
            backgroundColor: pal.surface,
            borderColor: pal.surfaceBorder,
            borderWidth: 1.5,
            borderRadius: 20,
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.7)',
            content: mediaAssetUrl,
            mediaUrl: mediaAssetUrl,
            mediaFit: 'cover',
            animations: [{ id: 'a_cr2', type: 'entrance', preset: 'scale_up', startTime: 0, duration: animDur * 1.2, easing: 'easeOutBack' }],
          },
          // Floating Mobile Mockup Device
          {
            id: 'creative-mobile-frame',
            name: isArabic ? 'شاشة الهاتف الذكي العائم' : 'Floating Mobile Device Mockup',
            type: 'card',
            groupId: 'media',
            x: Math.round(w * 0.67),
            y: browserY + 20,
            width: Math.round(w * 0.25),
            height: browserH - 20,
            zIndex: 6,
            startTime: tSecondary,
            duration: D - tSecondary,
            backgroundColor: 'rgba(30, 20, 55, 0.95)',
            borderColor: pal.accent,
            borderWidth: 2,
            borderRadius: 36,
            boxShadow: '0 20px 50px rgba(139, 92, 246, 0.25)',
            content: mediaAssetUrl,
            mediaUrl: mediaAssetUrl,
            mediaFit: 'cover',
            animations: [{ id: 'a_cr3', type: 'entrance', preset: 'slide_in_right', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
          },
          // Completed Projects Counter Card
          {
            id: 'creative-projects-counter',
            name: isArabic ? 'عداد المشاريع المنجزة' : 'Delivered Projects Metric',
            type: 'counter',
            groupId: 'typography',
            x: Math.round(w * 0.06),
            y: browserY + browserH + 24,
            width: Math.round(w * 0.42),
            height: 76,
            zIndex: 12,
            startTime: tClimax,
            duration: D - tClimax,
            counterStart: 0,
            counterEnd: 150,
            counterPrefix: '+',
            counterSuffix: isArabic ? ' مشروع رائد مكتمل' : ' Premier Projects',
            text: isArabic ? '+150 مشروع رائد مكتمل' : '+150 Premier Projects',
            content: isArabic ? '+150 مشروع رائد مكتمل' : '+150 Premier Projects',
            fontSize: 24,
            fontWeight: '800',
            textColor: pal.accent,
            backgroundColor: pal.surface,
            borderColor: pal.surfaceBorder,
            borderWidth: 1.5,
            borderRadius: 16,
            textAlign: 'center',
            direction: isArabic ? 'rtl' : 'ltr',
            animations: [{ id: 'a_cr4', type: 'entrance', preset: 'count_up', startTime: 0, duration: Math.max(0.6, (D - tClimax) * 0.6), easing: 'easeOutCubic' }],
          },
          // Studio Outro CTA Badge
          {
            id: 'creative-cta-badge',
            name: isArabic ? 'شارة الدعوة للإجراء' : 'Studio Outro Badge',
            type: 'badge',
            groupId: 'transitions',
            x: Math.round(w * 0.52),
            y: browserY + browserH + 24,
            width: Math.round(w * 0.40),
            height: 76,
            zIndex: 12,
            startTime: tCounter,
            duration: D - tCounter,
            text: isArabic ? 'ابدأ مشروعك القادم معنا ✦' : 'Start Your Next Vision ✦',
            content: isArabic ? 'ابدأ مشروعك القادم معنا ✦' : 'Start Your Next Vision ✦',
            fontSize: 20,
            fontWeight: '800',
            textColor: '#FFFFFF',
            backgroundColor: `linear-gradient(135deg, ${pal.primary} 0%, ${pal.accent} 100%)`,
            borderRadius: 16,
            textAlign: 'center',
            direction: isArabic ? 'rtl' : 'ltr',
            animations: [{ id: 'a_cr5', type: 'entrance', preset: 'pop_in', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
          }
        );
      }

      return {
        sceneName: isArabic ? 'استعراض وكالة إبداعية' : 'Vibrant Creative Agency Scene',
        designConcept: isArabic
          ? 'تكوين تحريري راقٍ بإطار متصفح رقمي عائم وهاتف جوال، مع بطاقات أعمال متراكبة وتدرج لوني أرجواني نيون فاخر.'
          : 'Editorial luxury agency showcase featuring floating browser mockup, mobile preview device, and vibrant violet/magenta atmosphere.',
        compositionLayout: 'editorial_showcase',
        artDirection: artDir,
        background: {
          type: 'gradient',
          backgroundColor: pal.background,
          backgroundGradient: pal.backgroundGradient,
          backgroundAnimation: 'subtle-zoom',
        },
        styleTokens: {
          primaryColor: pal.primary,
          accentColor: pal.accent,
          backgroundColor: pal.background,
          textColor: pal.text,
          fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif',
        },
        elements,
      };
    }

    // =========================================================================
    // 5. DATA VISUALIZATION (Emerald matrix, precision charts, telemetry counters)
    // =========================================================================
    if (artDir.themeName === 'Data Visualization') {
      const elements: any[] = [
        // Category Telemetry Badge
        {
          id: 'data-telemetry-badge',
          name: isArabic ? 'شارة مؤشرات الأداء' : 'Telemetry Status Badge',
          type: 'badge',
          groupId: 'typography',
          x: Math.round((w - 280) / 2),
          y: Math.round(h * 0.06),
          width: 280,
          height: 40,
          zIndex: 10,
          startTime: tBadge,
          duration: D - tBadge,
          text: isArabic ? '● تدفق البيانات الحية' : '● Live Data Telemetry',
          content: isArabic ? '● تدفق البيانات الحية' : '● Live Data Telemetry',
          fontSize: 14,
          fontWeight: '800',
          textColor: pal.primary,
          backgroundColor: 'rgba(16, 185, 129, 0.15)',
          borderColor: pal.surfaceBorder,
          borderWidth: 1.5,
          borderRadius: 999,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a_d0', type: 'entrance', preset: 'badge_drop', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
        },
        // Data Insight Headline
        {
          id: 'data-main-headline',
          name: isArabic ? 'عنوان الإحصائيات الرئيسي' : 'Data Insight Headline',
          type: 'text',
          groupId: 'typography',
          x: Math.round((w - Math.min(w * 0.90, 1100)) / 2),
          y: Math.round(h * 0.13),
          width: Math.round(Math.min(w * 0.90, 1100)),
          height: 80,
          zIndex: 12,
          startTime: tHeadline,
          duration: D - tHeadline,
          text: isArabic ? 'تحقيق نمو استثنائي بمعدلات أداء غير مسبوقة' : 'Unprecedented Growth Acceleration & Telemetry',
          content: isArabic ? 'تحقيق نمو استثنائي بمعدلات أداء غير مسبوقة' : 'Unprecedented Growth Acceleration & Telemetry',
          fontSize: isVertical ? 28 : 38,
          fontWeight: '900',
          textColor: pal.text,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          highlightWords: isArabic ? ['نمو استثنائي', 'غير مسبوقة'] : ['Unprecedented', 'Growth'],
          highlightColor: pal.highlight,
          animations: [{ id: 'a_d1', type: 'entrance', preset: 'slide_in_down', startTime: 0, duration: animDur, easing: 'easeOutCubic' }],
        },
        // Telemetry KPI 1 (Growth)
        {
          id: 'data-kpi-growth',
          name: isArabic ? 'مؤشر النمو السنوي' : 'Annual Growth KPI',
          type: 'counter',
          groupId: 'diagram',
          x: Math.round(w * 0.12),
          y: Math.round(h * 0.32),
          width: Math.round(w * 0.35),
          height: 220,
          zIndex: 6,
          startTime: tBody,
          duration: D - tBody,
          counterStart: 0,
          counterEnd: 340,
          counterPrefix: '+',
          counterSuffix: '%',
          text: '+340%',
          content: '+340%',
          fontSize: 60,
          fontWeight: '900',
          textColor: pal.primary,
          backgroundColor: pal.surface,
          borderColor: pal.surfaceBorder,
          borderWidth: 1.5,
          borderRadius: 20,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a_d_k1', type: 'entrance', preset: 'count_up', startTime: 0, duration: 1.5, easing: 'easeOutCubic' }],
        },
        // Telemetry KPI 2 (Efficiency)
        {
          id: 'data-kpi-efficiency',
          name: isArabic ? 'مؤشر كفاءة التشغيل' : 'Operational Efficiency KPI',
          type: 'counter',
          groupId: 'diagram',
          x: Math.round(w * 0.53),
          y: Math.round(h * 0.32),
          width: Math.round(w * 0.35),
          height: 220,
          zIndex: 6,
          startTime: tSecondary,
          duration: D - tSecondary,
          counterStart: 0,
          counterEnd: 99.4,
          counterPrefix: '',
          counterSuffix: '%',
          counterDecimals: 1,
          text: '99.4%',
          content: '99.4%',
          fontSize: 60,
          fontWeight: '900',
          textColor: pal.accent,
          backgroundColor: pal.surface,
          borderColor: pal.surfaceBorder,
          borderWidth: 1.5,
          borderRadius: 20,
          textAlign: 'center',
          direction: isArabic ? 'rtl' : 'ltr',
          animations: [{ id: 'a_d_k2', type: 'entrance', preset: 'count_up', startTime: 0, duration: 1.5, easing: 'easeOutCubic' }],
        },
        // Bottom Progress Bar
        {
          id: 'data-progress-bar',
          name: isArabic ? 'شريط اكتمال المؤشرات' : 'Data Progress Fill',
          type: 'progress_bar',
          groupId: 'diagram',
          x: Math.round(w * 0.12),
          y: Math.round(h * 0.72),
          width: Math.round(w * 0.76),
          height: 18,
          zIndex: 10,
          startTime: tClimax,
          duration: D - tClimax,
          progressPercent: 92,
          backgroundColor: 'rgba(255, 255, 255, 0.1)',
          fillColor: pal.primary,
          borderRadius: 999,
          animations: [{ id: 'a_d_prog', type: 'entrance', preset: 'progress_fill', startTime: 0, duration: 1.2, easing: 'easeOutCubic' }],
        },
      ];

      return {
        sceneName: isArabic ? 'مشهد الرسوم والبيانات الذكية' : 'Data Visualization Scene',
        designConcept: isArabic
          ? 'مخطط بياني تقني احترافي بلون أخضر زمردي داكن، مؤشرات أداء حية، وشريط تقدم متزامن.'
          : 'High-precision telemetry dashboard with evergreen dark background, emerald metrics, and animated KPI counters.',
        compositionLayout: 'infographic_data',
        artDirection: artDir,
        background: {
          type: 'gradient',
          backgroundColor: pal.background,
          backgroundGradient: pal.backgroundGradient,
          backgroundAnimation: 'pulse',
        },
        styleTokens: {
          primaryColor: pal.primary,
          accentColor: pal.accent,
          backgroundColor: pal.background,
          textColor: pal.text,
          fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif',
        },
        elements,
      };
    }

    // =========================================================================
    // 6. PREMIUM PRODUCT SHOWCASE / SPLIT SCREEN (Slate obsidian, sky cyan)
    // =========================================================================
    if (artDir.themeName === 'Premium Product Showcase') {
      const tSplitStart = Math.min(1.4, D * 0.26);
      const tSplitDur = Math.min(1.0, D * 0.18);
      const tCard = tSplitStart + 0.1;
      const upperCardY = 40;
      const upperCardH = Math.round(h * 0.34);
      const bottomMediaY = Math.round(h * 0.42);
      const bottomMediaH = Math.round(h * 0.54);

      return {
        sceneName: isArabic ? 'مشهد منتج رقمي متحوّل' : 'Digital Product Split Screen',
        designConcept: isArabic
          ? 'تحوّل سينمائي ديناميكي ينقل الفيديو من ملء الشاشة إلى الثلثين السفليين مع ظهور تدريجي لبطاقة شرح علوية خالية من التداخل.'
          : 'Full-to-split screen transformation smoothly repositioning media to bottom region while revealing upper card, headline, and subtitle.',
        compositionLayout: 'split_screen_dynamic',
        artDirection: artDir,
        background: {
          type: 'gradient',
          backgroundColor: pal.background,
          backgroundGradient: pal.backgroundGradient,
          backgroundAnimation: 'none',
        },
        styleTokens: {
          primaryColor: pal.primary,
          accentColor: pal.accent,
          backgroundColor: pal.background,
          textColor: pal.text,
          fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif',
        },
        elements: [
          // Main Media Region with Smooth Full-to-Split Transform
          {
            id: 'primary-media-region',
            name: isArabic ? 'منطقة الفيديو الرئيسية المتحولة' : 'Choreographed Video Region',
            type: 'image',
            groupId: 'media',
            x: 0,
            y: 0,
            width: w,
            height: h,
            zIndex: 2,
            startTime: 0,
            duration: D,
            content: mediaAssetUrl,
            mediaUrl: mediaAssetUrl,
            mediaFit: 'cover',
            borderRadius: 0,
            transformAnimation: {
              startTime: tSplitStart,
              duration: tSplitDur,
              easing: 'easeInOutQuad',
              from: { x: 0, y: 0, width: w, height: h, borderRadius: 0 },
              to: {
                x: Math.round(w * 0.05),
                y: bottomMediaY,
                width: Math.round(w * 0.90),
                height: bottomMediaH,
                borderRadius: 22,
              },
            },
          },
          // Upper Surface Card Container (PURE CONTAINER: NO INNER TEXT TO AVOID CLASHES)
          {
            id: 'upper-explainer-card',
            name: isArabic ? 'حاوية الشرح التوضيحية العلوية' : 'Upper Explainer Container Card',
            type: 'card',
            groupId: 'diagram',
            x: Math.round(w * 0.05),
            y: upperCardY,
            width: Math.round(w * 0.90),
            height: upperCardH,
            zIndex: 8,
            startTime: tCard,
            duration: D - tCard,
            backgroundColor: pal.surface,
            borderColor: pal.surfaceBorder,
            borderWidth: 1.5,
            borderRadius: 22,
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.55)',
            content: '',
            text: '',
            animations: [{ id: 'a_split_card', type: 'entrance', preset: 'slide_in_down', startTime: 0, duration: animDur, easing: 'easeOutCubic' }],
          },
          // Dedicated Upper Headline
          {
            id: 'upper-headline-text',
            name: isArabic ? 'العنوان الرئيسي العلوي' : 'Upper Feature Headline',
            type: 'text',
            groupId: 'typography',
            x: Math.round(w * 0.08),
            y: upperCardY + 24,
            width: Math.round(w * 0.84),
            height: 65,
            zIndex: 10,
            startTime: tHeadline,
            duration: D - tHeadline,
            text: isArabic ? 'ميزة حصرية: تحويل المشاهد التلقائي المبرمج بالكامل' : 'Exclusive Capability: Full Programmatic Scene Transformation',
            content: isArabic ? 'ميزة حصرية: تحويل المشاهد التلقائي المبرمج بالكامل' : 'Exclusive Capability: Full Programmatic Scene Transformation',
            fontSize: isVertical ? 22 : 32,
            fontWeight: '900',
            textColor: pal.text,
            textAlign: 'center',
            direction: isArabic ? 'rtl' : 'ltr',
            highlightWords: isArabic ? ['تحويل المشاهد', 'المبرمج بالكامل'] : ['Programmatic', 'Transformation'],
            highlightColor: pal.highlight,
            animations: [{ id: 'a_split_title', type: 'entrance', preset: 'fade_in', startTime: 0, duration: animDur, easing: 'easeOutCubic' }],
          },
          // Luminous Separator Divider
          {
            id: 'split-process-divider',
            name: isArabic ? 'فاصل مرحلي مضيء' : 'Luminous Split Divider',
            type: 'divider',
            groupId: 'transitions',
            x: Math.round(w * 0.25),
            y: upperCardY + 98,
            width: Math.round(w * 0.50),
            height: 3,
            zIndex: 10,
            startTime: tBody,
            duration: D - tBody,
            backgroundColor: `linear-gradient(90deg, transparent 0%, ${pal.primary} 50%, transparent 100%)`,
            animations: [{ id: 'a_split_div', type: 'entrance', preset: 'scale_up', startTime: 0, duration: animDur * 0.8, easing: 'easeOutBack' }],
          },
          // Dedicated Subtitle Narration
          {
            id: 'upper-subtitle-text',
            name: isArabic ? 'النص الإيضاحي للميزة' : 'Feature Subtitle Narration',
            type: 'text',
            groupId: 'typography',
            x: Math.round(w * 0.08),
            y: upperCardY + 114,
            width: Math.round(w * 0.84),
            height: 55,
            zIndex: 10,
            startTime: tSecondary,
            duration: D - tSecondary,
            text: isArabic ? 'تتحرك الإطارات والعناصر بنعومة فائقة مع استجابة فورية لأي تعديل في التايم لاين.' : 'All visual elements relocate smoothly while maintaining 60fps render determinism.',
            content: isArabic ? 'تتحرك الإطارات والعناصر بنعومة فائقة مع استجابة فورية لأي تعديل في التايم لاين.' : 'All visual elements relocate smoothly while maintaining 60fps render determinism.',
            fontSize: isVertical ? 15 : 20,
            fontWeight: '600',
            textColor: pal.textMuted,
            textAlign: 'center',
            direction: isArabic ? 'rtl' : 'ltr',
            animations: [{ id: 'a_split_sub', type: 'entrance', preset: 'fade_in', startTime: 0, duration: animDur, easing: 'easeInOut' }],
          },
          // Stage Feature Status Badge
          {
            id: 'stage-feature-badge',
            name: isArabic ? 'شارة الميزة الحصرية' : 'Feature Capability Badge',
            type: 'badge',
            groupId: 'typography',
            x: Math.round((w - 260) / 2),
            y: upperCardY + 180,
            width: 260,
            height: 38,
            zIndex: 11,
            startTime: tClimax,
            duration: D - tClimax,
            text: isArabic ? '✦ دقة معالجة 60 FPS' : '✦ 60 FPS Deterministic',
            content: isArabic ? '✦ دقة معالجة 60 FPS' : '✦ 60 FPS Deterministic',
            fontSize: 14,
            fontWeight: '800',
            textColor: pal.primary,
            backgroundColor: 'rgba(56, 189, 248, 0.12)',
            borderColor: pal.surfaceBorder,
            borderWidth: 1,
            borderRadius: 999,
            textAlign: 'center',
            direction: isArabic ? 'rtl' : 'ltr',
            animations: [{ id: 'a_split_feat', type: 'entrance', preset: 'pop_in', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
          },
        ],
      };
    }

    // =========================================================================
    // 7. DARK TEAL TECHNICAL (Default Fallback: Rich Teal, Blueprint Grid, Cyber)
    // =========================================================================
    const elements: any[] = [
      // Background Tech Ambient Teal Glow
      {
        id: 'bg-radial-teal-glow',
        name: isArabic ? 'توهج الخلفية التيل' : 'Center Teal Glow Platform',
        type: 'card',
        groupId: 'background',
        x: Math.round((w - Math.min(w * 0.9, 900)) / 2),
        y: Math.round(h * 0.12),
        width: Math.round(Math.min(w * 0.9, 900)),
        height: Math.round(Math.min(h * 0.7, 600)),
        zIndex: 1,
        startTime: 0,
        duration: D,
        backgroundColor: `radial-gradient(circle, ${pal.primary}25 0%, rgba(4, 22, 25, 0) 70%)`,
        borderRadius: 999,
      },
      // Category Pill Badge
      {
        id: 'tech-badge-category',
        name: isArabic ? 'شارة التصنيف التقني' : 'Category Badge',
        type: 'badge',
        groupId: 'typography',
        x: Math.round((w - 280) / 2),
        y: Math.round(h * 0.05),
        width: 280,
        height: 42,
        zIndex: 10,
        startTime: tBadge,
        duration: D - tBadge,
        text: isArabic ? '⚡ هندسة الذكاء الاصطناعي' : '⚡ AI Neural Engineering',
        content: isArabic ? '⚡ هندسة الذكاء الاصطناعي' : '⚡ AI Neural Engineering',
        fontSize: 15,
        fontWeight: '700',
        textColor: pal.accent,
        backgroundColor: 'rgba(13, 148, 136, 0.15)',
        borderColor: pal.surfaceBorder,
        borderWidth: 1,
        borderRadius: 999,
        textAlign: 'center',
        direction: isArabic ? 'rtl' : 'ltr',
        animations: [{ id: 'a0', type: 'entrance', preset: 'badge_drop', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
      },
      // Main Headline
      {
        id: 'headline-main-tech',
        name: isArabic ? 'العنوان التقني الرئيسي' : 'Main Technical Headline',
        type: 'text',
        groupId: 'typography',
        x: Math.round((w - Math.min(w * 0.92, 1100)) / 2),
        y: Math.round(h * 0.11),
        width: Math.round(Math.min(w * 0.92, 1100)),
        height: 80,
        zIndex: 12,
        startTime: tHeadline,
        duration: D - tHeadline,
        text: isArabic ? 'كيف يعالج الذكاء الاصطناعي البيانات المعقدة؟' : 'How Artificial Intelligence Processes Information',
        content: isArabic ? 'كيف يعالج الذكاء الاصطناعي البيانات المعقدة؟' : 'How Artificial Intelligence Processes Information',
        fontSize: isVertical ? 30 : 40,
        fontWeight: '900',
        textColor: pal.text,
        textAlign: 'center',
        direction: isArabic ? 'rtl' : 'ltr',
        highlightWords: isArabic ? ['الذكاء الاصطناعي', 'البيانات المعقدة'] : ['Artificial Intelligence', 'Processes'],
        highlightColor: pal.highlight,
        animations: [{ id: 'a1', type: 'entrance', preset: 'slide_in_down', startTime: 0, duration: animDur, easing: 'easeOutCubic' }],
      },
    ];

    // Responsive 3-Node Diagram Cards
    const cardW = Math.round(w * 0.26);
    const cardH = 240;
    const cardY = Math.round(h * 0.34);
    const gapX = Math.round(w * 0.05);
    const startX = Math.round((w - (cardW * 3 + gapX * 2)) / 2);

    elements.push(
      // Process Connector Line
      {
        id: 'diagram-connector-line',
        name: isArabic ? 'خط اتصال المسار' : 'Process Connector Line',
        type: 'divider',
        groupId: 'diagram',
        x: startX + Math.round(cardW * 0.5),
        y: cardY + Math.round(cardH * 0.5),
        width: cardW * 2 + gapX * 2,
        height: 3,
        zIndex: 3,
        startTime: tBody,
        duration: D - tBody,
        backgroundColor: `linear-gradient(90deg, ${pal.secondary} 0%, ${pal.accent} 50%, ${pal.primary} 100%)`,
        boxShadow: `0 0 16px ${pal.accent}88`,
        animations: [{ id: 'a_line', type: 'entrance', preset: 'fade_in', startTime: 0, duration: animDur, easing: 'easeInOut' }],
      },
      // Node 1
      {
        id: 'diagram-node-input',
        name: isArabic ? 'عقدة المدخلات 1' : 'Node 1 - Input Data',
        type: 'card',
        groupId: 'diagram',
        x: startX,
        y: cardY,
        width: cardW,
        height: cardH,
        zIndex: 6,
        startTime: tBody,
        duration: D - tBody,
        backgroundColor: pal.surface,
        borderColor: pal.surfaceBorder,
        borderWidth: 1.5,
        borderRadius: 20,
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.6)',
        text: isArabic ? '1. استيعاب البيانات\nتحليل تدفق النصوص والوسائط الأولية بدقة عالية.' : '1. Data Ingestion\nParsing multi-modal text and media streams.',
        content: isArabic ? '1. استيعاب البيانات\nتحليل تدفق النصوص والوسائط الأولية بدقة عالية.' : '1. Data Ingestion\nParsing multi-modal text and media streams.',
        fontSize: 19,
        fontWeight: '700',
        textColor: pal.text,
        textAlign: isArabic ? 'right' : 'left',
        direction: isArabic ? 'rtl' : 'ltr',
        animations: [{ id: 'a2', type: 'entrance', preset: 'pop_in', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
      },
      // Node 2
      {
        id: 'diagram-node-process',
        name: isArabic ? 'عقدة المعالجة العصبية 2' : 'Node 2 - Neural Compute',
        type: 'card',
        groupId: 'diagram',
        x: startX + cardW + gapX,
        y: cardY - 10,
        width: cardW,
        height: cardH + 20,
        zIndex: 7,
        startTime: tSecondary,
        duration: D - tSecondary,
        backgroundColor: pal.surface,
        borderColor: pal.accent,
        borderWidth: 2,
        borderRadius: 22,
        boxShadow: `0 16px 40px ${pal.primary}44`,
        text: isArabic ? '2. التحويل العصبي\nاستخراج المتجهات الرياضية وإعادة بناء المعاني في ثوانٍ.' : '2. Neural Synthesis\nExtracting semantic vectors & contextual weights.',
        content: isArabic ? '2. التحويل العصبي\nاستخراج المتجهات الرياضية وإعادة بناء المعاني في ثوانٍ.' : '2. Neural Synthesis\nExtracting semantic vectors & contextual weights.',
        fontSize: 20,
        fontWeight: '800',
        textColor: '#FFFFFF',
        textAlign: isArabic ? 'right' : 'left',
        direction: isArabic ? 'rtl' : 'ltr',
        animations: [{ id: 'a3', type: 'entrance', preset: 'pop_in', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
      },
      // Node 3
      {
        id: 'diagram-node-output',
        name: isArabic ? 'عقدة المخرجات الذكية 3' : 'Node 3 - Output Intelligence',
        type: 'card',
        groupId: 'diagram',
        x: startX + (cardW + gapX) * 2,
        y: cardY,
        width: cardW,
        height: cardH,
        zIndex: 6,
        startTime: tClimax,
        duration: D - tClimax,
        backgroundColor: pal.surface,
        borderColor: pal.surfaceBorder,
        borderWidth: 1.5,
        borderRadius: 20,
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.6)',
        text: isArabic ? '3. المخرجات التوليدية\nتقديم نتائج موشن ورسوم بيانية فورية قابلة للتنفيذ.' : '3. Generative Output\nProducing real-time interactive motion assets.',
        content: isArabic ? '3. المخرجات التوليدية\nتقديم نتائج موشن ورسوم بيانية فورية قابلة للتنفيذ.' : '3. Generative Output\nProducing real-time interactive motion assets.',
        fontSize: 19,
        fontWeight: '700',
        textColor: pal.text,
        textAlign: isArabic ? 'right' : 'left',
        direction: isArabic ? 'rtl' : 'ltr',
        animations: [{ id: 'a4', type: 'entrance', preset: 'pop_in', startTime: 0, duration: animDur, easing: 'easeOutBack' }],
      },
      // Precision Metric Counter positioned clearly below cards
      {
        id: 'stat-accuracy-counter',
        name: isArabic ? 'عداد دقة المعالجة' : 'Processing Accuracy Counter',
        type: 'counter',
        groupId: 'typography',
        x: Math.round((w - 460) / 2),
        y: Math.round(h * 0.74),
        width: 460,
        height: 86,
        zIndex: 14,
        startTime: tCounter,
        duration: D - tCounter,
        counterStart: 0,
        counterEnd: 99.8,
        counterPrefix: isArabic ? 'معدل الدقة: ' : 'Accuracy: ',
        counterSuffix: '%',
        counterDecimals: 1,
        text: isArabic ? 'معدل الدقة: 99.8%' : 'Accuracy: 99.8%',
        content: isArabic ? 'معدل الدقة: 99.8%' : 'Accuracy: 99.8%',
        fontSize: 32,
        fontWeight: '900',
        textColor: pal.accent,
        backgroundColor: pal.surface,
        borderColor: pal.surfaceBorder,
        borderWidth: 1.5,
        borderRadius: 999,
        textAlign: 'center',
        direction: isArabic ? 'rtl' : 'ltr',
        animations: [{ id: 'a5', type: 'entrance', preset: 'count_up', startTime: 0, duration: Math.max(0.6, (D - tCounter) * 0.7), easing: 'easeOutCubic' }],
      }
    );

    return {
      sceneName: isArabic ? 'معالجة الذكاء الاصطناعي للمعلومات' : 'AI Information Processing Pipeline',
      designConcept: isArabic
        ? 'مخطط تقني ديناميكي بهوية تيل داكنة (Dark Teal Technical)، يربط ثلاث عُقد معالجة تدريجية مع خطوط مسار متوهجة وعداد دقة حي.'
        : 'Dynamic technical infographic with deep teal background, progressive 3-node neural pipeline, and live precision counter.',
      compositionLayout: 'diagram_network',
      artDirection: artDir,
      background: {
        type: 'gradient',
        backgroundColor: pal.background,
        backgroundGradient: pal.backgroundGradient,
        backgroundAnimation: 'pulse',
      },
      styleTokens: {
        primaryColor: pal.primary,
        accentColor: pal.accent,
        backgroundColor: pal.background,
        textColor: pal.text,
        fontFamily: isArabic ? 'Cairo, sans-serif' : 'Inter, sans-serif',
      },
      elements,
    };
  }

  /**
   * Automated Geometric Collision & Spatial Overlap Resolver Pass
   *
   * Requirement 2 Audit:
   * - Preserves intentional design compositions:
   *   * Text over background cards, regions, and containers.
   *   * Images layered over geometric shapes.
   *   * Headings over visual backgrounds.
   *   * Elements belonging to the same grouped composition or parent container.
   *   * Decorative shapes behind foreground content.
   * - ONLY corrects genuine layout conflicts where two unrelated text blocks occupy
   *   the exact same physical space at the same time and become unreadable.
   * - Preserves intentional layering, z-index, group transforms, and original element positions.
   */
  /**
   * Sanitizes metric counters, eliminates unlabeled duplicate numbers,
   * and guarantees intentional motion continuity throughout the full scene.
   */
  private sanitizeMetricsAndEnsureMotionContinuity(
    elements: MotionElement[],
    sceneDuration: number,
    isArabic: boolean
  ): void {
    const seenNumbers: { val: number; id: string; y: number }[] = [];

    for (const el of elements) {
      // 1. Metric / Counter deduplication and labeling
      if (el.type === 'counter') {
        const cEnd = (el as any).endValue ?? (el as any).counterEnd ?? 100;
        const prefix = (el as any).prefix ?? (el as any).counterPrefix ?? '';
        const suffix = (el as any).suffix ?? (el as any).counterSuffix ?? '';

        // If counter has no suffix and no prefix, attach a qualitative storytelling label
        if (!prefix && !suffix) {
          (el as any).counterPrefix = '+';
          (el as any).counterSuffix = isArabic ? '% تميز تشغيلي' : '% Operational Excellence';
        }

        // Check if an identical numeric value already exists nearby
        const duplicate = seenNumbers.find(s => s.val === cEnd && Math.abs(s.y - el.y) < 140);
        if (duplicate) {
          // Convert the duplicate into a qualitative storytelling badge
          el.type = 'badge';
          el.text = isArabic ? '✦ معيار الجودة والابتكار' : '✦ Standard of Excellence';
          el.content = el.text;
          delete (el as any).counterEnd;
          delete (el as any).counterStart;
        } else {
          seenNumbers.push({ val: cEnd, id: el.id, y: el.y });
        }
      }

      // 2. Motion Continuity on Primary Visual / Media / Card Elements
      const isPrimaryVisual = el.type === 'card' || el.type === 'image' || el.type === 'video' || el.id.includes('frame') || el.id.includes('media');
      if (isPrimaryVisual && el.groupId !== 'background') {
        if (!el.panZoom) {
          el.panZoom = { startScale: 1.0, endScale: 1.04 };
        }
        if (!el.animations || !el.animations.some(a => a.type === 'continuous')) {
          el.animations = [
            ...(el.animations || []),
            {
              id: `${el.id}_cont_float`,
              type: 'continuous',
              preset: 'float',
              startTime: el.startTime,
              duration: sceneDuration,
              easing: 'easeInOutQuad',
              params: { intensity: 3 },
            } as any,
          ];
        }
      }

      // 3. Motion Continuity on Ambient Spotlight / Glow Elements
      if (el.id.includes('spotlight') || el.id.includes('glow')) {
        if (!el.animations || !el.animations.some(a => a.type === 'continuous')) {
          el.animations = [
            ...(el.animations || []),
            {
              id: `${el.id}_glow_pulse`,
              type: 'continuous',
              preset: 'glow_pulse',
              startTime: 0,
              duration: sceneDuration,
              easing: 'easeInOutQuad',
              params: { intensity: 1.06 },
            } as any,
          ];
        }
      }

      // 4. Final Composition Integrity:
      // Preserve intentional mid-scene exits ONLY when a subsequent element replaces the element's spatial region.
      // If a foreground element has no spatial successor, ensure it spans to sceneDuration and does not fade out to an empty final frame.
      const isForeground =
        !el.hidden &&
        el.groupId !== 'background' &&
        !el.id.includes('spotlight') &&
        !el.id.includes('glow');

      if (isForeground) {
        const elStart = el.startTime ?? 0;
        const elDur = el.duration ?? (sceneDuration - elStart);
        const elEnd = elStart + elDur;

        const hasSpatialSuccessor = elements.some((other) => {
          if (other.id === el.id || other.hidden || other.groupId === 'background') return false;
          const otherStart = other.startTime ?? 0;
          if (otherStart <= elStart + 0.1) return false;
          const ix1 = Math.max(el.x, other.x);
          const iy1 = Math.max(el.y, other.y);
          const ix2 = Math.min(el.x + el.width, other.x + other.width);
          const iy2 = Math.min(el.y + el.height, other.y + other.height);
          return ix2 > ix1 && iy2 > iy1 && otherStart >= elEnd - 0.4;
        });

        if (!hasSpatialSuccessor) {
          if (elEnd < sceneDuration) {
            el.duration = Number(Math.max(0.2, sceneDuration - elStart).toFixed(3));
          }
          if (el.animation?.exit) {
            delete el.animation.exit;
          }
          if (Array.isArray(el.animations)) {
            const exitPresets = new Set([
              'fade_out',
              'slide_out_up',
              'slide_out_down',
              'slide_out_left',
              'slide_out_right',
              'scale_down',
            ]);
            el.animations = el.animations.filter(
              (a: any) => a.type !== 'exit' && !exitPresets.has(String(a.preset || '').toLowerCase())
            );
          }
        }
      }
    }
  }

  private preventElementCollisions(
    elements: MotionElement[],
    canvasWidth: number,
    canvasHeight: number,
    sceneDuration: number
  ): MotionElement[] {
    const resolved: MotionElement[] = JSON.parse(JSON.stringify(elements));

    // Pass 1: Clamp temporal bounds strictly for both LLM and Fallback
    for (const el of resolved) {
      if (typeof el.startTime !== 'number' || isNaN(el.startTime)) el.startTime = 0;
      el.startTime = Math.max(0, Math.min(sceneDuration - 0.2, el.startTime));

      if (typeof el.duration !== 'number' || isNaN(el.duration) || el.duration <= 0) {
        el.duration = sceneDuration - el.startTime;
      }
      el.duration = Math.max(0.2, Math.min(sceneDuration - el.startTime, el.duration));
    }

    // Pass 2: Filter for GENUINE standalone text elements only (preserving all cards, containers, images, shapes, backgrounds)
    const isTextContent = (el: MotionElement): boolean => {
      if (el.groupId === 'background' || el.id.includes('glow') || el.id.includes('platform') || el.id.includes('spotlight')) return false;
      if (el.type === 'card' || el.type === 'container' || el.type === 'region' || el.type === 'shape' || el.type === 'image' || el.type === 'video') return false;
      if (el.id === 'primary-media-region') return false;
      if ((el as any).parentId) return false;
      const hasText = typeof el.text === 'string' && el.text.trim().length > 0;
      const hasContent = typeof el.content === 'string' && el.content.trim().length > 0;
      return el.type === 'text' || el.type === 'counter' || hasText || hasContent;
    };

    const textEls = resolved.filter(isTextContent);
    textEls.sort((a, b) => a.y - b.y);

    const PADDING_Y = 16;

    for (let i = 0; i < textEls.length; i++) {
      for (let j = i + 1; j < textEls.length; j++) {
        const elA = textEls[i];
        const elB = textEls[j];

        // 1. Strict z-index check: Only elements on the EXACT same visual layer can be considered colliding.
        // Different zIndex represents intentional visual depth stacking (e.g. text layered over a surface or intentional stack)
        const zA = elA.zIndex ?? 1;
        const zB = elB.zIndex ?? 1;
        if (zA !== zB) continue;

        // 2. Preserve parent-child or grouped containers
        if ((elA as any).parentId || (elB as any).parentId) continue;
        if (elA.groupId && elB.groupId && elA.groupId === elB.groupId && elA.groupId !== 'default') continue;

        // 3. Temporal overlap check: do they actually appear at the same time for at least 0.3s?
        const aStart = elA.startTime ?? 0;
        const aDur = elA.duration ?? Math.max(0.2, sceneDuration - aStart);
        const aEnd = aStart + aDur;

        const bStart = elB.startTime ?? 0;
        const bDur = elB.duration ?? Math.max(0.2, sceneDuration - bStart);
        const bEnd = bStart + bDur;

        const coexistingStart = Math.max(aStart, bStart);
        const coexistingEnd = Math.min(aEnd, bEnd);
        const coexistingDuration = coexistingEnd - coexistingStart;
        if (coexistingDuration < 0.3) continue;

        // 4. Spatial 2D Bounding Box Intersection
        const interX1 = Math.max(elA.x, elB.x);
        const interY1 = Math.max(elA.y, elB.y);
        const interX2 = Math.min(elA.x + elA.width, elB.x + elB.width);
        const interY2 = Math.min(elA.y + elA.height, elB.y + elB.height);

        if (interX2 <= interX1 || interY2 <= interY1) continue;

        const interArea = (interX2 - interX1) * (interY2 - interY1);
        const areaA = elA.width * elA.height;
        const areaB = elB.width * elB.height;
        const minArea = Math.min(areaA, areaB);

        // Require substantial area overlap (>= 40% of the smaller text element) to consider it a real clash
        if (minArea <= 0 || (interArea / minArea) < 0.40) continue;

        // Genuine text clash detected: push elB down so both are readable
        const newY = elA.y + elA.height + PADDING_Y;
        elB.y = newY;

        // If pushed past bottom boundary, adjust both proportionally
        if (elB.y + elB.height > canvasHeight - 20) {
          const overflow = (elB.y + elB.height) - (canvasHeight - 20);
          elA.y = Math.max(20, elA.y - Math.round(overflow * 0.5));
          elB.y = Math.max(elA.y + elA.height + PADDING_Y, elB.y - overflow);
        }
      }
    }
    // Apply resolved coordinates back
    for (const textEl of textEls) {
      const target = resolved.find((e) => e.id === textEl.id);
      if (target) {
        target.y = textEl.y;
        target.x = textEl.x;
      }
    }

    return resolved;
  }

  /**
   * Evaluates the capabilities used in the authored scene contract.
   */
  private deriveCapabilities(elements: MotionElement[], spec: any): CodeAuthoredCapability[] {
    const caps: Set<CodeAuthoredCapability> = new Set();
    caps.add('deterministic-seek');
    caps.add('ambient-layered-bg');

    for (const el of elements) {
      if (el.direction === 'rtl' || (el.text && /[\u0600-\u06FF]/.test(el.text))) {
        caps.add('rtl-arabic-shaping');
      }
      if (el.highlightWords && el.highlightWords.length > 0) {
        caps.add('keyword-highlighter');
      }
      if (el.transformAnimation) {
        caps.add('transform-animation');
      }
      if (el.groupId === 'diagram' || el.id.includes('diagram') || el.id.includes('node')) {
        caps.add('svg-diagram-pipeline');
      }
      if (el.type === 'divider' || el.id.includes('divider')) {
        caps.add('moving-divider');
      }
      if (el.type === 'region' || el.id.includes('region') || spec.compositionLayout === 'split_screen_dynamic') {
        caps.add('split-screen-region');
      }
    }

    return Array.from(caps);
  }
}
