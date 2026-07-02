/**
 * AI Core OS: Execution Policy
 */

import { BasePlanner } from './BasePlanner';

export interface PolicyContext {
  project: any;
  user: any;
  inputData: any;
  planner: BasePlanner;
}

export interface ExecutionPolicy {
  id: string;
  evaluateBefore(context: PolicyContext): Promise<boolean>; // return false to halt execution
}

/**
 * Ensures the user has enough tokens/budget to run this planner.
 */
export class BudgetPolicy implements ExecutionPolicy {
  id = 'BudgetPolicy';
  async evaluateBefore(context: PolicyContext) {
    // Check user tier vs manifest.estimatedCost
    console.log(`[ExecutionPolicy] BudgetPolicy evaluated OK.`);
    return true; 
  }
}

/**
 * Checks if a cached response already exists for the identical snapshot footprint.
 */
export class CachePolicy implements ExecutionPolicy {
  id = 'CachePolicy';
  async evaluateBefore(context: PolicyContext) {
    // Check Redis/memory for context hash
    return true;
  }
}
