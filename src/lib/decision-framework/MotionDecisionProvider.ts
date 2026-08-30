import { DecisionProvider, UIDecision, DecisionSummary, DecisionStatus, DirectorReview, DecisionRecord } from "./types";
import { ArtifactRegistry } from "../artifact-registry";

export class MotionDecisionProvider implements DecisionProvider {
  private project: any;
  private token: string;
  private motionPlan: any;
  private directorReview: DirectorReview | null = null;
  private onUpdate: () => void;

  constructor(project: any, token: string, motionPlanArtifact: any, directorReviewArtifact: any | null, onUpdate: () => void) {
    this.project = project;
    this.token = token;
    this.motionPlan = motionPlanArtifact?.metadata || { decisions: [] };
    this.directorReview = directorReviewArtifact?.metadata || null;
    this.onUpdate = onUpdate;
  }

  private ensureDirectorReviewInitialized(userId: string) {
    if (!this.directorReview) {
      this.directorReview = {
        id: crypto.randomUUID(),
        type: "directorReview",
        sourcePlanId: this.motionPlan.id || "unknown", // Depending on motion plan structure
        schemaVersion: "1.0",
        plannerVersion: "motion-planner@1.0",
        reviewVersion: 1,
        startedAt: new Date().toISOString(),
        status: "IN_PROGRESS",
        summary: {
          approved: 0,
          rejected: 0,
          skipped: 0,
          pending: this.motionPlan.decisions?.length || 0
        },
        decisions: []
      };
    }
  }

  private async commitState() {
    if (!this.directorReview) return;
    
    // Calculate summary
    const total = this.motionPlan.decisions?.length || 0;
    let approved = 0, rejected = 0, skipped = 0;
    for (const d of this.directorReview.decisions) {
      if (d.status === "approved") approved++;
      if (d.status === "rejected") rejected++;
      if (d.status === "skipped") skipped++;
    }
    
    this.directorReview.summary = {
      approved,
      rejected,
      skipped,
      pending: total - (approved + rejected + skipped)
    };

    // If all are completed, we could check CompletionPolicy, but for now just register it.
    await ArtifactRegistry.register({
      project: this.project,
      token: this.token,
      type: "directorReview",
      model: "system",
      source: "MotionDecisionProvider",
      createdBy: "user",
      metadata: this.directorReview,
      // derivedFrom: motionPlanArtifact.id
    });
    
    this.onUpdate();
  }

  private async updateDecisionStatus(decisionId: string, status: DecisionStatus, userId: string) {
    this.ensureDirectorReviewInitialized(userId);
    
    let decisionRecord = this.directorReview!.decisions.find(d => d.decisionId === decisionId);
    if (!decisionRecord) {
      decisionRecord = {
        decisionId,
        status: "pending",
        history: [],
        user: userId
      };
      this.directorReview!.decisions.push(decisionRecord);
    }

    const timestamp = new Date().toISOString();
    
    // Add current status to history
    decisionRecord.history.push({
      status: decisionRecord.status,
      timestamp
    });

    decisionRecord.status = status;
    decisionRecord.user = userId;

    await this.commitState();
  }

  public getAllDecisions(): UIDecision[] {
    const rawDecisions = this.motionPlan.decisions || [];
    
    return rawDecisions.map((raw: any) => {
      const reviewRecord = this.directorReview?.decisions.find(d => d.decisionId === raw.decisionId);
      
      // Attempt to extract evidence from raw reason or metadata
      const evidence = [];
      if (raw.confidence > 0.9) evidence.push("High model confidence");
      if (raw.reason?.includes("keyword")) evidence.push("Keyword Match");
      
      return {
        id: raw.decisionId || crypto.randomUUID(),
        target: raw.target ? [raw.target] : [],
        reason: raw.reason || "No reason provided",
        evidence,
        confidence: {
          overall: Math.round((raw.confidence || 0) * 100),
          semantic: Math.round((raw.confidence || 0) * 100),
          rules: 100,
          history: 80
        },
        recommendations: raw.recommendations || [],
        status: reviewRecord?.status || "pending"
      };
    });
  }

  public getPendingDecisions(): UIDecision[] {
    return this.getAllDecisions().filter(d => d.status === "pending");
  }

  public async approve(decisionId: string, userId: string): Promise<void> {
    await this.updateDecisionStatus(decisionId, "approved", userId);
  }

  public async reject(decisionId: string, userId: string): Promise<void> {
    await this.updateDecisionStatus(decisionId, "rejected", userId);
  }

  public async skip(decisionId: string, userId: string): Promise<void> {
    await this.updateDecisionStatus(decisionId, "skipped", userId);
  }

  public async undo(decisionId: string, userId: string): Promise<void> {
    if (!this.directorReview) return;
    
    const decisionRecord = this.directorReview.decisions.find(d => d.decisionId === decisionId);
    if (!decisionRecord || decisionRecord.history.length === 0) return;

    // Pop the last history state
    const lastState = decisionRecord.history.pop()!;
    decisionRecord.status = lastState.status;
    decisionRecord.user = userId;

    await this.commitState();
  }

  public getSummary(): DecisionSummary {
    if (this.directorReview) return this.directorReview.summary;
    return {
      approved: 0,
      rejected: 0,
      skipped: 0,
      pending: this.motionPlan.decisions?.length || 0
    };
  }
}
