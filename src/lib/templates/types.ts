import {
  AssetSlot,
  ProjectAIMetadata,
  ProjectDataV2,
  SharedStyleTokens,
  StudioBlock,
  TimelineItem,
  TimelineLayer,
  VideoSceneDefinition,
} from '../types';

export type TemplateCategory =
  | 'social_media'
  | 'ecommerce'
  | 'promotional'
  | 'educational'
  | 'youtube'
  | 'corporate'
  | 'other';

export type SlotRoleType =
  | 'logo'
  | 'product_image'
  | 'main_footage'
  | 'supporting_visual'
  | 'ui_screenshot'
  | 'custom';

export interface TemplateSlotConfig {
  slotId: string;
  label: string;
  slotRole: SlotRoleType;
  allowedTypes: ('video' | 'image')[];
  targetClipId: string;
  isReplaceable: boolean;
  required: boolean;
  description?: string;
  originalAssetUrl?: string;
}

export interface PersonalTemplate {
  id: string; // UUID
  userId: string;
  name: string;
  description: string;
  category: TemplateCategory;
  tags: string[];
  aspectRatio: string; // e.g. "16:9", "9:16", "1:1"
  duration: number; // in seconds
  thumbnailUrl?: string;
  createdAt: string;
  updatedAt: string;
  preserveBrandAssets: boolean;
  sourceProjectId?: string;

  // Complete native project structure
  projectData: ProjectDataV2;
  voiceBlocks?: StudioBlock[];
  settings?: {
    activePresetId?: string;
    fps?: number;
  };

  // Replaceable slots metadata
  assetSlots?: Record<string, AssetSlot>;
  slotsConfig?: TemplateSlotConfig[];
}

export interface PersonalTemplateSummary {
  id: string;
  userId: string;
  name: string;
  description: string;
  category: TemplateCategory;
  tags: string[];
  aspectRatio: string;
  duration: number;
  thumbnailUrl?: string;
  createdAt: string;
  updatedAt: string;
  slotsCount: number;
  scenesCount: number;
  clipsCount: number;
  preserveBrandAssets: boolean;
}

export interface SaveTemplatePayload {
  name: string;
  description?: string;
  category: TemplateCategory;
  tags: string[];
  preserveBrandAssets: boolean;
  slotsConfig?: TemplateSlotConfig[];
  projectData: ProjectDataV2;
  voiceBlocks?: StudioBlock[];
  sourceProjectId?: string;
  thumbnailUrl?: string;
  aspectRatio?: string;
  duration?: number;
}

export interface UpdateTemplatePayload {
  name?: string;
  description?: string;
  category?: TemplateCategory;
  tags?: string[];
  thumbnailUrl?: string;
  preserveBrandAssets?: boolean;
}

export interface InstantiateProjectOptions {
  projectName?: string;
  preserveBrandAssets?: boolean;
}
