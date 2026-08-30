/**
 * AI Core OS: Planner Container
 */

import { AIContextEngine } from './AIContextEngine';
import { AIMemory } from './AIMemory';
import { TelemetryLogger } from './Telemetry';
import { EventBus } from './EventBus';

/**
 * Interface representing the LLM Provider dependency.
 * In the real app, this wraps DeepSeekProvider or others.
 */
export interface ILLMProvider {
  generate(prompt: string, context: any): Promise<any>;
}

import { RuleEngine, IRuleEngine, MaxDensityRule, SafeAreaRule, AssetExistsRule } from './RuleEngine';

export interface PlannerDependencies {
  llm: ILLMProvider;
  contextEngine: AIContextEngine;
  memory: AIMemory;
  eventBus: EventBus;
  ruleEngine: IRuleEngine;
  // artifactRegistry is handled statically or injected
}

/**
 * Dependency Injection Container.
 * Planners request this container instead of instantiating services.
 */
export class PlannerContainer {
  private static instance: PlannerContainer;
  
  public readonly contextEngine: AIContextEngine;
  public readonly memory: AIMemory;
  public readonly eventBus: EventBus;

  // Real LLM Provider implementation would be injected here
  public readonly llm: ILLMProvider;
  
  // Real Rule Engine implementation would be injected here
  public readonly ruleEngine: IRuleEngine;

  private constructor() {
    this.contextEngine = new AIContextEngine();
    this.memory = new AIMemory();
    this.eventBus = new EventBus();
    
    // Smart Mock Implementation for Demo Purposes
    this.llm = {
      generate: async (prompt: string, context: any) => {
        // Simulate LLM delay
        await new Promise(r => setTimeout(r, 800));

        if (prompt.includes('Content Analysis')) {
          return { topic: "Business Growth", intent: "Educational", emotion: "Motivational" };
        }
        if (prompt.includes('Creative Brief')) {
          return { audience: "Entrepreneurs", goal: "Engagement", cta: "Subscribe" };
        }
        if (prompt.includes('Content Strategy')) {
          return { narrativeArc: "Problem -> Solution", hook: "Strong visual question" };
        }
        if (prompt.includes('Creative Strategy')) {
          return { motionStyle: "Rich Motion", pacing: "Fast-paced" };
        }
        if (prompt.includes('Visual Language')) {
          return { primaryColors: ["#FF0000", "#FFFFFF"], typography: "Bold Sans" };
        }
        if (prompt.includes('Motion Plan')) {
          return {
            suggestions: [
              { id: 'ins_1', type: 'visual_moment', startTime: 2, endTime: 4, tokens: { text: "التميز" } },
              { id: 'ins_2', type: 'visual_moment', startTime: 6, endTime: 8, tokens: { text: "ناجح" } },
              { id: 'ins_3', type: 'visual_moment', startTime: 12, endTime: 14, tokens: { text: "مشكلة" } }
            ]
          };
        }
        return {};
      }
    };
    
    const engine = new RuleEngine();
    engine.registerPlugin(new MaxDensityRule());
    engine.registerPlugin(new SafeAreaRule());
    engine.registerPlugin(new AssetExistsRule());
    this.ruleEngine = engine;
  }

  public static getInstance(): PlannerContainer {
    if (!PlannerContainer.instance) {
      PlannerContainer.instance = new PlannerContainer();
    }
    return PlannerContainer.instance;
  }

  public static resetInstance(): void {
    PlannerContainer.instance = new PlannerContainer();
  }

  public getDependencies(): PlannerDependencies {
    return {
      llm: this.llm,
      contextEngine: this.contextEngine,
      memory: this.memory,
      eventBus: this.eventBus,
      ruleEngine: this.ruleEngine
    };
  }
}
