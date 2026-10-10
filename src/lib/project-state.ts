import { WorkflowState, WorkflowStatus } from './project-events';
import { AIArtifact, CurrentSelections } from './ai-artifacts';

/**
 * Resolver Cache (Memoization)
 * Prevents redundant `find()` operations on the same project state object.
 */
const artifactIndexCache = new WeakMap<any, {
  byId: Map<string, AIArtifact>;
  latestByType: Map<string, AIArtifact>;
  allByType: Map<string, AIArtifact[]>;
}>();

export function getArtifactIndex(project: any) {
  if (!project) return { byId: new Map(), latestByType: new Map(), allByType: new Map() };
  
  // Use blocks_json as the cache key if available, else project object
  const cacheKey = project.blocks_json || project;
  
  if (artifactIndexCache.has(cacheKey)) {
    return artifactIndexCache.get(cacheKey)!;
  }
  
  const byId = new Map<string, AIArtifact>();
  const latestByType = new Map<string, AIArtifact>();
  const allByType = new Map<string, AIArtifact[]>();
  
  const artifacts: AIArtifact[] = project?.blocks_json?.aiArtifacts || [];
  
  artifacts.forEach(art => {
    byId.set(art.id, art);
    latestByType.set(art.type, art);
    
    if (!allByType.has(art.type)) allByType.set(art.type, []);
    allByType.get(art.type)!.push(art);
  });
  
  const index = { byId, latestByType, allByType };
  artifactIndexCache.set(cacheKey, index);
  return index;
}

export interface ProjectOperation {
  id: string;
  type: 'upload' | 'transcript' | 'audit' | 'rewrite' | 'voice' | 'timeline' | 'export';
  label: string;
  status: 'completed' | 'running' | 'waiting' | 'blocked' | 'failed';
  startedAt?: string;
  finishedAt?: string;
  duration?: string;
}

// Types and Interfaces
export interface TranscriptState {
  text: string | null;
  segments: any[] | null;
  status: 'completed' | 'processing' | 'not_started' | 'error';
  source: string | null;
}

/**
 * 1. TRANCSRIPT
 * Deeply inspects multiple fallback layers to guarantee we never miss a completed transcript.
 */
export function resolveTranscript(project: any, videoTrackItems: any[] = []): TranscriptState {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};

  // 1. Check New Architecture (AI Artifacts System)
  if (selections.transcriptId) {
    const art = index.byId.get(selections.transcriptId);
    if (art && art.metadata) {
      const metadata = art.metadata as any;
      return {
        text: metadata.text || null,
        segments: metadata.segments || null,
        status: art.status === 'processing' ? 'processing' : art.status === 'completed' ? 'completed' : 'error',
        source: 'aiArtifacts'
      };
    }
  } else {
    // If no explicit selection but artifacts exist, take the newest
    const latestTranscript = index.latestByType.get('transcript');
    if (latestTranscript && latestTranscript.metadata) {
      const metadata = latestTranscript.metadata as any;
      return {
        text: metadata.text || null,
        segments: metadata.segments || null,
        status: latestTranscript.status === 'processing' ? 'processing' : latestTranscript.status === 'completed' ? 'completed' : 'error',
        source: 'aiArtifacts'
      };
    }
  }

  // 2. Check Project Memory DB (blocks_json) - Legacy
  if (project?.blocks_json?.transcript) {
    return {
      text: project.blocks_json.transcript.text || null,
      segments: project.blocks_json.transcript.segments || null,
      status: project.blocks_json.transcript.status || 'not_started',
      source: 'blocks_json'
    };
  }

  // 2. Check Project Metadata (Legacy/Fallback)
  if (project?.metadata?.transcriptText) {
    return {
      text: project.metadata.transcriptText,
      segments: project.metadata.transcriptSegments || null,
      status: 'completed',
      source: 'metadata'
    };
  }

  // 3. Check Video Asset Layer Items (What the UI often stores locally)
  for (const item of videoTrackItems) {
    if (item.transcriptStatus === 'done' && (item.transcriptText || item.transcript)) {
      return {
        text: item.transcriptText || item.transcript,
        segments: item.transcriptSegments || item.segments || null,
        status: 'completed',
        source: 'videoTrackItem'
      };
    }
    if ((item.transcriptSegments && item.transcriptSegments.length > 0) || (item.segments && item.segments.length > 0)) {
      const segs = item.transcriptSegments || item.segments;
      return {
        text: item.transcriptText || item.transcript || segs.map((s: any) => s.text).join(' '),
        segments: segs,
        status: 'completed',
        source: 'videoTrackItem'
      };
    }
    if (item.transcript && typeof item.transcript === 'string') {
      return {
        text: item.transcript,
        segments: item.segments || item.transcriptSegments || null,
        status: 'completed',
        source: 'videoTrackItem'
      };
    }
  }

  // 4. LocalStorage Cache (Absolute Last Resort for recovering lost state)
  if (project?.id) {
    try {
      const stored = localStorage.getItem(`studo_transcripts_${project.id}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
           const latestDone = parsed.find(p => p.transcriptStatus === 'done' && p.transcriptText);
           if (latestDone) {
              return {
                 text: latestDone.transcriptText,
                 segments: latestDone.transcriptSegments || null,
                 status: 'completed',
                 source: 'localStorage'
              };
           }
        }
      }
    } catch(e) {}
  }

  return { text: null, segments: null, status: 'not_started', source: null };
}

/**
 * 2. AUDIT
 */
export function resolveLatestAudit(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  
  if (selections.auditId) {
     const art = index.byId.get(selections.auditId);
     if (art) return art.metadata || art.content;
  } else {
     const latestAudit = index.latestByType.get('audit');
     if (latestAudit) return latestAudit.metadata || latestAudit.content;
  }

  if (project?.blocks_json?.aiAuditResult) {
    return project.blocks_json.aiAuditResult;
  }

  // Fallback to localStorage / sessionStorage cache for seamless tab switching
  if (typeof window !== 'undefined') {
    try {
      const pId = project?.id || 'default';
      const stored = localStorage.getItem(`studo_audit_${pId}`) || 
                     localStorage.getItem('studo_latest_audit') || 
                     sessionStorage.getItem(`studo_audit_${pId}`) || 
                     sessionStorage.getItem('studo_latest_audit');
      if (stored) return JSON.parse(stored);
    } catch (e) {}
  }

  return null;
}

/**
 * 2.5 ASSISTANT MESSAGES
 */
export function resolveAssistantMessages(project: any) {
  if (project?.blocks_json?.aiAssistantMessages && Array.isArray(project.blocks_json.aiAssistantMessages) && project.blocks_json.aiAssistantMessages.length > 0) {
    return project.blocks_json.aiAssistantMessages;
  }

  if (typeof window !== 'undefined' && project?.id) {
    try {
      const stored = localStorage.getItem(`studo_assistant_msgs_${project.id}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
  }

  return null;
}

/**
 * 3. REWRITE
 */
export function resolveApprovedRewrite(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  
  if (selections.rewriteId) {
     const art = index.byId.get(selections.rewriteId);
     if (art) return art.metadata;
  }

  const rewrites = project?.blocks_json?.aiRewrites || [];
  return rewrites.find((rw: any) => rw.status === 'approved') || null;
}

export function resolveAllRewrites(project: any) {
  const index = getArtifactIndex(project);
  const rewriteArtifacts = index.allByType.get('rewrite') || [];
  if (rewriteArtifacts.length > 0) return rewriteArtifacts.map((a: any) => a.metadata);

  return project?.blocks_json?.aiRewrites || [];
}

/**
 * 4. VOICE
 */
export function resolveVoiceGeneration(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  
  if (selections.voiceId) {
     const art = index.byId.get(selections.voiceId);
     if (art) return art.metadata;
  }

  return project?.blocks_json?.workflow?.voice || { status: 'not_started' };
}

/**
 * 5. WORKFLOW
 */
export function resolveWorkflow(project: any) {
  return project?.blocks_json?.workflow || null;
}

/**
 * 6. ASSETS
 */
export function resolveProjectAssets(project: any, videoTrackItems: any[] = []) {
  const transcript = resolveTranscript(project, videoTrackItems);
  const audit = resolveLatestAudit(project);
  const rewrites = resolveAllRewrites(project);
  
  return {
    hasTranscript: transcript.status === 'completed' && !!transcript.text,
    hasAudit: !!audit,
    rewriteCount: rewrites.length,
    approvedRewrite: resolveApprovedRewrite(project),
  };
}

/**
 * 7. PENDING TASKS
 */
export function resolvePendingTasks(project: any, videoTrackItems: any[] = []) {
  const assets = resolveProjectAssets(project, videoTrackItems);
  const tasks = [];

  if (!assets.hasTranscript) {
    tasks.push({ id: 'transcript', priority: 'high', label: 'Generate Transcript' });
  } else if (!assets.hasAudit) {
    tasks.push({ id: 'audit', priority: 'high', label: 'Run AI Audit' });
  } else if (assets.rewriteCount === 0) {
    tasks.push({ id: 'rewrite', priority: 'medium', label: 'Create AI Rewrite' });
  } else if (!assets.approvedRewrite) {
    tasks.push({ id: 'approve_rewrite', priority: 'high', label: 'Review Rewrite Drafts' });
  } else {
    // If we have an approved rewrite, next is voice
    tasks.push({ id: 'voice', priority: 'medium', label: 'Generate Voice' });
  }

  return tasks;
}

/**
 * AI OS Architecture v1.0 Resolvers
 */
export function resolveCreativeBrief(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  if (selections.creativeBriefId) return index.byId.get(selections.creativeBriefId)?.metadata;
  return index.latestByType.get('creativeBrief')?.metadata || null;
}

export function resolveContentStrategy(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  if (selections.contentStrategyId) return index.byId.get(selections.contentStrategyId)?.metadata;
  return index.latestByType.get('contentStrategy')?.metadata || null;
}

export function resolveCreativeStrategy(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  if (selections.creativeStrategyId) return index.byId.get(selections.creativeStrategyId)?.metadata;
  return index.latestByType.get('creativeStrategy')?.metadata || null;
}

export function resolveVisualLanguage(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  if (selections.visualLanguageId) return index.byId.get(selections.visualLanguageId)?.metadata;
  return index.latestByType.get('visualLanguage')?.metadata || null;
}

export function resolveMotionPlan(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  if (selections.motionPlanId) return index.byId.get(selections.motionPlanId)?.metadata;
  return index.latestByType.get('motionPlan')?.metadata || null;
}

export function resolveDirectorReview(project: any) {
  const index = getArtifactIndex(project);
  const selections: CurrentSelections = project?.blocks_json?.currentSelections || {};
  if (selections.directorReviewId) return index.byId.get(selections.directorReviewId)?.metadata;
  return index.latestByType.get('directorReview')?.metadata || null;
}

/**
 * 8. SCORE
 */
export function resolveProjectScore(project: any) {
  const audit = resolveLatestAudit(project);
  return audit?.score || 0;
}

/**
 * 9. CURRENT OPERATION (AI Operation Engine queue)
 */
export function resolveOperationQueue(project: any): ProjectOperation[] {
  const workflow: WorkflowState = project?.blocks_json?.workflow;
  if (!workflow) return [];

  const mapStatus = (ws: WorkflowStatus): ProjectOperation['status'] => {
    switch (ws) {
      case WorkflowStatus.COMPLETED: return 'completed';
      case WorkflowStatus.RUNNING: return 'running';
      case WorkflowStatus.READY:
      case WorkflowStatus.WAITING_USER: return 'waiting';
      case WorkflowStatus.FAILED: return 'failed';
      default: return 'blocked';
    }
  };

  return [
    { id: 'op-1', type: 'upload', label: 'Upload Video', status: 'completed' }, // Implicitly completed if in Studio
    { id: 'op-2', type: 'transcript', label: 'Transcript', status: mapStatus(workflow.transcript.status) },
    { id: 'op-3', type: 'audit', label: 'Audit', status: mapStatus(workflow.audit.status) },
    { id: 'op-4', type: 'rewrite', label: 'Rewrite', status: mapStatus(workflow.rewrite.status) },
    { id: 'op-5', type: 'voice', label: 'Voice', status: mapStatus(workflow.voice.status) },
    { id: 'op-6', type: 'timeline', label: 'Timeline', status: mapStatus(workflow.timeline.status) }
  ];
}
