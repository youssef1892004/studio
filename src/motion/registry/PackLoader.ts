import { PackAsset, PackManifest, PackHealthReport, AssetCategory } from './PackTypes';

// Static Pack Imports for Browser & Webpack Bundle Compatibility
import bizManifest from '../packs/Business/manifest.json';
import bizIcons from '../packs/Business/icons.json';
import bizEmoji from '../packs/Business/emoji.json';
import bizStickers from '../packs/Business/stickers.json';
import bizCallouts from '../packs/Business/callouts.json';
import bizShapes from '../packs/Business/shapes.json';

import eduManifest from '../packs/Education/manifest.json';
import eduIcons from '../packs/Education/icons.json';
import eduEmoji from '../packs/Education/emoji.json';
import eduStickers from '../packs/Education/stickers.json';
import eduCallouts from '../packs/Education/callouts.json';
import eduShapes from '../packs/Education/shapes.json';

import finManifest from '../packs/Finance/manifest.json';
import finIcons from '../packs/Finance/icons.json';
import finEmoji from '../packs/Finance/emoji.json';
import finStickers from '../packs/Finance/stickers.json';
import finCallouts from '../packs/Finance/callouts.json';
import finShapes from '../packs/Finance/shapes.json';

import gameManifest from '../packs/Gaming/manifest.json';
import gameIcons from '../packs/Gaming/icons.json';
import gameEmoji from '../packs/Gaming/emoji.json';
import gameStickers from '../packs/Gaming/stickers.json';
import gameCallouts from '../packs/Gaming/callouts.json';
import gameShapes from '../packs/Gaming/shapes.json';

import podManifest from '../packs/Podcast/manifest.json';
import podIcons from '../packs/Podcast/icons.json';
import podEmoji from '../packs/Podcast/emoji.json';
import podStickers from '../packs/Podcast/stickers.json';
import podCallouts from '../packs/Podcast/callouts.json';
import podShapes from '../packs/Podcast/shapes.json';

import mktManifest from '../packs/Marketing/manifest.json';
import mktIcons from '../packs/Marketing/icons.json';
import mktEmoji from '../packs/Marketing/emoji.json';
import mktStickers from '../packs/Marketing/stickers.json';
import mktCallouts from '../packs/Marketing/callouts.json';
import mktShapes from '../packs/Marketing/shapes.json';

export interface LoadedPack {
  manifest: PackManifest;
  assets: PackAsset[];
  health: PackHealthReport;
}

interface StaticPackBundle {
  manifest: any;
  categories: {
    icons: any[];
    emoji: any[];
    stickers: any[];
    callouts: any[];
    shapes: any[];
  };
}

export class PackLoader {
  private static readonly REQUIRED_CATEGORIES: AssetCategory[] = ['icons', 'emoji', 'stickers', 'callouts', 'shapes'];
  private static readonly MIN_ENGINE_VERSION = '1.0.0';

  private static readonly STATIC_BUNDLES: StaticPackBundle[] = [
    { manifest: bizManifest, categories: { icons: bizIcons, emoji: bizEmoji, stickers: bizStickers, callouts: bizCallouts, shapes: bizShapes } },
    { manifest: eduManifest, categories: { icons: eduIcons, emoji: eduEmoji, stickers: eduStickers, callouts: eduCallouts, shapes: eduShapes } },
    { manifest: finManifest, categories: { icons: finIcons, emoji: finEmoji, stickers: finStickers, callouts: finCallouts, shapes: finShapes } },
    { manifest: gameManifest, categories: { icons: gameIcons, emoji: gameEmoji, stickers: gameStickers, callouts: gameCallouts, shapes: gameShapes } },
    { manifest: podManifest, categories: { icons: podIcons, emoji: podEmoji, stickers: podStickers, callouts: podCallouts, shapes: podShapes } },
    { manifest: mktManifest, categories: { icons: mktIcons, emoji: mktEmoji, stickers: mktStickers, callouts: mktCallouts, shapes: mktShapes } }
  ];

  /**
   * Loads a single pack from static bundles or filesystem (if running in Node).
   */
  public loadPack(packDirName: string): LoadedPack {
    const warnings: string[] = [];
    const errors: string[] = [];

    // Search in static bundles first
    const staticBundle = PackLoader.STATIC_BUNDLES.find(b => 
      b.manifest.id.toLowerCase() === packDirName.toLowerCase() ||
      b.manifest.name.toLowerCase().includes(packDirName.toLowerCase())
    );

    if (staticBundle) {
      return this.processBundle(staticBundle, warnings, errors);
    }

    // Node.js Filesystem Fallback
    if (typeof window === 'undefined') {
      try {
        const fs = require('fs');
        const path = require('path');
        const packsDir = path.join(process.cwd(), 'src', 'motion', 'packs');
        const packPath = path.isAbsolute(packDirName) ? packDirName : path.join(packsDir, packDirName);

        if (!fs.existsSync(packPath)) {
          throw new Error(`[PackLoader] Missing pack directory: ${packPath}`);
        }

        const manifestPath = path.join(packPath, 'manifest.json');
        const manifest: PackManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        this.validateManifest(manifest, errors, warnings);

        const allAssets: PackAsset[] = [];
        const catFiles: Record<AssetCategory, string> = {
          icons: 'icons.json', emoji: 'emoji.json', stickers: 'stickers.json', callouts: 'callouts.json', shapes: 'shapes.json'
        };

        for (const cat of PackLoader.REQUIRED_CATEGORIES) {
          const filePath = path.join(packPath, catFiles[cat]);
          if (fs.existsSync(filePath)) {
            const items: PackAsset[] = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
            for (const item of items) {
              item.packId = manifest.id;
              item.category = cat;
              allAssets.push(item);
            }
          }
        }

        this.validateAssets(allAssets, errors, warnings);
        this.validatePaths(allAssets, errors, warnings);
        this.validateDuplicates(allAssets, errors, warnings);

        const status = errors.length > 0 ? 'Error' : warnings.length > 0 ? 'Warning' : 'Healthy';
        return { manifest, assets: allAssets, health: { packId: manifest.id, status, assetCount: allAssets.length, warnings, errors } };
      } catch (e: any) {
        throw new Error(`[PackLoader] Missing pack directory: ${packDirName}`);
      }
    }

    throw new Error(`[PackLoader] Missing pack directory: ${packDirName}`);
  }

  /**
   * Discovers and loads all packs.
   */
  public loadAllPacks(): LoadedPack[] {
    const loadedPacks: LoadedPack[] = [];

    for (const bundle of PackLoader.STATIC_BUNDLES) {
      const warnings: string[] = [];
      const errors: string[] = [];
      loadedPacks.push(this.processBundle(bundle, warnings, errors));
    }

    return loadedPacks;
  }

  private processBundle(bundle: StaticPackBundle, warnings: string[], errors: string[]): LoadedPack {
    const manifest: PackManifest = bundle.manifest;
    this.validateManifest(manifest, errors, warnings);

    const allAssets: PackAsset[] = [];
    for (const cat of PackLoader.REQUIRED_CATEGORIES) {
      const items = bundle.categories[cat] || [];
      for (const item of items) {
        allAssets.push({
          ...item,
          packId: manifest.id,
          category: cat
        });
      }
    }

    this.validateAssets(allAssets, errors, warnings);
    this.validatePaths(allAssets, errors, warnings);
    this.validateDuplicates(allAssets, errors, warnings);

    const status = errors.length > 0 ? 'Error' : warnings.length > 0 ? 'Warning' : 'Healthy';
    return {
      manifest,
      assets: allAssets,
      health: {
        packId: manifest.id,
        status,
        assetCount: allAssets.length,
        warnings,
        errors
      }
    };
  }

  private validateManifest(manifest: PackManifest, errors: string[], warnings: string[]) {
    if (!manifest.id) errors.push('Manifest missing required field: id');
    if (!manifest.name) errors.push('Manifest missing required field: name');
    if (!manifest.version) errors.push('Manifest missing required field: version');

    if (manifest.minEngineVersion && manifest.minEngineVersion > PackLoader.MIN_ENGINE_VERSION) {
      warnings.push(`Pack requires engine version ${manifest.minEngineVersion}, current is ${PackLoader.MIN_ENGINE_VERSION}`);
    }
  }

  private validateAssets(assets: PackAsset[], errors: string[], warnings: string[]) {
    for (const asset of assets) {
      if (!asset.id) errors.push('Asset missing required field: id');
      if (!asset.name) errors.push(`Asset (${asset.id || 'unknown'}) missing name`);
      if (!asset.keywords || !Array.isArray(asset.keywords)) {
        errors.push(`Asset (${asset.id}) missing keywords array`);
      }
    }
  }

  private validatePaths(assets: PackAsset[], errors: string[], warnings: string[]) {
    for (const asset of assets) {
      if (!asset.relativePath) {
        warnings.push(`Asset ${asset.id} missing relativePath`);
      }
    }
  }

  private validateDuplicates(assets: PackAsset[], errors: string[], warnings: string[]) {
    const seenIds = new Set<string>();
    for (const asset of assets) {
      if (seenIds.has(asset.id)) {
        warnings.push(`Duplicate asset ID detected: ${asset.id}`);
      }
      seenIds.add(asset.id);
    }
  }
}
