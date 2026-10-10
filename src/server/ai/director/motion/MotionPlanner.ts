import { BasePlanner } from '../../core/BasePlanner';
import { PlannerManifest } from '../../core/PlannerManifest';
import { CreativeInsightGenerator } from './services/CreativeInsightGenerator';
import { DecisionBuilder } from './services/DecisionBuilder';
import { ConfidenceCalculator } from './services/ConfidenceCalculator';
import { ImpactEstimator } from './services/ImpactEstimator';
import { RecommendationBuilder } from './services/RecommendationBuilder';

export class MotionPlanner extends BasePlanner {
  // Stateless Services
  private insightGenerator = new CreativeInsightGenerator();
  private decisionBuilder = new DecisionBuilder();
  private confidenceCalculator = new ConfidenceCalculator();
  private impactEstimator = new ImpactEstimator();
  private recommendationBuilder = new RecommendationBuilder();

  public get manifest(): PlannerManifest {
    return {
      id: 'muejam-motion-planner',
      version: '1.0.0',
      name: 'AI Motion Director',
      description: 'Generates specific timeline motion AI decisions.',
      capabilities: ['MotionCapability'],
      dependencies: ['visualLanguage'],
      inputArtifacts: ['visualLanguage'],
      outputArtifact: 'motionPlan',
      requiredContext: ['visualLanguage', 'creativeStrategy', 'transcript'],
      schemaVersion: '1.0',
      supportedLanguages: ['en', 'ar'],
      supportedPlatforms: ['web'],
      estimatedCost: 0.005,
      estimatedLatency: 8000
    };
  }

  protected async buildPrompt(contextSnapshot: any): Promise<string> {
    return `Generate Motion Plan insights based on Visual Language and Transcript.`;
  }

  protected async validate(rawOutput: any): Promise<boolean> {
    return true; 
  }

  /**
   * 1. Extract Insights from LLM raw output
   */
  protected async normalize(rawOutput: any): Promise<any> {
    return this.insightGenerator.generate(rawOutput);
  }

  /**
   * 2. Run Rules per insight, then build decisions
   */
  protected async runRulePipeline(insights: any[], snapshot: any): Promise<{ data: any, report: any }> {
    const report = { hasViolations: false, warnings: [] as string[] };
    const validInsights = [];

    // Filter insights through the Rule Middleware Pipeline
    for (const insight of insights) {
      const { report: ruleReport } = await this.deps.ruleEngine.runRules(insight, snapshot);
      if (!ruleReport.hasViolations) {
        validInsights.push(insight);
      }
      if (ruleReport.warnings && ruleReport.warnings.length > 0) {
        report.warnings.push(...ruleReport.warnings);
      }
    }

    // Pass valid insights to remaining services
    const decisions = this.decisionBuilder.build(validInsights);
    
    // Process final decision objects
    const finalDecisions = decisions.map(decision => {
      const confidence = this.confidenceCalculator.calculate([decision]);
      const estimatedBenefit = this.impactEstimator.calculate([decision]);
      const recommendations = this.recommendationBuilder.build([decision]);

      return {
        ...decision,
        confidence,
        estimatedBenefit,
        ...recommendations
      };
    });

    return { data: { decisions: finalDecisions }, report };
  }
}
