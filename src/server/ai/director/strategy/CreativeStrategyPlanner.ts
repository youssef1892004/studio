import { BasePlanner } from '../../core/BasePlanner';
import { PlannerManifest } from '../../core/PlannerManifest';

export class CreativeStrategyPlanner extends BasePlanner {
  public get manifest(): PlannerManifest {
    return {
      id: 'muejam-creative-strategy',
      version: '1.0.0',
      name: 'Creative Strategy AI',
      description: 'Defines Visual, Motion, Narrative, and Emphasis styles.',
      capabilities: ['CreativeStrategyCapability'],
      dependencies: ['contentStrategy'],
      inputArtifacts: ['contentStrategy'],
      outputArtifact: 'creativeStrategy',
      requiredContext: ['contentStrategy'],
      schemaVersion: '1.0',
      supportedLanguages: ['en', 'ar'],
      supportedPlatforms: ['web'],
      estimatedCost: 0.003,
      estimatedLatency: 5000
    };
  }

  protected async buildPrompt(contextSnapshot: any): Promise<string> {
    return `Generate Visual Style, Motion Style, Narrative Style, Emphasis Style based on Content Strategy.`;
  }

  protected async validate(rawOutput: any): Promise<boolean> {
    return true; 
  }

  protected async normalize(rawOutput: any): Promise<any> {
    if (rawOutput && Object.keys(rawOutput).length > 0) return rawOutput;
    return {
      visualStyle: 'Minimalist',
      motionStyle: 'Snappy',
      narrativeStyle: 'Direct',
      emphasisStyle: 'Highlight text'
    };
  }
}
