import { v4 as uuidv4 } from 'uuid';
import { MotionGraphicsDocument, MotionElement, EasingType, AnimationType, MotionArtDirection } from '../../../lib/motion-graphics/types';
import { compileMotionGraphicsDocument } from '../../../lib/motion-graphics/compiler';
import { BUILTIN_MOTION_TEMPLATES } from '../../../lib/motion-graphics/templates';
import { AISceneAuthorService, ART_DIRECTIONS } from './ai-scene-author.service';

export interface GenerateMotionSceneRequest {
  prompt: string;
  duration?: number;
  aspectRatio?: '16:9' | '9:16' | '1:1';
  templateId?: string;
  primaryColor?: string;
  accentColor?: string;
  brandName?: string;
  isCodeAuthored?: boolean;
  language?: 'ar' | 'en';
  referenceStyle?: string;
  assets?: Array<{ url: string; name?: string; type?: string }>;
}

export interface GenerateMotionSceneResult {
  document: MotionGraphicsDocument;
  artDirection?: MotionArtDirection;
  html: string;
  css: string;
  js: string;
  compiledHtml: string;
  designConcept?: string;
  capabilitiesUsed?: string[];
  elementCount?: number;
  providerUsed?: 'deepseek-chat' | 'semantic_creative_synthesis' | 'builtin_template';
  providerNote?: string;
}

export class MotionGeneratorService {
  private aiAuthorService: AISceneAuthorService;

  constructor() {
    this.aiAuthorService = new AISceneAuthorService();
  }

  /**
   * Generates a genuinely new, scene-specific animated design (Phase 7E)
   * or adapts a template if explicitly requested by templateId.
   */
  public async generateScene(request: GenerateMotionSceneRequest): Promise<GenerateMotionSceneResult> {
    const targetDuration = Math.min(30, Math.max(2, request.duration || 10.0));
    const aspectRatio = request.aspectRatio || '16:9';
    const width = aspectRatio === '9:16' ? 1080 : aspectRatio === '1:1' ? 1080 : 1920;
    const height = aspectRatio === '9:16' ? 1920 : aspectRatio === '1:1' ? 1080 : 1080;

    // 1. Genuine AI Scene Authoring (Phase 7E Default)
    // If not explicitly requesting a pre-baked static template, generate a novel bespoke scene
    if (request.isCodeAuthored || !request.templateId || request.prompt?.trim().length > 0) {
      const authored = await this.aiAuthorService.authorScene({
        prompt: request.prompt || 'مشهد موشن جرافيك إبداعي احترافي',
        duration: targetDuration,
        aspectRatio,
        language: request.language,
        primaryColor: request.primaryColor,
        accentColor: request.accentColor,
        referenceStyle: request.referenceStyle,
        assets: request.assets,
      });

      return {
        document: authored.document,
        artDirection: authored.artDirection,
        html: authored.html,
        css: authored.css,
        js: authored.js,
        compiledHtml: authored.fullDocument,
        designConcept: authored.designConcept,
        capabilitiesUsed: authored.capabilitiesUsed,
        elementCount: authored.elementCount,
        providerUsed: authored.providerUsed,
        providerNote: authored.providerNote,
      };
    }

    // 2. Fallback: If a specific built-in template was explicitly requested
    let baseDoc: MotionGraphicsDocument | null = null;
    if (request.templateId) {
      const tmpl = BUILTIN_MOTION_TEMPLATES.find((t) => t.id === request.templateId);
      if (tmpl) {
        baseDoc = JSON.parse(JSON.stringify(tmpl.defaultDoc));
      }
    }

    if (!baseDoc) {
      baseDoc = JSON.parse(JSON.stringify(BUILTIN_MOTION_TEMPLATES[0].defaultDoc));
    }

    baseDoc!.id = uuidv4();
    baseDoc!.duration = targetDuration;
    baseDoc!.width = width;
    baseDoc!.height = height;
    baseDoc!.aspectRatio = aspectRatio;

    const compiled = compileMotionGraphicsDocument(baseDoc!);

    return {
      document: baseDoc!,
      artDirection: ART_DIRECTIONS.dark_teal_technical,
      html: compiled.html,
      css: compiled.css,
      js: compiled.js,
      compiledHtml: compiled.fullDocument,
      designConcept: 'قالب حركة مخصص من مكتبة القوالب.',
      capabilitiesUsed: ['deterministic-seek'],
      elementCount: baseDoc!.elements.length,
      providerUsed: 'builtin_template',
      providerNote: 'Selected from built-in template library',
    };
  }
}
