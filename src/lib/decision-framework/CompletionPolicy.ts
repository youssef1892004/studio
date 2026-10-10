import { DecisionSummary } from "./types";

export interface CompletionPolicy {
  isComplete(summary: DecisionSummary): boolean;
}

export class StrictCompletionPolicy implements CompletionPolicy {
  isComplete(summary: DecisionSummary): boolean {
    return summary.pending === 0;
  }
}

export class ThresholdCompletionPolicy implements CompletionPolicy {
  constructor(private minPercentage: number = 80) {}

  isComplete(summary: DecisionSummary): boolean {
    const total = summary.approved + summary.rejected + summary.skipped + summary.pending;
    if (total === 0) return false;
    const reviewed = total - summary.pending;
    return (reviewed / total) * 100 >= this.minPercentage;
  }
}

export class ManualCompletionPolicy implements CompletionPolicy {
  isComplete(summary: DecisionSummary): boolean {
    // Explicit completion is handled externally via a specific action
    return false;
  }
}
