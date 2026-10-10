import { AIArtifact, ArtifactType, CurrentSelections, AIUsageEvent, CurrentWorkflow } from '../ai-artifacts';

export interface RegisterArtifactParams {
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

export class ArtifactStoreNotConfiguredError extends Error {
  constructor() {
    super(
      '[ArtifactRegistry] ArtifactStore is not configured! You must call ArtifactRegistry.setStore(...) at application initialization before registering or updating artifacts.'
    );
    this.name = 'ArtifactStoreNotConfiguredError';
  }
}

export interface IArtifactStore {
  readonly storeType: string;
  saveArtifact(params: RegisterArtifactParams): Promise<AIArtifact | null>;
  updateStatus(project: any, token: string | null, artifactId: string, status: AIArtifact['status']): Promise<void>;
}
