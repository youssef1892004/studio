import { MemoryArtifactStore } from './MemoryArtifactStore';
import { RegisterArtifactParams } from './IArtifactStore';
import { AIArtifact, CurrentSelections, AIUsageEvent } from '../ai-artifacts';

function buildSelectionPatchForArtifact(
  type: AIArtifact['type'],
  artifactId: string
): Partial<CurrentSelections> {
  const patch: Partial<CurrentSelections> = {};
  if (type === 'transcript') patch.transcriptId = artifactId;
  if (type === 'audit') patch.auditId = artifactId;
  if (type === 'rewrite') patch.rewriteId = artifactId;
  if (type === 'voice') patch.voiceId = artifactId;
  if (type === 'scene') patch.sceneId = artifactId;
  if (type === 'creativeBrief') patch.creativeBriefId = artifactId;
  if (type === 'contentStrategy') patch.contentStrategyId = artifactId;
  if (type === 'creativeStrategy') patch.creativeStrategyId = artifactId;
  if (type === 'visualLanguage') patch.visualLanguageId = artifactId;
  if (type === 'motionPlan') patch.motionPlanId = artifactId;
  if (type === 'directorReview') patch.directorReviewId = artifactId;
  if (type === 'motionAssets') patch.motionAssetsId = artifactId;
  if (type === 'timelinePlan') patch.timelinePlanId = artifactId;
  return patch;
}

export class ApiArtifactStore extends MemoryArtifactStore {
  override readonly storeType: string = 'api';

  override async saveArtifact(params: RegisterArtifactParams): Promise<AIArtifact | null> {
    const artifact = await super.saveArtifact(params);
    const { project, token, type, usage, workflow } = params;

    if (project?.id && artifact) {
      const selectionPatch = buildSelectionPatchForArtifact(type, artifact.id);
      const usageEvent: AIUsageEvent | undefined = usage
        ? {
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
            ...usage,
          }
        : undefined;

      const patch = {
        appendArtifact: artifact,
        ...(Object.keys(selectionPatch).length > 0 ? { currentSelections: selectionPatch } : {}),
        ...(workflow ? { currentWorkflow: workflow } : {}),
        ...(usageEvent ? { appendUsageEvent: usageEvent } : {}),
      };

      if (typeof window === 'undefined') {
        try {
          const { mergeProjectPartialBlocksAtomic } = await import(
            '@/server/project/project-blocks-persistence'
          );
          await mergeProjectPartialBlocksAtomic({ projectId: project.id, patch });
        } catch (e) {
          console.error(`[ApiArtifactStore] Failed server-side persist for ${type}:`, e);
        }
      } else if (typeof fetch !== 'undefined') {
        try {
          const authToken = token || window.localStorage?.getItem('token');
          const res = await fetch('/api/projects/update-blocks', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({ projectId: project.id, patch }),
          });
          if (!res.ok) {
            console.error(`[ApiArtifactStore] Server returned error for ${type}:`, await res.text());
          } else {
            console.log(
              `[ApiArtifactStore] Atomically persisted ${type} artifact patch for project ${project.id}`
            );
          }
        } catch (e) {
          console.error(`[ApiArtifactStore] Failed to persist ${type}:`, e);
        }
      }
    }

    return artifact;
  }

  override async updateStatus(
    project: any,
    token: string | null,
    artifactId: string,
    newStatus: AIArtifact['status']
  ): Promise<void> {
    await super.updateStatus(project, token, artifactId, newStatus);

    if (!project?.id) return;

    const artifacts: AIArtifact[] = project.blocks_json?.aiArtifacts || [];
    const matched = artifacts.find((a) => a.id === artifactId);
    const selectionPatch: Partial<CurrentSelections> = {};
    if (newStatus === 'approved' && matched) {
      if (matched.type === 'rewrite') selectionPatch.rewriteId = artifactId;
      if (matched.type === 'voice') selectionPatch.voiceId = artifactId;
    }

    const patch = {
      artifactStatusUpdate: {
        artifactId,
        status: newStatus,
        updatedAt: new Date().toISOString(),
      },
      ...(Object.keys(selectionPatch).length > 0 ? { currentSelections: selectionPatch } : {}),
    };

    if (typeof window === 'undefined') {
      try {
        const { mergeProjectPartialBlocksAtomic } = await import(
          '@/server/project/project-blocks-persistence'
        );
        await mergeProjectPartialBlocksAtomic({ projectId: project.id, patch });
      } catch (e) {
        console.error('[ApiArtifactStore] Failed server-side artifact status update:', e);
      }
    } else if (typeof fetch !== 'undefined') {
      try {
        const authToken = token || window.localStorage?.getItem('token');
        await fetch('/api/projects/update-blocks', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({ projectId: project.id, patch }),
        });
      } catch (e) {
        console.error('[ApiArtifactStore] Failed to update artifact status:', e);
      }
    }
  }
}
