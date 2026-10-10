import { IArtifactStore, RegisterArtifactParams } from './IArtifactStore';
import { AIArtifact, CurrentSelections, AIUsageEvent, CurrentWorkflow } from '../ai-artifacts';
import { emitProjectEvent } from '../project-events';

export class MemoryArtifactStore implements IArtifactStore {
  readonly storeType: string = 'memory';

  async saveArtifact(params: RegisterArtifactParams): Promise<AIArtifact | null> {
    const { 
      project, token, type, model, source, metadata, createdBy, 
      parentId, derivedFrom, dependsOn, edges, 
      createdFromPlanner, plannerVersion, promptVersion, schemaVersion, contextVersion, fingerprint,
      usage, workflow 
    } = params;
    
    if (!project || !project.id) return null;
    
    const currentBlocksJson = project.blocks_json || {};
    const artifacts: AIArtifact[] = currentBlocksJson.aiArtifacts || [];
    const currentSelections: CurrentSelections = currentBlocksJson.currentSelections || {};
    
    const newArtifact: AIArtifact = {
      id: crypto.randomUUID(),
      type,
      version: artifacts.filter(a => a.type === type).length + 1,
      status: 'completed',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      model,
      source,
      parentId,
      derivedFrom,
      createdBy,
      dependsOn,
      edges,
      createdFromPlanner,
      plannerVersion,
      promptVersion,
      schemaVersion,
      contextVersion,
      fingerprint,
      metadata
    };
    
    // Append new artifact
    const nextArtifacts = [...artifacts, newArtifact];
    
    // Update selections
    const nextSelections: CurrentSelections = { ...currentSelections };
    if (type === 'transcript') nextSelections.transcriptId = newArtifact.id;
    if (type === 'audit') nextSelections.auditId = newArtifact.id;
    if (type === 'rewrite') nextSelections.rewriteId = newArtifact.id;
    if (type === 'voice') nextSelections.voiceId = newArtifact.id;
    if (type === 'scene') nextSelections.sceneId = newArtifact.id;
    if (type === 'creativeBrief') nextSelections.creativeBriefId = newArtifact.id;
    if (type === 'contentStrategy') nextSelections.contentStrategyId = newArtifact.id;
    if (type === 'creativeStrategy') nextSelections.creativeStrategyId = newArtifact.id;
    if (type === 'visualLanguage') nextSelections.visualLanguageId = newArtifact.id;
    if (type === 'motionPlan') nextSelections.motionPlanId = newArtifact.id;
    if (type === 'directorReview') nextSelections.directorReviewId = newArtifact.id;
    if (type === 'motionAssets') nextSelections.motionAssetsId = newArtifact.id;
    if (type === 'timelinePlan') nextSelections.timelinePlanId = newArtifact.id;

    // AI Usage
    const events: AIUsageEvent[] = currentBlocksJson.aiUsageEvents || [];
    let nextUsageEvents = events;
    if (usage) {
      const newEvent: AIUsageEvent = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        ...usage
      };
      nextUsageEvents = [newEvent, ...events];
    }

    // Current Workflow
    const currentWorkflow: CurrentWorkflow = currentBlocksJson.currentWorkflow || {
      stage: 'IMPORT',
      operationId: '',
      state: 'COMPLETED'
    };
    
    const nextWorkflow = workflow ? { ...currentWorkflow, ...workflow } : currentWorkflow;

    const nextBlocksJson = {
      ...currentBlocksJson,
      aiArtifacts: nextArtifacts,
      currentSelections: nextSelections,
      currentWorkflow: nextWorkflow,
      ...(usage && { aiUsageEvents: nextUsageEvents })
    };
    
    project.blocks_json = nextBlocksJson;

    // Emit event directly if needed based on type
    if (type === 'audit') {
      await emitProjectEvent('audit_completed', { score: metadata.overallScore, artifactId: newArtifact.id }, project, token);
    } else if (type === 'rewrite') {
      await emitProjectEvent('rewrite_created', { rewriteId: newArtifact.id, mode: metadata.mode }, project, token);
    } else if (type === 'transcript') {
      await emitProjectEvent('transcript_generated', { text: metadata.text, artifactId: newArtifact.id }, project, token);
    }

    return newArtifact;
  }

  async updateStatus(
    project: any,
    token: string | null,
    artifactId: string,
    newStatus: AIArtifact['status']
  ): Promise<void> {
    if (!project || !project.id) return;
    const currentBlocksJson = project.blocks_json || {};
    const artifacts: AIArtifact[] = currentBlocksJson.aiArtifacts || [];
    let artifactType: AIArtifact['type'] | undefined;
    
    const nextArtifacts = artifacts.map(a => {
      if (a.id === artifactId) {
        artifactType = a.type;
        return { ...a, status: newStatus, updatedAt: new Date().toISOString() };
      }
      return a;
    });

    const currentSelections: CurrentSelections = currentBlocksJson.currentSelections || {};
    const nextSelections: CurrentSelections = { ...currentSelections };
    
    if (newStatus === 'approved' && artifactType) {
      if (artifactType === 'rewrite') nextSelections.rewriteId = artifactId;
      if (artifactType === 'voice') nextSelections.voiceId = artifactId;
    }

    const nextBlocksJson = {
      ...currentBlocksJson,
      aiArtifacts: nextArtifacts,
      currentSelections: nextSelections
    };
    project.blocks_json = nextBlocksJson;
  }
}
