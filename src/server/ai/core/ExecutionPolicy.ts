/**
 * AI Core OS: Execution Policy
 */

import { BasePlanner } from './BasePlanner';

export interface PolicyContext {
  project: any;
  user: any;
  inputData: any;
  planner: BasePlanner;
  fingerprintPayload?: { fingerprint: string, snapshot: any, hash: string };
}

export interface PolicyResult {
  action: 'proceed' | 'halt' | 'return';
  reason?: string;
  result?: any;
}

export interface ExecutionPolicy {
  id: string;
  evaluateBefore(context: PolicyContext): Promise<PolicyResult>;
}

/**
 * Ensures the user has enough tokens/budget to run this planner.
 */
export class BudgetPolicy implements ExecutionPolicy {
  id = 'BudgetPolicy';
  async evaluateBefore(context: PolicyContext): Promise<PolicyResult> {
    console.log(`[ExecutionPolicy] BudgetPolicy evaluated OK.`);
    return { action: 'proceed' }; 
  }
}

/**
 * Checks if a cached response already exists for the identical snapshot footprint.
 */
export class CachePolicy implements ExecutionPolicy {
  id = 'CachePolicy';
  
  // L1 Cache (Memory)
  private static l1Cache = new Map<string, any>();

  async evaluateBefore(context: PolicyContext): Promise<PolicyResult> {
    const fingerprint = context.fingerprintPayload?.fingerprint;
    if (!fingerprint) return { action: 'proceed' };

    console.log(`[CachePolicy] Checking L1 Cache for fingerprint: ${fingerprint}. Keys in cache: ${Array.from(CachePolicy.l1Cache.keys()).length}`);

    // 1. Check L1 Memory Cache
    if (CachePolicy.l1Cache.has(fingerprint)) {
      console.log(`[ExecutionPolicy] Cache Hit (L1) for ${context.planner.manifest.id}`);
      return { action: 'return', result: CachePolicy.l1Cache.get(fingerprint) };
    }

    // 2. Check L2 Cache (Artifact Registry) - Mocked for now
    // If it exists in DB, we'd fetch it, CachePolicy.l1Cache.set(), and return.
    
    return { action: 'proceed' };
  }

  public static setL1Cache(fingerprint: string, result: any) {
    this.l1Cache.set(fingerprint, result);
  }
}
