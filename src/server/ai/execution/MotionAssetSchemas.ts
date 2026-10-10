export type MotionAssetStatus = 'resolved' | 'failed';

export interface MotionAsset {
  id: string;
  decisionId: string;
  assetId: string;
  assetName: string;
  assetType: string;
  packId: string;
  packVersion: string;
  resolvedPath: string;
  fallbackUsed: boolean;
  status: MotionAssetStatus;
  resolverVersion: string;
  resolvedAt: string;

  // Source Lineage
  sourcePlanner: string;
  sourceArtifactId: string;
  sourceArtifactVersion: number;
}

export interface ApprovedDecision {
  decisionId: string;
  target?: string;
  keyword?: string;
  reason?: string;
  status: 'approved';
  insightRef?: {
    id?: string;
    type?: string;
    keyword?: string;
    category?: string;
  };
}

export interface MotionAssetsSummary {
  total: number;
  resolved: number;
  fallback: number;
  unresolved: number;
}

export interface MotionAssetsArtifactMetadata {
  schemaVersion: '1.0';
  resolverVersion: string;
  sourceReviewId: string;
  createdAt: string;
  summary: MotionAssetsSummary;
  assets: MotionAsset[];
}
