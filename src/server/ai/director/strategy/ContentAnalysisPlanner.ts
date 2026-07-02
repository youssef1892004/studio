import { BasePlanner } from '../../core/BasePlanner';
import { PlannerManifest } from '../../core/PlannerManifest';

export class ContentAnalysisPlanner extends BasePlanner {
  public get manifest(): PlannerManifest {
    return {
      id: 'muejam-content-analysis',
      version: '1.0.0',
      name: 'Content Analysis AI',
      description: 'Extracts deep insights (Hooks, Persona, Intent) from the Knowledge Graph.',
      capabilities: ['AuditCapability'], // Using an existing or loosely fit capability
      dependencies: ['transcript'],
      inputArtifacts: [],
      outputArtifact: 'contentAnalysis',
      requiredContext: ['transcript', 'knowledgeGraph'],
      schemaVersion: '1.0',
      supportedLanguages: ['en', 'ar'],
      supportedPlatforms: ['web'],
      estimatedCost: 0.001,
      estimatedLatency: 3000
    };
  }

  protected async buildPrompt(contextSnapshot: any): Promise<string> {
    return `Extract Topic, Pain Point, Hook, CTA, Persona, Keywords, Objections, Intent, Emotion from the provided transcript and Knowledge Graph.`;
  }

  protected async validate(rawOutput: any): Promise<boolean> {
    return true; // Stub
  }

  protected async normalize(rawOutput: any): Promise<any> {
    // Stub structural return matching the schema
    return {
      topic: 'Technology',
      persona: 'Beginners',
      intent: 'Educational',
      emotion: 'Excited',
      painPoints: ['Too much manual work'],
      hook: 'Tired of manual video editing?',
      cta: 'Try Muejam Studio'
    };
  }
}
