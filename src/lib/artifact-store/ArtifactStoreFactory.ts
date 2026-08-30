import { IArtifactStore } from './IArtifactStore';
import { MemoryArtifactStore } from './MemoryArtifactStore';
import { ApiArtifactStore } from './ApiArtifactStore';

export type ArtifactStoreType = 'memory' | 'api';

export class ArtifactStoreFactory {
  public static create(type: ArtifactStoreType): IArtifactStore {
    switch (type) {
      case 'memory':
        return new MemoryArtifactStore();
      case 'api':
        return new ApiArtifactStore();
      default:
        throw new Error(`[ArtifactStoreFactory] Unknown store type: "${type}"`);
    }
  }

  public static createDefault(): IArtifactStore {
    if (typeof window !== 'undefined') {
      return new ApiArtifactStore();
    }
    return new MemoryArtifactStore();
  }
}
