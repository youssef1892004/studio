import { BasePlanner } from '../../core/BasePlanner';
import { PlannerManifest } from '../../core/PlannerManifest';

export class ContentStrategyPlanner extends BasePlanner {
  public get manifest(): PlannerManifest {
    return {
      id: 'muejam-content-strategy',
      version: '1.0.0',
      name: 'Content Strategy AI',
      description: 'Generates the narrative structure.',
      capabilities: ['ContentStrategyCapability'],
      dependencies: ['creativeBrief'],
      inputArtifacts: ['creativeBrief'],
      outputArtifact: 'contentStrategy',
      requiredContext: ['creativeBrief'],
      schemaVersion: '1.0',
      supportedLanguages: ['en', 'ar'],
      supportedPlatforms: ['web'],
      estimatedCost: 0.002,
      estimatedLatency: 4000
    };
  }

  protected async buildPrompt(contextSnapshot: any): Promise<string> {
    return `Define the Content Structure (Hook, Problem, Value, Proof, CTA).`;
  }

  protected async validate(rawOutput: any): Promise<boolean> {
    return true; 
  }

  protected async normalize(rawOutput: any): Promise<any> {
    if (rawOutput && Object.keys(rawOutput).length > 0) return rawOutput;
    return {
      structure: {
        hook: 'Did you know...',
        problem: 'Editing takes hours.',
        value: 'AI does it in seconds.',
        proof: 'See this demo.',
        cta: 'Click the link.'
      }
    };
  }
}
