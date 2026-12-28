export type ToolAvailability = 'live' | 'soon';

export type ToolJobContract = 'v1' | 'legacy';

export type ToolStorageBackend = 'account_credits' | 'dev_ledger';

export type ToolCategory = 'video' | 'text' | 'audio' | 'visual' | 'review';

export type ToolJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface ToolProviderCallRecord {
  readonly provider: string;
  readonly model: string;
  readonly operation: string;
  readonly status: 'ok' | 'fallback' | 'skipped' | 'error';
  readonly latencyMs?: number;
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly costUsd?: number;
  readonly detail?: string;
}

export interface ToolJob {
  readonly id: string;
  readonly userId: string;
  readonly projectId?: string;
  readonly toolId: string;
  readonly status: ToolJobStatus;
  readonly input: Record<string, unknown>;
  readonly output?: Record<string, unknown> | null;
  readonly estimatedCredits: number;
  readonly chargedCredits: number;
  readonly providerCalls: readonly ToolProviderCallRecord[];
  readonly createdAt: string;
  readonly finishedAt?: string;
  readonly error?: string;
  readonly fallbackUsed?: boolean;
  readonly fallbackReason?: string;
  readonly storageBackend?: ToolStorageBackend;
}

export interface AccountLedgerEntry {
  readonly id: string;
  readonly userId: string;
  readonly jobId: string;
  readonly toolId: string;
  readonly kind: 'reserve' | 'debit' | 'release' | 'refund';
  readonly credits: number;
  readonly balanceAfter: number;
  readonly reason: string;
  readonly createdAt: string;
}

export interface AccountBalanceSnapshot {
  readonly userId: string;
  readonly balance: number;
  readonly monthlyLimit: number;
  readonly usedCredits: number;
  readonly storageBackend: ToolStorageBackend;
  readonly devLedger: boolean;
  readonly entries: readonly AccountLedgerEntry[];
}

export interface ProjectAddedJobItem {
  readonly id: string;
  readonly projectId: string;
  readonly userId: string;
  readonly jobId: string;
  readonly toolId: string;
  readonly title: string;
  readonly summary: string;
  readonly outputPreview?: string;
  readonly createdAt: string;
}

export interface ToolRegistryEntry {
  readonly id: string;
  readonly labelAr: string;
  readonly labelEn: string;
  readonly descriptionAr: string;
  readonly descriptionEn: string;
  readonly category: ToolCategory;
  readonly status: ToolAvailability;
  readonly estimatedCredits: number;
  readonly iconName:
    | 'film'
    | 'pen'
    | 'mic'
    | 'captions'
    | 'image'
    | 'sparkles'
    | 'layers'
    | 'shield'
    | 'music'
    | 'wand'
    | 'layout';
  readonly hrefBase: string;
  readonly legacyRoute?: string;
  readonly jobContract?: ToolJobContract;
}

export type ProjectFolderScope = 'private' | 'team';

export interface ProjectFolder {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly scope: ProjectFolderScope;
  readonly createdAt: string;
}

export interface ProjectMembership {
  readonly projectId: string;
  readonly userId: string;
  readonly role: 'owner' | 'editor' | 'viewer';
  readonly createdAt: string;
}

export interface ProjectMetadataRecord {
  readonly projectId: string;
  readonly ownerId: string;
  readonly folderId: string | null;
  readonly memberIds: readonly string[];
  readonly updatedAt: string;
}

export interface ProjectCardSummary {
  readonly itemCount: number;
  readonly toolIds: readonly string[];
  readonly latestToolId: string | null;
  readonly latestThumbnailUrl: string | null;
  readonly latestVideoFrameUrl: string | null;
  readonly latestUpdatedAt: string | null;
}

export interface ProjectPlanCapInfo {
  readonly currentPlanId: string;
  readonly currentPlanNameKey: string;
  readonly currentCap: number | null; // null = unlimited
  readonly nextPlanId: string | null;
  readonly nextPlanNameKey: string | null;
  readonly nextPlanCap: number | null; // null = unlimited
  readonly nextPlanPriceEGP: number | null;
  readonly nextPlanPriceUSD: number | null;
}
