import { IArtifactStore, RegisterArtifactParams, ArtifactStoreNotConfiguredError } from './artifact-store/IArtifactStore';
import { AIArtifact } from './ai-artifacts';

export class ArtifactRegistry {
  private static store: IArtifactStore | null = null;

  /**
   * Explicitly configures the persistence store for the application environment.
   */
  public static setStore(store: IArtifactStore): void {
    ArtifactRegistry.store = store;
    console.log(`[ArtifactRegistry] Configured with ${store.storeType} ArtifactStore.`);
  }

  /**
   * Returns the currently configured ArtifactStore, or throws ArtifactStoreNotConfiguredError if unset.
   */
  public static getStore(): IArtifactStore {
    if (!ArtifactRegistry.store) {
      throw new ArtifactStoreNotConfiguredError();
    }
    return ArtifactRegistry.store;
  }

  /**
   * Checks if an ArtifactStore is configured.
   */
  public static hasStore(): boolean {
    return ArtifactRegistry.store !== null;
  }

  /**
   * Resets the store (useful in test teardowns).
   */
  public static resetStore(): void {
    ArtifactRegistry.store = null;
  }

  /**
   * Registers a new AI Artifact and updates project selections using configured ArtifactStore.
   */
  static async register(params: RegisterArtifactParams): Promise<AIArtifact | null> {
    const store = ArtifactRegistry.getStore();
    return store.saveArtifact(params);
  }

  /**
   * Updates an existing AI Artifact status using configured ArtifactStore.
   */
  static async updateStatus(
    project: any,
    token: string | null,
    artifactId: string,
    newStatus: AIArtifact['status']
  ): Promise<void> {
    const store = ArtifactRegistry.getStore();
    return store.updateStatus(project, token, artifactId, newStatus);
  }
}
