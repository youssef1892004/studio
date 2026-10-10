/**
 * AI Core OS: Planner Registry
 */

import { BasePlanner } from './BasePlanner';
import { AICapability } from './PlannerManifest';

export class PlannerRegistry {
  private static instance: PlannerRegistry;
  private planners: Map<string, BasePlanner> = new Map();

  private constructor() {}

  public static getInstance(): PlannerRegistry {
    if (!PlannerRegistry.instance) {
      PlannerRegistry.instance = new PlannerRegistry();
    }
    return PlannerRegistry.instance;
  }

  public register(planner: BasePlanner): void {
    const manifest = planner.manifest;
    // Key format: id@version
    const key = `${manifest.id}@${manifest.version}`;
    this.planners.set(key, planner);
    console.log(`[PlannerRegistry] Registered Planner: ${key}`);
  }

  public unregister(id: string, version: string): void {
    this.planners.delete(`${id}@${version}`);
  }

  public find(id: string, version: string): BasePlanner | undefined {
    return this.planners.get(`${id}@${version}`);
  }

  public findByCapability(capability: AICapability): BasePlanner[] {
    return Array.from(this.planners.values()).filter(p => 
      p.manifest.capabilities.includes(capability)
    );
  }
  
  public getAll(): BasePlanner[] {
    return Array.from(this.planners.values());
  }
}
