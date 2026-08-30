import { MemoryArtifactStore } from './MemoryArtifactStore';
import { RegisterArtifactParams } from './IArtifactStore';
import { AIArtifact } from '../ai-artifacts';

export class ApiArtifactStore extends MemoryArtifactStore {
  override readonly storeType: string = 'api';

  override async saveArtifact(params: RegisterArtifactParams): Promise<AIArtifact | null> {
    const artifact = await super.saveArtifact(params);
    const { project, token, type } = params;

    if (project?.id && artifact && typeof fetch !== 'undefined') {
      try {
        const res = await fetch('/api/projects/update-blocks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId: project.id, blocks_json: project.blocks_json })
        });
        if (!res.ok) {
          console.error(`[ApiArtifactStore] Server returned error for ${type}:`, await res.text());
        } else {
          console.log(`[ApiArtifactStore] Successfully persisted ${type} artifact to Database for project ${project.id}`);
        }
      } catch (e) {
        console.error(`[ApiArtifactStore] Failed to persist ${type}:`, e);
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

    if (project?.id && typeof fetch !== 'undefined') {
      try {
        await fetch('/api/projects/update-blocks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectId: project.id, blocks_json: project.blocks_json })
        });
      } catch (e) {
        console.error('[ApiArtifactStore] Failed to update artifact status:', e);
      }
    }
  }
}
