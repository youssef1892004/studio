export type DecisionStatus = "approved" | "rejected" | "skipped" | "pending";

export interface DecisionHistoryRecord {
  status: DecisionStatus;
  timestamp: string;
}

export interface DecisionRecord {
  decisionId: string;
  status: DecisionStatus;
  history: DecisionHistoryRecord[];
  user: string;
}

export interface DecisionSummary {
  approved: number;
  rejected: number;
  skipped: number;
  pending: number;
}

export interface DirectorReview {
  id: string;
  type: "directorReview";
  sourcePlanId: string;
  workflowId?: string;
  workflowRunId?: string;
  schemaVersion: "1.0";
  plannerVersion: string;
  reviewVersion: number;
  startedAt: string;
  completedAt?: string;
  status: "IN_PROGRESS" | "COMPLETED";
  summary: DecisionSummary;
  decisions: DecisionRecord[];
}

export interface UIDecision {
  id: string;
  target: string[];
  reason: string;
  evidence?: string[];
  confidence: {
    overall: number;
    semantic?: number;
    rules?: number;
    history?: number;
  };
  recommendations: any[];
  status: DecisionStatus;
}

export interface DecisionProvider {
  getPendingDecisions(): UIDecision[];
  getAllDecisions(): UIDecision[];
  approve(decisionId: string, userId: string): Promise<void>;
  reject(decisionId: string, userId: string): Promise<void>;
  skip(decisionId: string, userId: string): Promise<void>;
  undo(decisionId: string, userId: string): Promise<void>;
  getSummary(): DecisionSummary;
}
