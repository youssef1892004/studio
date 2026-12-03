/**
 * Muejam Studio — Sound Effects (SFX) Provider Contract
 * 
 * Provider-agnostic abstraction for sound effect library search (SFXMint, etc.).
 * Strictly isolated: Operates independently of Timeline, Visual Stock Providers, and UI.
 */

export type AudioFormat = 'wav' | 'mp3' | 'ogg';

export interface SfxSearchQuery {
  queries: string[];
  targetDuration?: number;
  maxDurationMs?: number;
  format?: AudioFormat;
  category?: string;
  limit?: number;
  signal?: AbortSignal;
}

export interface SfxAcoustics {
  attack_ms?: number;
  tail_ms?: number;
  centroid_hz?: number;
  character?: string[];
}

export interface SfxCandidate {
  id: string;
  provider: 'sfxmint';
  providerAssetId: string;
  title: string;
  description?: string;
  tags: string[];
  duration: number; // in seconds
  format: AudioFormat;
  previewUrl: string;
  downloadUrl: string;
  sourcePageUrl?: string;
  license: 'CC0-1.0';
  category?: string;
  acoustics?: SfxAcoustics | null;
  formatMetadata?: Record<string, any>;
  score?: number; // 0 - 100 normalized score
  compositeRatio?: number; // 0.0 - 1.0 float score
  matchReasons: string[];
}

export interface ISfxProvider {
  readonly name: 'sfxmint';
  search(query: SfxSearchQuery): Promise<SfxCandidate[]>;
}
