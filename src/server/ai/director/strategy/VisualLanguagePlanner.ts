import { BasePlanner } from '../../core/BasePlanner';
import { PlannerManifest } from '../../core/PlannerManifest';

export class VisualLanguagePlanner extends BasePlanner {
  public get manifest(): PlannerManifest {
    return {
      id: 'muejam-visual-language',
      version: '1.0.0',
      name: 'Visual Language AI',
      description: 'Translates Creative Strategy into strict Design Tokens.',
      capabilities: ['VisualLanguageCapability'],
      dependencies: ['creativeStrategy'],
      inputArtifacts: ['creativeStrategy'],
      outputArtifact: 'visualLanguage',
      requiredContext: ['creativeStrategy'],
      schemaVersion: '1.0',
      supportedLanguages: ['en', 'ar'],
      supportedPlatforms: ['web'],
      estimatedCost: 0.003,
      estimatedLatency: 5000
    };
  }

  protected async buildPrompt(contextSnapshot: any): Promise<string> {
    return `Generate precise Design Tokens (Typography, Colors, Spacing, Radius, Shadows).`;
  }

  protected async validate(rawOutput: any): Promise<boolean> {
    return true; 
  }

  protected async normalize(rawOutput: any): Promise<any> {
    return {
      tokens: {
        typography: 'Inter',
        colorTokens: { primary: '#FF0000', secondary: '#00FF00' },
        spacingTokens: 'sm',
        radiusTokens: '8px',
        strokeTokens: '1px solid #ddd',
        shadowTokens: 'none',
        iconStyle: 'solid'
      }
    };
  }
}
