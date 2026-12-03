import { AIArtifact, ArtifactType, CurrentSelections, AIUsageEvent } from './ai-artifacts';

export type WorkflowEventType =
  | 'video_imported'
  | 'transcript_generated'
  | 'audit_completed'
  | 'rewrite_created'
  | 'rewrite_approved'
  | 'rewrite_rejected'
  | 'voice_generated'
  | 'voice_added_to_timeline'
  | 'export_completed';

export interface WorkflowEvent {
  id: string;
  type: WorkflowEventType;
  timestamp: string;
  payload?: any;
}

export enum WorkflowStatus {
  NOT_STARTED = 'NOT_STARTED',
  READY = 'READY',
  RUNNING = 'RUNNING',
  WAITING_USER = 'WAITING_USER',
  BLOCKED = 'BLOCKED',
  FAILED = 'FAILED',
  COMPLETED = 'COMPLETED',
  SKIPPED = 'SKIPPED'
}

export interface WorkflowState {
  transcript: { status: WorkflowStatus };
  audit: { status: WorkflowStatus; score?: number };
  rewrite: { status: WorkflowStatus; activeRewriteId?: string };
  voice: { status: WorkflowStatus };
  timeline: { status: WorkflowStatus };
  export: { status: WorkflowStatus };
}

export function getDefaultWorkflowState(): WorkflowState {
  return {
    transcript: { status: WorkflowStatus.NOT_STARTED },
    audit: { status: WorkflowStatus.BLOCKED },
    rewrite: { status: WorkflowStatus.BLOCKED },
    voice: { status: WorkflowStatus.BLOCKED },
    timeline: { status: WorkflowStatus.BLOCKED },
    export: { status: WorkflowStatus.BLOCKED },
  };
}

/**
 * Calculates the next workflow state based on an incoming event and the previous state.
 */
function calculateNextWorkflowState(currentState: WorkflowState, event: WorkflowEvent): WorkflowState {
  const nextState = JSON.parse(JSON.stringify(currentState)) as WorkflowState; // Deep copy

  switch (event.type) {
    case 'video_imported':
      // Basic initialization if needed
      break;
    case 'transcript_generated':
      nextState.transcript.status = WorkflowStatus.COMPLETED;
      nextState.audit.status = WorkflowStatus.READY;
      break;
    case 'audit_completed':
      nextState.audit.status = WorkflowStatus.COMPLETED;
      if (event.payload?.score) {
        nextState.audit.score = event.payload.score;
      }
      nextState.rewrite.status = WorkflowStatus.READY;
      break;
    case 'rewrite_created':
      // If a rewrite is generated but not approved, we are waiting for approval
      nextState.rewrite.status = WorkflowStatus.WAITING_USER;
      break;
    case 'rewrite_approved':
      nextState.rewrite.status = WorkflowStatus.COMPLETED;
      if (event.payload?.rewriteId) {
        nextState.rewrite.activeRewriteId = event.payload.rewriteId;
      }
      nextState.voice.status = WorkflowStatus.READY;
      break;
    case 'rewrite_rejected':
      nextState.rewrite.status = WorkflowStatus.FAILED;
      break;
    case 'voice_generated':
      nextState.voice.status = WorkflowStatus.COMPLETED;
      nextState.timeline.status = WorkflowStatus.READY;
      break;
    case 'voice_added_to_timeline':
      nextState.timeline.status = WorkflowStatus.COMPLETED;
      nextState.export.status = WorkflowStatus.READY;
      break;
    case 'export_completed':
      nextState.export.status = WorkflowStatus.COMPLETED;
      break;
  }

  return nextState;
}

/**
 * Emits a project event, updating the activity feed and workflow state simultaneously.
 * Persists to DB if project.id and token are provided.
 */
export async function emitProjectEvent(
  type: WorkflowEventType,
  payload: any,
  project: any,
  token: string | null
) {
  if (!project || !project.id) {
    console.warn("emitProjectEvent: project or project.id is missing");
    return;
  }

  const currentBlocksJson = project.blocks_json || {};
  
  // 1. Update Activity Feed
  const currentActivity: WorkflowEvent[] = currentBlocksJson.projectActivity || [];
  const newEvent: WorkflowEvent = {
    id: crypto.randomUUID(),
    type,
    timestamp: new Date().toISOString(),
    payload
  };
  const nextActivity = [newEvent, ...currentActivity]; // newest first

  // 2. Update Workflow State
  const currentWorkflowState: WorkflowState = currentBlocksJson.workflow || getDefaultWorkflowState();
  const nextWorkflowState = calculateNextWorkflowState(currentWorkflowState, newEvent);

  // 3. Optional: apply payload mutations directly to blocks_json
  let updatedRewrites = currentBlocksJson.aiRewrites;
  let updatedTranscript = currentBlocksJson.transcript;

  if (type === 'transcript_generated' && payload?.text) {
    // Natively persist transcript so ProjectState always finds it
    updatedTranscript = {
      text: payload.text,
      segments: payload.segments || [],
      status: 'completed',
      generatedAt: newEvent.timestamp
    };
  } else if (type === 'rewrite_approved' && payload?.rewriteId) {
    updatedRewrites = (currentBlocksJson.aiRewrites || []).map((rw: any) => 
      rw.id === payload.rewriteId 
        ? { ...rw, status: 'approved', approvedAt: newEvent.timestamp } 
        : rw
    );
  } else if (type === 'rewrite_rejected' && payload?.rewriteId) {
    updatedRewrites = (currentBlocksJson.aiRewrites || []).map((rw: any) => 
      rw.id === payload.rewriteId 
        ? { ...rw, status: 'rejected' } 
        : rw
    );
  }

  const nextBlocksJson = {
    ...currentBlocksJson,
    projectActivity: nextActivity,
    workflow: nextWorkflowState,
    ...(updatedRewrites && { aiRewrites: updatedRewrites }),
    ...(updatedTranscript && { transcript: updatedTranscript })
  };

  // Mutate local project object instantly for reactive UI
  project.blocks_json = nextBlocksJson;

  // 4. Persist partial paths atomically to DB without overwriting concurrent timeline edits or aiMetadata
  const rewriteStatusUpdate =
    type === 'rewrite_approved' && payload?.rewriteId
      ? { rewriteId: payload.rewriteId, status: 'approved', approvedAt: newEvent.timestamp }
      : type === 'rewrite_rejected' && payload?.rewriteId
        ? { rewriteId: payload.rewriteId, status: 'rejected' }
        : undefined;

  const patch = {
    appendActivity: newEvent,
    workflow: nextWorkflowState,
    ...(type === 'transcript_generated' && updatedTranscript ? { transcript: updatedTranscript } : {}),
    ...(rewriteStatusUpdate ? { rewriteStatusUpdate } : {}),
  };

  if (typeof window === 'undefined') {
    try {
      const { mergeProjectPartialBlocksAtomic } = await import(
        '@/server/project/project-blocks-persistence'
      );
      await mergeProjectPartialBlocksAtomic({ projectId: project.id, patch });
    } catch (dbError) {
      console.error(`[Project Event] Failed server-side persist for ${type}:`, dbError);
    }
  } else if (token) {
    try {
      const res = await fetch('/api/projects/update-blocks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ projectId: project.id, patch }),
      });
      if (!res.ok) {
        console.error(`[Project Event] Server returned ${res.status} persisting ${type}`);
      } else {
        console.log(`[Project Event] ${type} persisted atomically.`);
      }
    } catch (dbError) {
      console.error(`[Project Event] Failed to persist ${type}:`, dbError);
    }
  }
}

