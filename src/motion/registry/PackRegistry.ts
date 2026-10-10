import { PackLoader, LoadedPack } from './PackLoader';
import { PackAsset, PackManifest, PackHealthReport, PackSearchFilter, AssetCategory } from './PackTypes';

export class PackRegistry {
  private static instance: PackRegistry | null = null;
  private packLoader: PackLoader;

  // In-Memory Fast Indexes
  private assetMap: Map<string, PackAsset> = new Map();
  private keywordIndex: Map<string, PackAsset[]> = new Map();
  private categoryIndex: Map<AssetCategory, PackAsset[]> = new Map();
  private styleIndex: Map<string, PackAsset[]> = new Map();
  private packs: Map<string, PackManifest> = new Map();
  private healthReports: PackHealthReport[] = [];

  // Fallback asset reference
  private fallbackAsset: PackAsset | null = null;

  // Cache & Performance Telemetry
  private isLoaded = false;
  private cacheHits = 0;
  private cacheMisses = 0;
  private totalLookupTimeMs = 0;
  private totalLookups = 0;

  private constructor() {
    this.packLoader = new PackLoader();
  }

  public static getInstance(): PackRegistry {
    if (!PackRegistry.instance) {
      PackRegistry.instance = new PackRegistry();
    }
    return PackRegistry.instance;
  }

  /**
   * Resets the singleton instance (useful for testing cache resets).
   */
  public static resetInstance(): void {
    PackRegistry.instance = null;
  }

  /**
   * Loads all packs and builds fast in-memory indexes once.
   */
  public loadPacks(): void {
    if (this.isLoaded) {
      this.cacheHits++;
      return;
    }

    const startTime = performance.now();
    const loadedPacks: LoadedPack[] = this.packLoader.loadAllPacks();

    this.assetMap.clear();
    this.keywordIndex.clear();
    this.categoryIndex.clear();
    this.styleIndex.clear();
    this.packs.clear();
    this.healthReports = [];

    for (const pack of loadedPacks) {
      this.packs.set(pack.manifest.id, pack.manifest);
      this.healthReports.push(pack.health);

      for (const asset of pack.assets) {
        // ID Index
        this.assetMap.set(asset.id, asset);

        // Keyword Index
        for (const kw of asset.keywords) {
          const lowerKw = kw.toLowerCase();
          if (!this.keywordIndex.has(lowerKw)) {
            this.keywordIndex.set(lowerKw, []);
          }
          this.keywordIndex.get(lowerKw)!.push(asset);
        }

        // Category Index
        if (!this.categoryIndex.has(asset.category)) {
          this.categoryIndex.set(asset.category, []);
        }
        this.categoryIndex.get(asset.category)!.push(asset);

        // Style Index
        const lowerStyle = asset.style.toLowerCase();
        if (!this.styleIndex.has(lowerStyle)) {
          this.styleIndex.set(lowerStyle, []);
        }
        this.styleIndex.get(lowerStyle)!.push(asset);

        // Check for fallback designation
        if (asset.id === 'fallback_default_shape' || asset.keywords.includes('fallback')) {
          if (!this.fallbackAsset) {
            this.fallbackAsset = asset;
          }
        }
      }
    }

    // Default system fallback asset if none marked
    if (!this.fallbackAsset && this.assetMap.size > 0) {
      this.fallbackAsset = Array.from(this.assetMap.values())[0];
    }

    this.isLoaded = true;
    const duration = performance.now() - startTime;
    console.log(`[PackRegistry] Indexed ${this.assetMap.size} assets across ${this.packs.size} packs in ${duration.toFixed(2)}ms`);
  }

  public ensureLoaded(): void {
    if (!this.isLoaded) {
      this.loadPacks();
      this.cacheMisses++;
    } else {
      this.cacheHits++;
    }
  }

  public findAsset(id: string): PackAsset | null {
    const startTime = performance.now();
    this.ensureLoaded();

    const asset = this.assetMap.get(id) || null;
    this.recordMetrics(startTime);
    return asset;
  }

  public findAssets(filter: Partial<PackSearchFilter>): PackAsset[] {
    const startTime = performance.now();
    this.ensureLoaded();

    let results = Array.from(this.assetMap.values());

    if (filter.category) {
      results = results.filter(a => a.category === filter.category);
    }
    if (filter.style) {
      results = results.filter(a => a.style.toLowerCase() === filter.style!.toLowerCase());
    }
    if (filter.packId) {
      results = results.filter(a => a.packId === filter.packId);
    }
    if (filter.language) {
      results = results.filter(a => a.language === filter.language);
    }
    if (filter.keyword) {
      const lowerKw = filter.keyword.toLowerCase();
      results = results.filter(a => a.keywords.some(k => k.toLowerCase().includes(lowerKw)));
    }

    this.recordMetrics(startTime);
    return results;
  }

  public findByKeyword(keyword: string): PackAsset | null {
    const startTime = performance.now();
    this.ensureLoaded();

    const lowerKw = keyword.toLowerCase();
    
    // 1. Direct Keyword Match
    const matches = this.keywordIndex.get(lowerKw);
    if (matches && matches.length > 0) {
      this.recordMetrics(startTime);
      return matches[0];
    }

    // 2. Partial Substring Keyword Match
    for (const [kw, assets] of this.keywordIndex.entries()) {
      if (kw.includes(lowerKw) || lowerKw.includes(kw)) {
        this.recordMetrics(startTime);
        return assets[0];
      }
    }

    this.recordMetrics(startTime);
    return null;
  }

  public findByCategory(category: AssetCategory): PackAsset[] {
    const startTime = performance.now();
    this.ensureLoaded();

    const assets = this.categoryIndex.get(category) || [];
    this.recordMetrics(startTime);
    return assets;
  }

  public findByStyle(style: string): PackAsset[] {
    const startTime = performance.now();
    this.ensureLoaded();

    const assets = this.styleIndex.get(style.toLowerCase()) || [];
    this.recordMetrics(startTime);
    return assets;
  }

  public findFallback(): PackAsset {
    const startTime = performance.now();
    this.ensureLoaded();

    if (!this.fallbackAsset) {
      throw new Error('[PackRegistry] Fatal: No fallback asset registered in Pack Registry.');
    }

    this.recordMetrics(startTime);
    return this.fallbackAsset;
  }

  public getHealthReport(): PackHealthReport[] {
    this.ensureLoaded();
    return this.healthReports;
  }

  public getTelemetryMetrics() {
    return {
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      totalLookups: this.totalLookups,
      averageLookupTimeMs: this.totalLookups > 0 ? (this.totalLookupTimeMs / this.totalLookups) : 0
    };
  }

  private recordMetrics(startTime: number) {
    const duration = performance.now() - startTime;
    this.totalLookupTimeMs += duration;
    this.totalLookups++;
  }
}
