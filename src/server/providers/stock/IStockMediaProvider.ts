/**
 * Muejam Studio — Stock Media Provider Contract (Phase 2A)
 * 
 * Provider-agnostic abstraction for stock media search (Pixabay, etc.).
 * Strictly isolated: Know nothing about Timeline, Creative Intent, UI, or Project Memory.
 */

export interface StockSearchQuery {
  queries: string[];
  mediaType: 'video' | 'image' | 'audio';
  orientation?: 'horizontal' | 'vertical' | 'all';
  minDuration?: number;
  maxDuration?: number;
  limit?: number;
  signal?: AbortSignal;
}

export interface StockSearchParams {
  query: string;
  orientation?: 'horizontal' | 'vertical' | 'all';
  perPage?: number;
  page?: number;
  category?: string;
  minWidth?: number;
  minHeight?: number;
  minDuration?: number;
  maxDuration?: number;
  signal?: AbortSignal;
}

export type StockMediaProviderName = 'pixabay' | 'pexels' | string;

export interface RawStockItem {
  id: string;
  provider: StockMediaProviderName;
  providerAssetId: string;
  mediaType: 'video' | 'image' | 'audio';
  title: string;
  tags: string[];
  previewUrl: string;
  thumbnailUrl: string;
  downloadUrl: string;
  duration?: number;
  width?: number;
  height?: number;
  aspectRatio: number;
  sourcePageUrl: string;
}

export interface IStockMediaProvider {
  readonly name: StockMediaProviderName;
  searchImages(params: StockSearchParams): Promise<RawStockItem[]>;
  searchVideos(params: StockSearchParams): Promise<RawStockItem[]>;
  search?(query: StockSearchQuery): Promise<RawStockItem[]>;
}
