import { BasePlanner } from '../../core/BasePlanner';
import { PlannerManifest } from '../../core/PlannerManifest';

export class CreativeBriefPlanner extends BasePlanner {
  public get manifest(): PlannerManifest {
    return {
      id: 'muejam-creative-brief',
      version: '1.0.0',
      name: 'Creative Brief Generator',
      description: 'Generates the formal Creative Brief from Content Analysis.',
      capabilities: ['CreativeBriefCapability'],
      dependencies: ['contentAnalysis'],
      inputArtifacts: ['contentAnalysis'],
      outputArtifact: 'creativeBrief',
      requiredContext: ['contentAnalysis'],
      schemaVersion: '1.0',
      supportedLanguages: ['en', 'ar'],
      supportedPlatforms: ['web'],
      estimatedCost: 0.002,
      estimatedLatency: 4000
    };
  }

  protected async buildPrompt(contextSnapshot: any): Promise<string> {
    return `Generate a Creative Brief containing goal, audience, painPoints, desiredOutcome, creatorIntent, primaryCTA, secondaryCTA, successMetric, riskLevel based on Content Analysis.`;
  }

  protected async validate(rawOutput: any): Promise<boolean> {
    return true; // Stub
  }

  protected async normalize(rawOutput: any): Promise<any> {
    if (rawOutput && Object.keys(rawOutput).length > 0) return rawOutput;
    return {
      goal: 'Educate audience on AI',
      audience: 'Content Creators',
      painPoints: ['Slow rendering'],
      desiredOutcome: 'Increased engagement',
      creatorIntent: 'Informative',
      primaryCTA: 'Subscribe',
      secondaryCTA: 'Like',
      successMetric: 'Watch time',
      riskLevel: 'Low'
    };
  }
}
