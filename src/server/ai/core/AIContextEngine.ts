import { KnowledgeGraphBuilder } from './KnowledgeGraphBuilder';

/**
 * The Context Engine handles building hierarchical contexts.
 * It prevents individual planners from scanning the raw project state.
 */
export class AIContextEngine {
  private knowledgeBuilder = new KnowledgeGraphBuilder();

  /**
   * Layer 1: Global Context
   * Data independent of the user or project (e.g. system rules, current time).
   */
  private buildGlobalContext() {
    return {
      systemTime: new Date().toISOString(),
      platformVersion: '1.0'
    };
  }

  /**
   * Layer 2: Workspace/User Context
   * Data specific to the user's overall account (e.g. settings, roles).
   */
  private buildWorkspaceContext(user: any) {
    return {
      userId: user?.id,
      tier: user?.tier || 'free'
    };
  }

  /**
   * Layer 3: Project Context
   * Data specific to the current project (metadata, base state).
   */
  private buildProjectContext(project: any) {
    return {
      projectId: project?.id,
      projectName: project?.name,
      baseState: project?.blocks_json || {}
    };
  }

  /**
   * Layer 4: Session Context
   * Data specific to the current editing session (e.g. selected items, transient UI state).
   */
  private buildSessionContext(selections: any) {
    return {
      activeSelections: selections || {}
    };
  }

  /**
   * Layer 5: Planner Context
   * The final context required by a specific planner, built dynamically using Manifest requirements.
   */
  public async buildPlannerContext(
    project: any,
    user: any,
    requiredNamespaces: string[]
  ): Promise<{ snapshot: any; hash: string }> {
    const globalCtx = this.buildGlobalContext();
    const workspaceCtx = this.buildWorkspaceContext(user);
    const projectCtx = this.buildProjectContext(project);
    const sessionCtx = this.buildSessionContext(project?.blocks_json?.currentSelections);

    const fullSnapshot: any = {
      global: globalCtx,
      workspace: workspaceCtx,
      project: projectCtx,
      session: sessionCtx,
      namespaces: requiredNamespaces,
      resolvedArtifacts: {}
    };

    // 1. Resolve strictly requested artifacts (preventing Planners from querying the DB themselves)
    const artifacts = project?.blocks_json?.aiArtifacts || [];
    for (const ns of requiredNamespaces) {
      if (ns === 'transcript') {
         fullSnapshot.resolvedArtifacts.transcript = artifacts.find((a: any) => a.type === 'transcript');
      } else if (ns === 'audit') {
         fullSnapshot.resolvedArtifacts.audit = artifacts.find((a: any) => a.type === 'audit');
      } else if (ns === 'contentAnalysis') {
         fullSnapshot.resolvedArtifacts.contentAnalysis = artifacts.find((a: any) => a.type === 'contentAnalysis');
      } else if (ns === 'creativeBrief') {
         fullSnapshot.resolvedArtifacts.creativeBrief = artifacts.find((a: any) => a.type === 'creativeBrief');
      } else if (ns === 'contentStrategy') {
         fullSnapshot.resolvedArtifacts.contentStrategy = artifacts.find((a: any) => a.type === 'contentStrategy');
      } else if (ns === 'creativeStrategy') {
         fullSnapshot.resolvedArtifacts.creativeStrategy = artifacts.find((a: any) => a.type === 'creativeStrategy');
      } else if (ns === 'visualLanguage') {
         fullSnapshot.resolvedArtifacts.visualLanguage = artifacts.find((a: any) => a.type === 'visualLanguage');
      }
    }

    // 2. Dynamically build the Knowledge Graph if requested
    if (requiredNamespaces.includes('knowledgeGraph')) {
       const transcriptText = fullSnapshot.resolvedArtifacts.transcript?.metadata?.text || '';
       fullSnapshot.knowledgeGraph = await this.knowledgeBuilder.buildFromTranscript(transcriptText);
    }

    // Very naive hash for demonstration purposes
    const hash = crypto.subtle 
      ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fullSnapshot))))).map(b => b.toString(16).padStart(2, '0')).join('')
      : Buffer.from(JSON.stringify(fullSnapshot)).toString('base64');

    return {
      snapshot: fullSnapshot,
      hash
    };
  }
}
