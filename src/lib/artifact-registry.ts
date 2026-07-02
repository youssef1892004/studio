import { executeGraphQL, UPDATE_PROJECT_BLOCKS } from '@/lib/graphql';
import { emitProjectEvent } from './project-events';
import { AIArtifact, ArtifactType, CurrentSelections, AIUsageEvent, CurrentWorkflow } from './ai-artifacts';

export class ArtifactRegistry {
  /**
   * Registers a new AI Artifact and updates the project's current selections.
   */
  static async register(
    params: {
      project: any;
      token: string | null;
      type: ArtifactType;
      model: string;
      source: string;
      metadata: any;
      createdBy: 'user' | 'ai';
      parentId?: string;
      derivedFrom?: string;
      dependsOn?: string[];
      edges?: AIArtifact['edges'];
      createdFromPlanner?: string;
      plannerVersion?: string;
      promptVersion?: string;
      schemaVersion?: string;
      contextVersion?: string;
      fingerprint?: string;
      usage?: Omit<AIUsageEvent, 'id' | 'createdAt'>;
      workflow?: Partial<CurrentWorkflow>;
    }
  ) {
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
    const nextSelections = { ...currentSelections };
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

    // Persist
    if (token) {
      try {
        await executeGraphQL({
          query: UPDATE_PROJECT_BLOCKS,
          variables: { id: project.id, blocks_json: project.blocks_json },
          headers: { Authorization: `Bearer ${token}` }
        });
      } catch (e) {
        console.error(`[ArtifactRegistry] Failed to persist ${type}:`, e);
      }
    }
    
    return newArtifact;
  }

  /**
   * Updates an existing AI Artifact status (e.g. rewrite -> approved)
   */
  static async updateStatus(
    project: any,
    token: string | null,
    artifactId: string,
    newStatus: AIArtifact['status']
  ) {
    if (!project || !project.id) return;
    const currentBlocksJson = project.blocks_json || {};
    const artifacts: AIArtifact[] = currentBlocksJson.aiArtifacts || [];
    let artifactType: ArtifactType | undefined;
    
    const nextArtifacts = artifacts.map(a => {
      if (a.id === artifactId) {
        artifactType = a.type;
        return { ...a, status: newStatus, updatedAt: new Date().toISOString() };
      }
      return a;
    });

    const currentSelections: CurrentSelections = currentBlocksJson.currentSelections || {};
    const nextSelections = { ...currentSelections };
    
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

    if (token) {
      await executeGraphQL({
        query: UPDATE_PROJECT_BLOCKS,
        variables: { id: project.id, blocks_json: nextBlocksJson },
        headers: { Authorization: `Bearer ${token}` }
      }).catch(console.error);
    }
  }
}
