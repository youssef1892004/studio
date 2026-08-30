export type AssetCategory = 'icons' | 'emoji' | 'stickers' | 'callouts' | 'shapes';

export interface PackAsset {
  id: string;
  name: string;
  category: AssetCategory;
  keywords: string[];
  style: string;
  language: string;
  supportedPlatforms: string[];
  tags: string[];
  relativePath: string;
  version: string;
  packId?: string;
}

export interface PackManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  supportedLanguages: string[];
  supportedPlatforms: string[];
  categories: AssetCategory[];
  minEngineVersion: string;
}

export interface RawPackContent {
  manifest: PackManifest;
  assets: {
    icons: PackAsset[];
    emoji: PackAsset[];
    stickers: PackAsset[];
    callouts: PackAsset[];
    shapes: PackAsset[];
  };
}

export type PackHealthStatus = 'Healthy' | 'Warning' | 'Error';

export interface PackHealthReport {
  packId: string;
  status: PackHealthStatus;
  assetCount: number;
  warnings: string[];
  errors: string[];
}

export interface PackSearchFilter {
  keyword?: string;
  category?: AssetCategory;
  style?: string;
  language?: string;
  platform?: string;
  packId?: string;
}
