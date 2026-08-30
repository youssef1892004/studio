import { BasePlanner } from '../../core/BasePlanner';
import { PlannerManifest } from '../../core/PlannerManifest';
import { ALLOWED_COLOR_PALETTES, ALLOWED_TYPOGRAPHY_SCALES, DESIGN_SAFE_ZONES } from '../../design-tokens';

export interface VisualLanguageOutput {
  theme: string;
  tokens: {
    typography: {
      fontFamily: string;
      titleSize: number;
      bodySize: number;
      subtitleSize: number;
      fontScale: string;
    };
    colorTokens: {
      primary: string;
      secondary: string;
      background: string;
      text: string;
      paletteName: string;
    };
    spacingTokens: string;
    radiusTokens: string;
    safeZones: typeof DESIGN_SAFE_ZONES.landscape;
    iconStyle: 'solid' | 'outline';
  };
}

export class VisualLanguagePlanner extends BasePlanner {
  public get manifest(): PlannerManifest {
    return {
      id: 'muejam-visual-language',
      version: '1.1.0',
      name: 'Visual Language AI',
      description: 'Translates Creative Strategy into strict, accessible Muejam Design Tokens.',
      capabilities: ['VisualLanguageCapability'],
      dependencies: ['creativeStrategy'],
      inputArtifacts: ['creativeStrategy'],
      outputArtifact: 'visualLanguage',
      requiredContext: ['creativeStrategy'],
      schemaVersion: '1.1',
      supportedLanguages: ['en', 'ar'],
      supportedPlatforms: ['web'],
      estimatedCost: 0.003,
      estimatedLatency: 5000
    };
  }

  protected async buildPrompt(contextSnapshot: any): Promise<string> {
    const style = contextSnapshot?.creativeStrategy?.visualStyle || 'Modern Minimalist';
    const lang = contextSnapshot?.language || 'en';

    return `
ROLE: Staff Design Systems Architect.
TASK: Translate the visual style ("${style}") into precise Muejam Design System Tokens.
LANGUAGE: ${lang === 'ar' ? 'Arabic (Cairo/Tajawal, RTL Layouts)' : 'English (Inter/Roboto, LTR Layouts)'}

CONSTRAINTS:
1. Select from approved color palettes: vibrant, corporate, minimal, warm, emerald.
2. Select standard typography scale (title: 28-64px, body: 14-20px, subtitle: 18-28px).
3. Ensure high contrast ratio (> 4.5:1) between text and background.
4. Output must be raw JSON matching the VisualLanguage schema.
`;
  }

  protected async validate(rawOutput: any): Promise<boolean> {
    if (!rawOutput || typeof rawOutput !== 'object') return false;
    return true;
  }

  protected async normalize(rawOutput: any): Promise<VisualLanguageOutput> {
    const paletteKey = (rawOutput?.paletteName || 'vibrant').toLowerCase();
    const palette = (ALLOWED_COLOR_PALETTES as any)[paletteKey] || ALLOWED_COLOR_PALETTES.vibrant;

    return {
      theme: rawOutput?.theme || 'dark_modern',
      tokens: {
        typography: {
          fontFamily: rawOutput?.typography?.fontFamily || 'Inter, Cairo, sans-serif',
          titleSize: Math.min(64, Math.max(28, rawOutput?.typography?.titleSize || 36)),
          bodySize: Math.min(20, Math.max(14, rawOutput?.typography?.bodySize || 16)),
          subtitleSize: Math.min(28, Math.max(18, rawOutput?.typography?.subtitleSize || 22)),
          fontScale: 'standard',
        },
        colorTokens: {
          primary: rawOutput?.colorTokens?.primary || palette.primary,
          secondary: rawOutput?.colorTokens?.secondary || palette.secondary,
          background: rawOutput?.colorTokens?.background || palette.background,
          text: rawOutput?.colorTokens?.text || palette.text,
          paletteName: paletteKey,
        },
        spacingTokens: '16px',
        radiusTokens: '8px',
        safeZones: DESIGN_SAFE_ZONES.landscape,
        iconStyle: 'solid',
      }
    };
  }
}
