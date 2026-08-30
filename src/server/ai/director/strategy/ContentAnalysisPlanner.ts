import { BasePlanner } from '../../core/BasePlanner';
import { PlannerManifest } from '../../core/PlannerManifest';

export interface ContentAnalysisInput {
  transcript: string;
  language?: string;
  durationSeconds?: number;
  targetPlatform?: string;
  targetAudience?: string;
  knowledgeGraph?: any;
}

export interface ContentAnalysisOutput {
  topic: string;
  persona: string;
  intent: 'educational' | 'promotional' | 'entertainment' | 'storytelling' | 'thought_leadership';
  emotion: string;
  painPoints: string[];
  hook: string;
  cta: string;
  keywords: string[];
  keyTakeaways: string[];
  confidence: number;
}

export class ContentAnalysisPlanner extends BasePlanner {
  public get manifest(): PlannerManifest {
    return {
      id: 'muejam-content-analysis',
      version: '1.1.0',
      name: 'Content Analysis AI',
      description: 'Extracts deep insights (Hooks, Persona, Intent, Pain Points, CTA) from content transcript and knowledge graph.',
      capabilities: ['AuditCapability'],
      dependencies: ['transcript'],
      inputArtifacts: [],
      outputArtifact: 'contentAnalysis',
      requiredContext: ['transcript'],
      schemaVersion: '1.1',
      supportedLanguages: ['en', 'ar'],
      supportedPlatforms: ['web', 'youtube', 'tiktok', 'instagram', 'linkedin'],
      estimatedCost: 0.001,
      estimatedLatency: 3000
    };
  }

  protected async buildPrompt(contextSnapshot: any): Promise<string> {
    const transcript = contextSnapshot?.transcript || '';
    const platform = contextSnapshot?.targetPlatform || 'general';
    const lang = contextSnapshot?.language || 'auto';

    return `
ROLE: Staff-Level Content Strategy Auditor.
TASK: Analyze the provided transcript with highest semantic precision.

CONTEXT:
- Platform: ${platform}
- Target Language: ${lang}
- Transcript: "${transcript}"

STRICT CONSTRAINTS & REQUIREMENTS:
1. Extract the core Topic, primary Persona, content Intent, dominant Emotion, Pain Points, Hook, and Call to Action (CTA).
2. Intent must be one of: "educational", "promotional", "entertainment", "storytelling", "thought_leadership".
3. Hook must be the most compelling opening sentence or question. If the transcript has no hook, formulate the best possible hook for this content.
4. Output must strictly match JSON format without markdown code blocks.
`;
  }

  protected async validate(rawOutput: any): Promise<boolean> {
    if (!rawOutput || typeof rawOutput !== 'object') return false;
    const required = ['topic', 'persona', 'intent', 'hook', 'cta'];
    for (const field of required) {
      if (!rawOutput[field] || typeof rawOutput[field] !== 'string') return false;
    }
    return true;
  }

  protected async normalize(rawOutput: any): Promise<ContentAnalysisOutput> {
    const validIntents = ['educational', 'promotional', 'entertainment', 'storytelling', 'thought_leadership'];
    let intent = (rawOutput?.intent || 'educational').toLowerCase();
    if (!validIntents.includes(intent)) {
      intent = 'educational';
    }

    return {
      topic: rawOutput?.topic || 'General Knowledge',
      persona: rawOutput?.persona || 'Target Audience',
      intent: intent as any,
      emotion: rawOutput?.emotion || 'Engaging',
      painPoints: Array.isArray(rawOutput?.painPoints) ? rawOutput.painPoints : (rawOutput?.painPoints ? [String(rawOutput.painPoints)] : []),
      hook: rawOutput?.hook || 'Discover how to improve your workflow today.',
      cta: rawOutput?.cta || 'Watch more and subscribe.',
      keywords: Array.isArray(rawOutput?.keywords) ? rawOutput.keywords : [],
      keyTakeaways: Array.isArray(rawOutput?.keyTakeaways) ? rawOutput.keyTakeaways : [],
      confidence: typeof rawOutput?.confidence === 'number' ? Math.min(1, Math.max(0, rawOutput.confidence)) : 0.95,
    };
  }
}
