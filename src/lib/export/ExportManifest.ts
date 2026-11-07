import { TimelineItem } from "@/lib/types";

export interface ExportTransform {
    xPercent: number;
    yPercent: number;
    scale: number;
    rotation: number;
    baseWidthPercent?: number;
    baseHeightPercent?: number;
}

export interface ExportAdjustments {
    brightness?: number;
    contrast?: number;
    saturation?: number;
}

export interface ExportTextStyle {
    fontSize?: number;
    color?: string;
    backgroundColor?: string;
    fontWeight?: string;
    fontFamily?: string;
    textAlign?: string;
    lineHeight?: number;
    letterSpacing?: number;
    textShadow?: {
        enabled: boolean;
        color: string;
        blur: number;
        x: number;
        y: number;
    };
    textStroke?: {
        enabled: boolean;
        width: number;
        color: string;
    };
}

export interface ExportVideoTrack {
    id: string;
    assetId: string;
    originalType: string;
    start: number;
    duration: number;
    mediaStartOffset: number;
    playbackRate: number;
    layerIndex: number; // Logical track grouping
    zOrder: number;     // Explicit render order (higher = top)
    transform: ExportTransform;
    opacity: number;
    adjustments: ExportAdjustments;
    isMuted?: boolean;
    volume?: number;
    fit?: 'cover' | 'contain';
}

export interface ExportAudioTrack {
    id: string;
    assetId: string;
    originalType: string;
    start: number;
    duration: number;
    mediaStartOffset: number;
    playbackRate: number;
    volume: number;
    fadeIn: number;
    fadeOut: number;
    isMuted: boolean;
}

export interface ExportTextTrack {
    id: string;
    start: number;
    duration: number;
    content: string;
    style: ExportTextStyle;
    transform: ExportTransform;
    layerIndex: number;
    zOrder: number;
}

export interface ExportManifest {
    version: number;
    revision: number;
    duration: number;
    assets: {
        [assetId: string]: {
            source: string;
        }
    };
    videoTracks: ExportVideoTrack[];
    audioTracks: ExportAudioTrack[];
    textTracks: ExportTextTrack[];
    settings: {
        width: number;
        height: number;
        fps: number;
    };
}

/**
 * Builds the Version 1 Export Manifest from TimelineState
 * Acts as the definitive contract between Preview and Renderer.
 */
export function buildExportManifest(
    timelineItems: TimelineItem[],
    totalDuration: number,
    settings: { width: number; height: number; fps?: number },
    revision: number = Date.now()
): ExportManifest {

    const assets: { [assetId: string]: { source: string } } = {};
    const videoTracks: ExportVideoTrack[] = [];
    const audioTracks: ExportAudioTrack[] = [];
    const textTracks: ExportTextTrack[] = [];

    // Helper to round floats to 3 decimal places to avoid FFmpeg precision errors
    const r = (n: number) => Number(n.toFixed(3));

    // Helper to deduplicate sources
    const getAssetId = (sourceUrl: string) => {
        if (!sourceUrl) return '';
        const existingId = Object.keys(assets).find(key => assets[key].source === sourceUrl);
        if (existingId) return existingId;
        const newId = `asset_${Object.keys(assets).length + 1}`;
        assets[newId] = { source: sourceUrl };
        return newId;
    };

    // Filter to visible items only, avoiding exported elements that are hidden
    const visibleItems = timelineItems.filter(item => item.visible !== false);

    visibleItems.forEach(item => {
        const isVisualMedia = item.type === 'video' || item.type === 'image' || item.type === 'scene';
        const isAudioMedia = item.type === 'audio' || item.type === 'voice' || item.type === 'effect' || item.type === 'music' || item.type === 'sfx';
        const isText = item.type === 'text';

        const sourceUrl = item.url || item.audioUrl || '';
        const assetId = getAssetId(sourceUrl);

        if (isVisualMedia) {
            videoTracks.push({
                id: item.id,
                assetId,
                originalType: item.type,
                start: r(item.start),
                duration: r(item.duration),
                mediaStartOffset: r(item.mediaStartOffset ?? 0),
                playbackRate: r(item.playbackRate ?? 1),
                layerIndex: item.layerIndex ?? 0,
                zOrder: item.layerIndex ?? 0, // Fallback to layerIndex, should be mapped from TimelineLayer eventually
                transform: {
                    xPercent: r(item.transform?.x ?? 50),
                    yPercent: r(item.transform?.y ?? 50),
                    scale: r(item.transform?.scale ?? 1),
                    rotation: r(item.transform?.rotation ?? 0),
                    baseWidthPercent: item.transform?.baseWidthPercent !== undefined ? r(item.transform.baseWidthPercent) : undefined,
                    baseHeightPercent: item.transform?.baseHeightPercent !== undefined ? r(item.transform.baseHeightPercent) : undefined
                },
                opacity: r(item.opacity ?? 1),
                adjustments: {
                    brightness: item.adjustments?.brightness !== undefined ? r(item.adjustments.brightness) : undefined,
                    contrast: item.adjustments?.contrast !== undefined ? r(item.adjustments.contrast) : undefined,
                    saturation: item.adjustments?.saturation !== undefined ? r(item.adjustments.saturation) : undefined
                },
                isMuted: item.isMuted,
                volume: item.volume !== undefined ? r(item.volume) : undefined,
                fit: (item.layerIndex === 0) ? 'cover' : 'contain'
            });
        }

        if (isAudioMedia) {
            audioTracks.push({
                id: item.id,
                assetId,
                originalType: item.type,
                start: r(item.start),
                duration: r(item.duration),
                mediaStartOffset: r(item.mediaStartOffset ?? 0),
                playbackRate: r(item.playbackRate ?? 1),
                volume: r(item.volume ?? 1),
                fadeIn: r(item.fadeIn ?? 0),
                fadeOut: r(item.fadeOut ?? 0),
                isMuted: item.isMuted ?? false
            });
        }

        if (isText) {
            textTracks.push({
                id: item.id,
                start: r(item.start),
                duration: r(item.duration),
                content: item.content,
                layerIndex: item.layerIndex ?? 0,
                zOrder: item.layerIndex ?? 0,
                transform: {
                    xPercent: r(item.transform?.x ?? 50),
                    yPercent: r(item.transform?.y ?? 50),
                    scale: r(item.transform?.scale ?? 1),
                    rotation: r(item.transform?.rotation ?? 0),
                    baseWidthPercent: item.transform?.baseWidthPercent !== undefined ? r(item.transform.baseWidthPercent) : undefined,
                    baseHeightPercent: item.transform?.baseHeightPercent !== undefined ? r(item.transform.baseHeightPercent) : undefined
                },
                style: {
                    fontSize: item.textStyle?.fontSize ?? 24,
                    color: item.textStyle?.color ?? '#ffffff',
                    backgroundColor: item.textStyle?.backgroundColor ?? 'transparent',
                    fontWeight: String(item.textStyle?.fontWeight ?? 'normal'),
                    fontFamily: item.textStyle?.fontFamily,
                    textAlign: item.textStyle?.textAlign,
                    lineHeight: item.textStyle?.lineHeight,
                    letterSpacing: item.textStyle?.letterSpacing,
                    textShadow: item.textStyle?.textShadow,
                    textStroke: item.textStyle?.textStroke
                }
            });
        }
    });

    return {
        version: 1,
        revision,
        duration: r(totalDuration),
        assets,
        videoTracks,
        audioTracks,
        textTracks,
        settings: {
            width: settings.width,
            height: settings.height,
            fps: settings.fps ?? 30
        }
    };
}

/**
 * Normalizes the manifest by clamping values to safe FFmpeg ranges
 * and ensuring logical bounds (e.g. opacity 0..1).
 */
export function normalizeManifest(manifest: ExportManifest): ExportManifest {
    const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

    manifest.duration = Math.max(0, manifest.duration);
    manifest.settings.fps = clamp(manifest.settings.fps, 1, 120);

    manifest.videoTracks.forEach(v => {
        v.playbackRate = Math.max(0.1, v.playbackRate);
        v.opacity = clamp(v.opacity, 0, 1);
        v.transform.scale = Math.max(0.01, v.transform.scale);
        if (v.volume !== undefined) v.volume = clamp(v.volume, 0, 1);
        v.start = Math.max(0, v.start);
        v.duration = Math.max(0, v.duration);
        v.mediaStartOffset = Math.max(0, v.mediaStartOffset);
    });

    manifest.audioTracks.forEach(a => {
        a.playbackRate = Math.max(0.1, a.playbackRate);
        a.volume = clamp(a.volume, 0, 1);
        a.start = Math.max(0, a.start);
        a.duration = Math.max(0, a.duration);
        a.mediaStartOffset = Math.max(0, a.mediaStartOffset);
        a.fadeIn = Math.max(0, a.fadeIn);
        a.fadeOut = Math.max(0, a.fadeOut);
    });

    manifest.textTracks.forEach(t => {
        t.start = Math.max(0, t.start);
        t.duration = Math.max(0, t.duration);
        t.transform.scale = Math.max(0.01, t.transform.scale);
    });

    return manifest;
}

/**
 * Validates the generated ExportManifest for correctness.
 * Returns an array of error messages. Empty array means valid.
 */
export function validateExportManifest(manifest: ExportManifest): string[] {
    const errors: string[] = [];

    if (manifest.duration <= 0) errors.push("Manifest duration must be > 0");
    if (!manifest.settings || manifest.settings.width <= 0 || manifest.settings.height <= 0) {
        errors.push("Invalid manifest settings (width/height)");
    }

    manifest.videoTracks.forEach(v => {
        if (!v.assetId || !manifest.assets[v.assetId]) errors.push(`Video track ${v.id} has invalid assetId`);
        if (v.start < 0) errors.push(`Video track ${v.id} has invalid start: ${v.start}`);
        if (v.duration <= 0) errors.push(`Video track ${v.id} has invalid duration: ${v.duration}`);
        if (v.transform.scale <= 0) errors.push(`Video track ${v.id} has invalid scale: ${v.transform.scale}`);
        if (v.opacity < 0 || v.opacity > 1) errors.push(`Video track ${v.id} has invalid opacity: ${v.opacity}`);
        if (v.zOrder === undefined) errors.push(`Video track ${v.id} missing zOrder`);
    });

    manifest.audioTracks.forEach(a => {
        if (!a.assetId || !manifest.assets[a.assetId]) errors.push(`Audio track ${a.id} has invalid assetId`);
        if (a.start < 0) errors.push(`Audio track ${a.id} has invalid start: ${a.start}`);
        if (a.duration <= 0) errors.push(`Audio track ${a.id} has invalid duration: ${a.duration}`);
        if (a.volume < 0 || a.volume > 1) errors.push(`Audio track ${a.id} has invalid volume: ${a.volume}`);
        if (a.fadeIn > a.duration) errors.push(`Audio track ${a.id} fadeIn (${a.fadeIn}) exceeds duration (${a.duration})`);
        if (a.fadeOut > a.duration) errors.push(`Audio track ${a.id} fadeOut (${a.fadeOut}) exceeds duration (${a.duration})`);
        if ((a.fadeIn + a.fadeOut) > a.duration) errors.push(`Audio track ${a.id} total fade exceeds duration`);
    });

    manifest.textTracks.forEach(t => {
        if (!t.content) errors.push(`Text track ${t.id} has no content`);
        if (t.start < 0) errors.push(`Text track ${t.id} has invalid start: ${t.start}`);
        if (t.duration <= 0) errors.push(`Text track ${t.id} has invalid duration: ${t.duration}`);
        if (t.zOrder === undefined) errors.push(`Text track ${t.id} missing zOrder`);
    });

    return errors;
}
