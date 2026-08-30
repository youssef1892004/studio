export interface TimelineItemPlacement {
  anchor: string;
  alignment: string;
  safeZone: boolean;
  x: number;
  y: number;
}

export interface TimelineItemAnimation {
  preset: string;
}

export interface TimelineItemPlan {
  id: string;
  motionAssetId: string;
  assetId: string;
  assetType: string;
  sectionId?: string;
  groupId?: string;
  trackHint: string;
  layerHint: string;
  startTime: number;
  endTime: number;
  duration: number;
  placement: TimelineItemPlacement;
  animation: TimelineItemAnimation;
  priority: number;
  warnings: string[];
}

export interface TimelinePlanSummary {
  totalItems: number;
  estimatedLayers: number;
  estimatedDuration: number;
  conflicts: number;
}

export interface TimelinePlan {
  id: string;
  motionAssetsId: string;
  schemaVersion: string;
  plannerVersion: string;
  items: TimelineItemPlan[];
  summary: TimelinePlanSummary;
}
