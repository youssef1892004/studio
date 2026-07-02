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

/**
 * Interface representing the Rules Engine dependency.
 */
export interface IRuleEngine {
  runRules(data: any, context: any): Promise<{ data: any, report: any }>;
}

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
    
    // Stub implementations for demonstration of dependency injection
    this.llm = {
      generate: async () => ({})
    };
    
    this.ruleEngine = {
      runRules: async (data) => ({ data, report: {} })
    };
  }

  public static getInstance(): PlannerContainer {
    if (!PlannerContainer.instance) {
      PlannerContainer.instance = new PlannerContainer();
    }
    return PlannerContainer.instance;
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
