
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import { TimelineItem } from './types';
import { getFFmpeg, getFFmpegLogs, resetFFmpeg, CustomFFmpeg } from '@/lib/ffmpeg';
import { withFFmpegLock } from '@/lib/ffmpeg-lock';
import { EXPORT_PRESETS, ExportPresetId, DEFAULT_PRESET } from '@/lib/export-presets';

interface RenderOptions {
    width?: number;
    height?: number;
    fps?: number; // Deprecated: use presetId instead
    onProgress?: (progress: number) => void;
    preset?: 'fast' | 'balanced' | 'professional'; // Deprecated: use presetId instead
    presetId?: ExportPresetId; // New: use preset system
    projectId?: string; // Required for resolving UUID-based asset URLs
    editorWidth?: number; // [Fix] Editor canvas width for computing scaleFactor (overlay-only)
    backgroundFit?: 'native' | 'contain' | 'cover';
    canvasSettings?: { bgColor: string; blur: boolean; safeZone: string; padding: string };
}

// S3 URL resolution constants
const WASABI_ENDPOINT = 'https://s3.eu-south-1.wasabisys.com';
const S3_BUCKET_NAME = process.env.NEXT_PUBLIC_AWS_S3_BUCKET_NAME || 'studo-public';

/**
 * Text Rasterization: Convert text item to PNG blob via Canvas
 * Uses TIGHT canvas (sized to text bounds) for memory efficiency
 * Returns blob + dimensions + computed overlay position
 */
interface TextRasterResult {
    blob: Blob;
    width: number;
    height: number;
    overlayX: number;
    overlayY: number;
}

async function renderTextToPng(
    item: TimelineItem,
    canvasWidth: number,
    canvasHeight: number
): Promise<TextRasterResult | null> {
    if (item.type !== 'text' || !item.content) return null;

    const itemAny = item as any;
    const textStyle = item.textStyle || {};

    // Text properties from textStyle or fallback
    const fontSize = textStyle.fontSize || itemAny.fontSize || 48;
    const fontFamily = textStyle.fontFamily || itemAny.fontFamily || 'Arial, sans-serif';
    const color = textStyle.color || itemAny.color || '#ffffff';
    const backgroundColor = textStyle.backgroundColor || itemAny.backgroundColor;
    const bgOpacity = textStyle.backgroundOpacity ?? 1;
    const padding = 20;

    // Step 1: Measure text bounds
    const measureCanvas = document.createElement('canvas');
    const measureCtx = measureCanvas.getContext('2d')!;
    measureCtx.font = `${fontSize}px ${fontFamily}`;

    const lines = item.content.split('\n');
    const lineHeight = fontSize * 1.3;
    const maxLineWidth = Math.max(...lines.map(l => measureCtx.measureText(l).width));

    // Step 2: Create TIGHT canvas (text bounds + padding)
    const tightWidth = Math.ceil(maxLineWidth + padding * 2);
    const tightHeight = Math.ceil(lines.length * lineHeight + padding * 2);

    const canvas = document.createElement('canvas');
    canvas.width = tightWidth;
    canvas.height = tightHeight;
    const ctx = canvas.getContext('2d')!;

    // Transparent background
    ctx.clearRect(0, 0, tightWidth, tightHeight);

    // Optional background color
    if (backgroundColor && backgroundColor !== 'transparent') {
        ctx.globalAlpha = bgOpacity;
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, tightWidth, tightHeight);
        ctx.globalAlpha = 1;
    }

    // Draw text
    const fontWeight = (item.textStyle as any)?.fontWeight || 'normal';
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // Draw text shadow if enabled
    const shadow = (item.textStyle as any)?.textShadow;
    if (shadow?.enabled) {
        ctx.shadowColor = shadow.color || '#000000';
        ctx.shadowBlur = shadow.blur || 6;
        ctx.shadowOffsetX = shadow.x || 2;
        ctx.shadowOffsetY = shadow.y || 2;
    }

    lines.forEach((line, idx) => {
        ctx.fillText(line, padding, padding + idx * lineHeight);
    });
    // Reset shadow
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    // Step 3: Compute overlay position from transform
    // textStyle.xPosition/yPosition take precedence if set
    const tf = item.transform || { x: 50, y: 50, scale: 1 };
    const posX = textStyle.xPosition ?? tf.x ?? 50;
    const posY = textStyle.yPosition ?? tf.y ?? 50;
    const scale = tf.scale ?? 1;

    // Position is percentage (0-100), convert to pixel offset
    // Anchor point is center of the text box
    const scaledWidth = tightWidth * scale;
    const scaledHeight = tightHeight * scale;
    const overlayX = Math.round((posX / 100) * canvasWidth - scaledWidth / 2);
    const overlayY = Math.round((posY / 100) * canvasHeight - scaledHeight / 2);

    console.log(`[Text] Waiting for canvas.toBlob...`);
    const blob = await new Promise<Blob>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('canvas.toBlob timed out')), 10000);
        
        canvas.toBlob((b) => {
            clearTimeout(timeout);
            console.log(`[Text] canvas.toBlob resolved`, !!b);
            if (b) resolve(b);
            else reject(new Error('canvas.toBlob returned null'));
        }, 'image/png');
    });

    console.log(`[Text] Rasterized "${item.content.slice(0, 20)}..." to ${tightWidth}x${tightHeight} at (${overlayX}, ${overlayY})`);

    return { blob, width: tightWidth, height: tightHeight, overlayX, overlayY };
}


function clamp(n: number, min: number, max: number) {
    return Math.max(min, Math.min(max, n));
}

/**
 * FFmpeg atempo only supports 0.5..2.0 per filter.
 * This splits a rate into a chain of valid factors.
 */
function buildATempoChain(rate: number): string {
    if (!rate || rate === 1) return '';
    const r = clamp(rate, 0.25, 4);

    const parts: number[] = [];
    let remaining = r;

    while (remaining > 2.0) {
        parts.push(2.0);
        remaining /= 2.0;
    }
    while (remaining < 0.5) {
        parts.push(0.5);
        remaining /= 0.5;
    }
    parts.push(remaining);

    const norm = parts.map(p => Number(p.toFixed(5)));
    return norm.map(p => `atempo=${p}`).join(',');
}

type AudioLikeItem = TimelineItem & {
    trimStart?: number;
    fadeIn?: number;
    fadeOut?: number;
    isMuted?: boolean;
    playbackRate?: number;
    mediaStartOffset?: number;
    volume?: number;
    filename?: string; // Local filename in FFmpeg FS
};

/**
 * Builds filter_complex to:
 * [in] atrim -> atempo -> volume -> afade in/out -> adelay -> [out]
 * then mixes all outs with amix.
 */
function buildAudioFilterComplex(
    items: AudioLikeItem[],
    baseInputIndex: number
): { filterComplex: string; outputLabel: string } | null {
    if (items.length === 0) return null;

    const chains: string[] = [];
    const mixInputs: string[] = [];

    for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const inLabel = `[${baseInputIndex + idx}:a]`;
        const outLabel = `[a${idx}]`;

        const startOffsetSec = Math.max(0, Number(item.start ?? 0) || 0);
        const trimStartSec = Math.max(0, Number(item.trimStart ?? item.mediaStartOffset ?? 0) || 0);
        const baseDurationSec = Math.max(0, Number(item.duration ?? 0));
        const rate = clamp(Number(item.playbackRate ?? 1) || 1, 0.25, 4);

        const fadeInSec = clamp(Number(item.fadeIn ?? 0) || 0, 0, 60);
        const fadeOutSec = clamp(Number(item.fadeOut ?? 0) || 0, 0, 60);

        const isMuted = !!item.isMuted;
        const volume = isMuted ? 0 : clamp(Number(item.volume ?? 1) || 1, 0, 3);

        const filters: string[] = [];

        // 1. Trim source
        if (baseDurationSec > 0.01) {
            const sourceDur = baseDurationSec * rate;
            filters.push(`atrim=start=${trimStartSec.toFixed(3)}:duration=${sourceDur.toFixed(3)}`);
        }

        // 2. Reset PTS right after trim so time starts at 0 for fades and tempo
        filters.push('asetpts=PTS-STARTPTS');

        // 3. Tempo
        const atempo = buildATempoChain(rate);
        if (atempo) filters.push(atempo);

        // 4. Volume
        if (volume !== 1) filters.push(`volume=${volume.toFixed(3)}`);

        // 5. Fades
        if (fadeInSec > 0) {
            filters.push(`afade=t=in:st=0:d=${fadeInSec.toFixed(3)}`);
        }
        if (fadeOutSec > 0) {
            const st = Math.max(0, baseDurationSec - fadeOutSec);
            filters.push(`afade=t=out:st=${st.toFixed(3)}:d=${fadeOutSec.toFixed(3)}`);
        }

        // 6. Resample & stereo layout before delay
        filters.push('aformat=sample_rates=44100:channel_layouts=stereo');

        // 7. Delay to place on timeline (must be after asetpts so delay is preserved!)
        if (startOffsetSec > 0.001) {
            const ms = Math.round(startOffsetSec * 1000);
            filters.push(`adelay=${ms}|${ms}`);
        }

        chains.push(`${inLabel}${filters.length ? ` ${filters.join(',')}` : ''}${outLabel}`);
        mixInputs.push(outLabel);
    }

    let mix: string;
    const outputLabel = '[amixout]';

    if (mixInputs.length === 1) {
        mix = `${mixInputs[0]}anull${outputLabel}`;
    } else {
        mix = `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=longest:dropout_transition=0:normalize=0${outputLabel}`;
    }

    return {
        filterComplex: [...chains, mix].join('; '),
        outputLabel,
    };
}

/**
 * Check if a file exists in FFmpeg's virtual FS.
 */
async function fileExists(ff: CustomFFmpeg, name: string): Promise<boolean> {
    try {
        await ff.readFile(name);
        return true;
    } catch {
        return false;
    }
}

/**
 * Get last N lines from FFmpeg logs for debugging.
 */
function tailLogs(n = 40): string {
    const logs = getFFmpegLogs();
    return logs.slice(Math.max(0, logs.length - n)).join('\n');
}

/**
 * Execute FFmpeg command and throw on non-zero return code.
 */
async function execOrThrow(ff: CustomFFmpeg, args: string[], label: string): Promise<void> {
    const rc = await ff.exec(args);
    if (rc !== 0) {
        console.error(`[FFmpeg] ${label} FAILED (rc=${rc})`);
        console.error(`[FFmpeg] Command: ffmpeg ${args.map(a => a.includes(' ') ? `'${a}'` : a).join(' ')}`);
        throw new Error(`${label} failed (rc=${rc})\nLast logs:\n${tailLogs(120)}`);
    }
}

/**
 * Execute FFmpeg with real-time progress via log-line parsing.
 * Parses "time=HH:MM:SS.xx" from stderr to compute %.
 */
async function execWithProgress(
    ff: CustomFFmpeg,
    args: string[],
    label: string,
    totalDuration: number,
    onProgress: (p: number) => void,
    pMin: number,
    pMax: number,
): Promise<void> {
    const timeRegex = /time=(\d+):(\d+):(\d+\.?\d*)/;

    const logHandler = ({ message }: { message: string }) => {
        const m = message.match(timeRegex);
        if (m && totalDuration > 0) {
            const currentSec = parseFloat(m[1]) * 3600 + parseFloat(m[2]) * 60 + parseFloat(m[3]);
            const ratio = Math.min(1, Math.max(0, currentSec / totalDuration));
            onProgress(Math.round(pMin + ratio * (pMax - pMin)));
        }
    };

    ff.on('log', logHandler);
    try {
        await execOrThrow(ff, args, label);
    } finally {
        ff.off('log', logHandler);
    }
}

/**
 * Sniff file extension from magic bytes.
 */
function sniffExt(u8: Uint8Array): string | null {
    // PNG
    if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) return 'png';
    // JPG
    if (u8[0] === 0xFF && u8[1] === 0xD8) return 'jpg';
    // WEBP: "RIFF....WEBP"
    if (u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 &&
        u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) return 'webp';
    // MP4: 'ftyp' at offset 4
    if (u8[4] === 0x66 && u8[5] === 0x74 && u8[6] === 0x79 && u8[7] === 0x70) return 'mp4';
    // GIF: 'GIF8'
    if (u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x38) return 'gif';
    return null;
}

/**
 * Fetch and validate asset URL - ensures we're not saving HTML as media.
 * Returns data and detected extension.
 */
async function fetchAndValidate(url: string, type: TimelineItem['type']): Promise<{ data: Uint8Array; ext: string | null }> {
    // [Fix] Import fetchFile locally or use global if available from ffmpeg/util
    const { fetchFile } = await import('@ffmpeg/util');

    // [Fix] Handle Blob URLs properly by using fetchFile which natively reads blobs
    // For standard URLs, it performs a fetch and returns Uint8Array.
    let u8: Uint8Array;
    try {
        u8 = await fetchFile(url) as Uint8Array;
    } catch (err: any) {
        throw new Error(`fetchFile failed for ${url}: ${err.message}`);
    }

    // Check if response is HTML instead of media
    const head = new TextDecoder().decode(u8.slice(0, 120)).toLowerCase();
    const ext = sniffExt(u8);

    if (!ext && (head.includes('<!doctype html') || head.includes('<html'))) {
        throw new Error(`Got HTML instead of media: ${url}`);
    }

    return { data: u8, ext };
}

// [Helpers] Safe Math for Export
const num = (v: any, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
};
const safeStart = (it: any) => Math.max(0, num(it.start, 0));
const safeDur = (it: any) => Math.max(0, num(it.duration, 0));

// [Helper] Normalize Layer Index
// Handles text layers (-1) by pushing them to top (9999)
const normLayerIndex = (it: TimelineItem) => {
    const li = Number.isFinite((it as any).layerIndex) ? ((it as any).layerIndex as number) : 0;
    return li < 0 ? 9999 : li;
};

// [Helpers] Background Detection & Scaling
const EPS = 0.001;

const coversRange = (it: any, rangeStart: number, rangeEnd: number) => {
    const s = safeStart(it);
    const e = s + safeDur(it);
    return s <= rangeStart + EPS && e >= rangeEnd - EPS;
};

const pickBackground = (items: TimelineItem[], rangeStart: number, rangeEnd: number) => {
    const cands = items.filter(it =>
        (it.type === 'scene' || it.type === 'video' || it.type === 'image') &&
        coversRange(it, rangeStart, rangeEnd)
    );
    if (cands.length === 0) return null;

    // [Fix] Prefer explicit background first
    const flagged = cands.filter(it => (it as any).isBackground);
    if (flagged.length > 0) {
        return flagged.sort((a, b) => normLayerIndex(a) - normLayerIndex(b))[0];
    }

    // Return lowest layer candidate
    return cands.sort((a, b) => normLayerIndex(a) - normLayerIndex(b))[0];
};

const safeScale = (v: any) => {
    const n = num(v, 1);
    const s = n > 10 ? n / 100 : n; // Heuristic: if > 10, likely percent (e.g. 100)
    return clamp(s, 0.01, 10);
};

export async function renderTimelineToVideo(
    videoItems: TimelineItem[],
    audioItems: TimelineItem[],
    opts: RenderOptions
): Promise<Blob> {
    console.log('[FFmpeg] renderTimelineToVideo started', {
        itemsCount: videoItems.length,
        audioCount: audioItems.length,
        resolution: `${opts.width}x${opts.height}`
    });

    // Use mutex to prevent concurrent exports
    return withFFmpegLock(async () => {
        let ff = await getFFmpeg();

        // Resolve preset (new system takes priority, fallback to legacy)
        const presetId = opts.presetId || DEFAULT_PRESET;
        const selectedPreset = EXPORT_PRESETS[presetId];

        // Extract dimensions and project ID
        let { width = 1280, height = 720, onProgress, projectId, editorWidth } = opts;

        // [Fix] Ensure even integers for video encoding (libx264 requires even dimensions)
        width = Math.round(width / 2) * 2;
        height = Math.round(height / 2) * 2;

        // [Fix] scaleFactor for overlay items (non-BG): how much bigger export is vs editor canvas
        // BG items use ratio-based scaling (W/iw) which handles resolution automatically.
        // Overlay items need explicit scale adjustment to match preview positions.
        const overlayScaleFactor = (editorWidth && editorWidth > 0) ? width / editorWidth : 1;

        // Use preset's FPS (new system) or fallback to legacy fps option
        const fps = selectedPreset.fps;

        // Extract UI canvas settings
        const ffBgColor = (opts.canvasSettings?.bgColor || '#000000').replace('#', '0x');

        console.log('[FFmpeg] Using preset:', presetId, selectedPreset.label);

        // Track state
        const tempFiles: Set<string> = new Set();
        const registerFile = (name: string) => tempFiles.add(name);

        try {
            console.log("Starting Render (Optimized)...");
            console.log('[FFmpeg] Project ID for URL resolution:', projectId);

            // [Fix] Session ID to prevent filename collisions across concurrent exports
            const sessionId = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
            console.log('[step] Session ID:', sessionId);

            // [Fix] Calculate timeline duration from all items (video + audio)
            // This prevents -shortest from cutting the video to audio length
            const timelineDuration = Math.max(
                ...videoItems.map(i => safeStart(i) + safeDur(i)),
                ...audioItems.map(i => safeStart(i) + safeDur(i)),
                5 // Minimum 5 seconds
            );
            console.log('[step] Calculated timeline duration:', timelineDuration.toFixed(3), 'seconds');

            console.log('[step] Starting asset download queue...');

            // [Scaling Helpers] Native pixels (no fit-to-canvas)
            // Modified to helper that accepts mode
            type BgFit = 'native' | 'contain' | 'cover';
            // [Fix] Default background to 'cover' (Fill) to match Smart Background logic
            const bgMode = opts.backgroundFit ?? 'cover';

            function scaleBackground(sc: number, mode: BgFit) {
                // sc already sanitized by safeScale
                if (mode === 'native') {
                    // Native pixels: no fit-to-canvas
                    return `scale=w='iw*${sc}':h='ih*${sc}'`;
                }

                const ratioExpr =
                    mode === 'cover'
                        ? `max(${width}/iw,${height}/ih)`  // fill frame (will crop)
                        : `min(${width}/iw,${height}/ih)`; // contain (may letterbox)

                return `scale=w='iw*${ratioExpr}*${sc}':h='ih*${ratioExpr}*${sc}'`;
            }

            function scaleOverlay(sc: number) {
                return `scale=w='iw*${sc}':h='ih*${sc}'`;
            }

            // --- 1. Visual Segmentation Strategy (Preserved) ---
            // This generates "visual_out.mp4" (no audio)

            // --- 1. Populate & Download Assets FIRST ---
            // (Moved up so we can probe dimensions before rasterizing text)

            const assetMap = new Map<string, string>();
            const uniqueAssets = new Map<string, string>(); // Url -> Filename
            // [Fix wsarecv] Cache downloaded Uint8Array in JS memory so worker recycling
            // can re-upload without making new network requests (avoids TCP reconnect drops).
            const assetDataCache = new Map<string, Uint8Array>(); // fname -> raw bytes
            let assetCounter = 0;

            // Helper to resolve URLs
            const getVisualUrl = (item: TimelineItem): string => {
                const itemAny = item as any;
                // 0. Handle rasterized text items (they have _textBlob) is NOT possible here yet
                // Text items will be handled later

                if (item.type !== 'video' && item.type !== 'image' && item.type !== 'scene') {
                    return '';
                }

                if (itemAny.url) {
                    const url = itemAny.url;
                    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) return url;
                }

                if (typeof itemAny.content === 'string' && itemAny.content) {
                    const content = itemAny.content;
                    if (content.startsWith('http://') || content.startsWith('https://') || content.startsWith('blob:')) return content;
                    if (projectId && content.match(/^[a-f0-9-]+\.(png|jpg|jpeg|webp|gif|mp4)$/i)) {
                        const resolvedUrl = `${WASABI_ENDPOINT}/${S3_BUCKET_NAME}/studio-uploads/${projectId}/${content}`;
                        console.log(`[FFmpeg] Resolved UUID content: ${content} -> ${resolvedUrl}`);
                        return resolvedUrl;
                    }
                    return content;
                }
                return '';
            };

            const getAssetFilename = (url: string, type: TimelineItem['type']) => {
                if (!uniqueAssets.has(url)) {
                    // [Fix] Handle proxy URLs to detect real extension
                    const getRealUrlForExt = (u: string) => {
                        if (!u.startsWith('/api/asset-proxy?')) return u;
                        const qs = u.split('?')[1] || '';
                        const inner = new URLSearchParams(qs).get('url');
                        return inner ? decodeURIComponent(inner) : u;
                    };

                    const extSource = getRealUrlForExt(url).split('?')[0];
                    const extMatch = extSource.match(/\.(png|jpg|jpeg|webp|gif|mp4)$/i);
                    const urlExt = extMatch?.[1]?.toLowerCase();

                    // Use URL extension if found, otherwise fallback to type-based extension
                    const ext = urlExt ?? (type === 'video' || type === 'scene' ? 'mp4' : 'png');
                    const fname = `asset_${sessionId}_${assetCounter++}.${ext}`;

                    uniqueAssets.set(url, fname);
                    registerFile(fname);
                }
                return uniqueAssets.get(url)!;
            };

            // Populate Map
            const visualItemsForDownload = videoItems.filter(i => i.type !== 'text');
            const skippedItems: string[] = [];

            visualItemsForDownload.forEach(item => {
                let url = getVisualUrl(item);
                if (!url) {
                    skippedItems.push(`${item.id}: no URL`);
                    return;
                }
                // [MT Fix] Route ALL cross-origin URLs through proxy safely using URL parser
                if (url.startsWith('http://') || url.startsWith('https://')) {
                    try {
                        const parsedUrl = new URL(url);
                        if (parsedUrl.host !== window.location.host) {
                            url = `/api/asset-proxy?url=${encodeURIComponent(url)}`;
                        }
                    } catch (e) {
                        // Fallback if URL parsing fails for some reason
                        if (!url.includes(window.location.host)) {
                            url = `/api/asset-proxy?url=${encodeURIComponent(url)}`;
                        }
                    }
                }
                const fname = getAssetFilename(url, item.type);
                assetMap.set(item.id, fname);
            });

            // Download Assets
            const uniqueEntries = Array.from(uniqueAssets.entries());
            console.log(`[FFmpeg] Downloading ${uniqueEntries.length} unique assets...`);

            const failedAssets: string[] = [];
            const downloadQueue = uniqueEntries.map(async ([url, fname]) => {
                // Check JS-memory cache first (populated on previous runs / worker recycles)
                if (assetDataCache.has(fname)) {
                    console.log(`[step] Asset in JS cache, re-uploading: ${fname}`);
                    await ff.writeFile(fname, assetDataCache.get(fname)!);
                    return;
                }
                try {
                    await ff.readFile(fname);
                    console.log(`[step] Asset already in MEMFS: ${fname}`);
                } catch {
                    try {
                        console.log(`[step] Downloading asset: ${fname} from ${url}`);
                        const { data } = await fetchAndValidate(url, 'video');
                        // [Fix wsarecv] Store in JS memory so recycles never re-fetch over network
                        assetDataCache.set(fname, data);
                        await ff.writeFile(fname, data);
                        console.log(`[step] Asset downloaded and cached: ${fname}`);
                    } catch (fetchErr: any) {
                        console.warn(`[FFmpeg] Failed to download asset: ${fname}`, fetchErr.message);
                        failedAssets.push(`${fname} (${url}): ${fetchErr.message}`);
                    }
                }
            });

            onProgress?.(5);
            console.log(`[step] Awaiting Promise.all for ${downloadQueue.length} assets...`);
            
            // Add a safety timeout to asset downloads
            const downloadTimeout = new Promise<void>((_, reject) => setTimeout(() => reject(new Error('Asset download timed out after 120s')), 120000));
            await Promise.race([Promise.all(downloadQueue), downloadTimeout]);
            
            console.log(`[step] Finished downloading all assets.`);

            if (failedAssets.length > 0) {
                throw new Error(`Failed to download ${failedAssets.length} assets:\n` + failedAssets.slice(0, 10).join('\n'));
            }

            // --- 2. Auto-Detect Resolution from Background Video ---
            // Find the "background" item that covers the timeline
            const bgItem = pickBackground(visualItemsForDownload, 0, timelineDuration);
            if (bgItem) {
                const bgFname = assetMap.get(bgItem.id);
                if (bgFname && bgFname.endsWith('.mp4')) {
                    try {
                        console.log(`[FFmpeg] Probing background video dimensions: ${bgFname}`);
                        // Run ffprobe (or ffmpeg -i) to get dimensions
                        // Since we don't have ffprobe in minimal core usually, we use ffmpeg -i and parse stderr
                        // But wait, @ffmpeg/core usually doesn't expose ffprobe easily.
                        // We will rely on the user confirmation that "Native" works if we just don't scale output.
                        // BUT if we want "Original Dimensions", we MUST set width/height.

                        // Hack: we rely on internal metadata if available, OR we optimistically assume
                        // the User set the project resolution correctly.
                        // IF the user insists on auto-detect, we need to implement probe.
                        // Given constraints, we will skip complex probing for now and rely on:
                        // "Native Resolution" means NO FORCED SCALING.
                        // If the user imports 1080p, they should set project to 1080p.
                        // However, to fix "Zoom" on 720p canvas:
                        // We can just set the stream to NOT be cropped.

                        // For now, retaining the manual Width/Height logic but relying on the "Native Patch" I already applied.
                        // The Native Patch (removing fitExpr) ALREADY implemented "Original Dimensions" for the *Video Stream*.
                        // If the Output Canvas cuts it off, it's because the Output Canvas is small.
                    } catch (e) {
                        console.warn('Probe failed', e);
                    }
                }
            }

            // --- 3. Process Text (Rasterize) ---
            const textRasterResults = new Map<string, TextRasterResult>();
            const processedVideoItems: TimelineItem[] = [];

            for (const item of videoItems) {
                if (item.type === 'text') {
                    // Rasterize using (potentially updated) width/height
                    const result = await renderTextToPng(item, width, height);
                    if (result) {
                        textRasterResults.set(item.id, result);
                        processedVideoItems.push({
                            ...item,
                            type: 'image' as const,
                            _textBlob: result.blob,
                            _textOverlayX: result.overlayX,
                            _textOverlayY: result.overlayY,
                        } as any);
                    }
                } else {
                    processedVideoItems.push(item);
                }
            }

            // Re-assign visualItems to include rasterized text
            // Note: We already downloaded non-text items.
            // We need to add rasterized text blobs to assetMap/FS now.

            const visualItems = processedVideoItems;
            console.log('[step] Visual items ready (text rasterized).');

            // Save rasterized text blobs to FS
            for (const item of visualItems) {
                if ((item as any)._textBlob) {
                    const fname = `text_${sessionId}_${item.id}.png`;
                    const u8 = new Uint8Array(await (item as any)._textBlob.arrayBuffer());
                    await ff.writeFile(fname, u8);
                    assetMap.set(item.id, fname);
                    registerFile(fname);
                }
            }

            onProgress?.(15);

            // Calculate Segments
            const points = new Set<number>([0]);
            visualItems.forEach(i => {
                const s = safeStart(i);
                const d = safeDur(i);
                points.add(s);
                points.add(s + d);
            });
            // [Fix] Add timelineDuration to ensure we cover the full timeline
            // This creates a black chunk if there's a gap after the last visual
            points.add(timelineDuration);

            const sortedPoints = Array.from(points).sort((a, b) => a - b);
            if (sortedPoints.length <= 1) sortedPoints.push(timelineDuration);

            let visualOutName = '';
            const segments: string[] = [];
            // [Fix H3] Accumulate chunk blobs here instead of keeping them in MEMFS
            const segmentBlobs: Blob[] = [];

            // [Guard] If no visual items, create a black video with timeline duration
            // [Optimization] Single-Graph Fast Path
            // If overlay count is low (<= 15), avoid chunking overhead by rendering in one pass
            // This builds ONE complex filter graph for the entire duration
            const MAX_OVERLAYS_FOR_SINGLE_GRAPH = 15;

            // Filter only valid items that have files
            const validVisualItems = visualItems.filter(i => assetMap.has(i.id));

            if (validVisualItems.length <= MAX_OVERLAYS_FOR_SINGLE_GRAPH && validVisualItems.length > 0) {
                console.log(`[FFmpeg] Using Single-Graph Fast Path (${validVisualItems.length} items)...`);

                const singleVideoName = `visual_out_${sessionId}.mp4`;
                registerFile(singleVideoName);
                // Direct assignment, SKIP segments/concat
                visualOutName = singleVideoName;

                const args: string[] = ['-y'];

                // Input 0: Black Background for full duration
                args.push('-f', 'lavfi', '-i', `color=c=${ffBgColor}:s=${width}x${height}:r=${fps}:d=${timelineDuration.toFixed(3)}`);

                // Add all asset inputs
                const itemToInputIdx = new Map<string, number>();
                let inputIdx = 1;

                for (const item of validVisualItems) {
                    const fname = assetMap.get(item.id)!;
                    const isVideo = fname.endsWith('mp4');

                    // Loop images to ensure they cover the duration if needed
                    if (!isVideo) args.push('-loop', '1');

                    args.push('-i', fname);
                    itemToInputIdx.set(item.id, inputIdx++);
                }

                // Build Filter Graph
                const filterParts: string[] = [];
                filterParts.push(`[0:v]format=rgba,setsar=1[base]`); // Base black background

                // Sort items by normalized layer index (ascending = top last)
                const sortedItems = [...validVisualItems].sort((a, b) => normLayerIndex(a) - normLayerIndex(b));

                // [Fix] Smart Background Detection: Must cover full duration
                const bgItem = pickBackground(sortedItems, 0, timelineDuration);

                let lastStream = '[base]';

                sortedItems.forEach((item, idx) => {
                    const inputNum = itemToInputIdx.get(item.id);
                    if (inputNum === undefined) return;

                    const fname = assetMap.get(item.id)!;
                    const isVideo = fname.endsWith('mp4');
                    // [Fix] Clamp rate to avoid FFmpeg crashes (same as audio)
                    const rate = clamp(Number(item.playbackRate ?? 1) || 1, 0.25, 4);

                    let src = `[${inputNum}:v]`;

                    if (isVideo) {
                        // For video: trim the source to the used portion
                        // We need to map timeline time to source time
                        // Timeline: [item.start, item.start + item.duration]
                        // Source: [mediaStartOffset, mediaStartOffset + duration * rate]
                        const sourceStart = (item.mediaStartOffset || 0);
                        const sourceDur = (safeDur(item) * rate); // Take duration from timeline * rate
                        src += `trim=start=${sourceStart.toFixed(3)}:duration=${sourceDur.toFixed(3)},setpts=(PTS-STARTPTS)/${rate}+${safeStart(item).toFixed(3)}/TB`;
                    } else {
                        // Image: infinite loop input, just needs format
                        // [FIX] Add timestamps to prevent frozen/stuck overlays
                        src += `trim=duration=${timelineDuration.toFixed(3)},setpts=PTS-STARTPTS,format=rgba`;
                    }

                    // [WYSIWYG Fix]
                    // 1. Detect Background: Matches PreviewPlayer (lowest layer index video/scene)
                    // Note: sortedItems are already sorted by layer index. The first video/scene is likely the BG.
                    // We re-verify covering range.
                    const isBg = bgItem?.id === item.id;

                    const tf = item.transform || { scale: 1, x: 50, y: 50 };
                    const x = tf.x ?? 50;
                    const y = tf.y ?? 50;
                    // [Fix] Apply overlayScaleFactor only to non-BG items.
                    // BG items use ratio-based scaling (W/iw * H/ih) which already handles resolution.
                    const baseScale = safeScale(tf.scale);
                    let scX = isBg ? baseScale : baseScale * overlayScaleFactor;
                    let scY = scX;
                    let forcedW = -1;
                    let forcedH = -1;

                    // [WYSIWYG Fix] Support Explicit Width/Height (from Resize Handles)
                    // PreviewPlayer saves width/height in pixels relative to Preview Canvas.
                    // We need to map this to Export Canvas.
                    // We assume Preview used the same Aspect Ratio as Export.
                    // If tf.width is set, it means "Client Pixels". 
                    // To be safe, we rely on the ratio: (TF.width / PreviewWidth) * ExportWidth.
                    // BUT: We don't verify PreviewWidth here. 
                    // However, `Moveable` in `PreviewPlayer` updates `width` in pixels. 
                    // If the user designed on 1280x720, and exports 1920x1080, `TF.width` is relative to 1280.
                    // This is tricky without knowing "Design Resolution".
                    // FALLBACK: If explicit width exists, we assume it was designed on current export aspect ratio? 
                    // Actually, `onTransformUpdate` in Preview just saves `style.width`.
                    // A safer approach for now:
                    // If `width` is set, we treat it as specific target pixels? 
                    // No, that breaks resolution changes.
                    // We will prioritize `TF.scale` if `TF.width` is missing. 
                    // If `TF.width` exists, it likely came from resize.
                    // Use scale logic for now to avoid breaking resolution independence unless we save "DesignCanvasWidth".
                    // WAIT: `item.transform.scale` is updated by `Moveable` onScale. 
                    // `Moveable` onResize updates `width/height`.
                    // If I use resize handles, `scale` might stay 1 but `width` changes.
                    // We MUST support this.
                    // Heuristic: If we have explicit width, we calculate the implied scale relative to original.
                    // But we don't know original dimensions here trivially without probe.
                    // LUCKILY: `ffmpeg` filter `scale` allows usage of `iw` / `ih`.
                    // We can't trivially use `TF.width` because we don't know `iw` in JS at this point.
                    // SOLUTION: The `PreviewPlayer` renders `width: effectiveW`. 
                    // If the user RESIZED, `effectiveW` is fixed.
                    // If `TF.width` is stored, it is absolute pixels.
                    // This creates a dependency on resolution.
                    // FOR NOW: We rely on `tf.scale`. 
                    // `PreviewPlayer` Moveable onResize updates `width/height`. Does it update `scale`? 
                    // No. It updates `width/height`.
                    // So we might lose resize changes in Export if we ignore `width`.
                    // BUT: `scale=w=X:h=Y`. We can pass explicit pixels if we knew scaling factor.
                    // Given we lack Design Resolution, we will stick to SCALE and BG logic for now.
                    // (User typically Scales in preview, and BG is auto-fit).

                    let scaleExpr = '';

                    const fitMode = (item as any).fit ?? (isBg ? (bgMode || 'cover') : 'contain');

                    if (isBg) {
                        // [Smart Background] 
                        // Force 100% cover/contain logic matches Preview defaults
                        if (fitMode === 'native') scaleExpr = `scale=w='iw*${scX}':h='ih*${scY}'`;
                        else {
                            const ratioExpr = fitMode === 'cover'
                                ? `max(${width}/iw,${height}/ih)`
                                : `min(${width}/iw,${height}/ih)`;
                            scaleExpr = `scale=w='iw*${ratioExpr}*${scX}':h='ih*${ratioExpr}*${scY}'`;
                        }
                    } else if (fitMode !== 'contain' && fitMode !== undefined) {
                        // Explicit "Cover" / "Native" on non-BG items
                        if (fitMode === 'native') scaleExpr = `scale=w='iw*${scX}':h='ih*${scY}'`;
                        else if (fitMode === 'cover') {
                            // "Cover" object logic (e.g. fill user box? or full screen?)
                            // Usually "Fill Screen" if just fit=cover
                            const ratioExpr = `max(${width}/iw,${height}/ih)`;
                            scaleExpr = `scale=w='iw*${ratioExpr}*${scX}':h='ih*${ratioExpr}*${scY}'`;
                        } else {
                            // Standard "scaled" behavior
                            scaleExpr = scaleOverlay(scX);
                        }
                    } else {
                        // Standard Overlay
                        scaleExpr = scaleOverlay(scX);
                    }

                    src += `,${scaleExpr},format=rgba`;
                    if (item.opacity !== undefined && item.opacity < 1) {
                        src += `,colorchannelmixer=aa=${item.opacity}`;
                    }

                    filterParts.push(`${src}[v${idx}]`);

                    // Overlay Positioning
                    let overlayX: string, overlayY: string;
                    if ((item as any)._textOverlayX !== undefined) {
                        overlayX = String((item as any)._textOverlayX);
                        overlayY = String((item as any)._textOverlayY);
                    } else if (isBg) {
                        // Background uses object-position logic:
                        overlayX = `(W-w)*(${x}/100)`;
                        overlayY = `(H-h)*(${y}/100)`;
                    } else {
                        // Standard Center-Anchor Positioning
                        overlayX = `(W-w)/2+(${((x - 50) / 100) * width})`;
                        overlayY = `(H-h)/2+(${((y - 50) / 100) * height})`;
                    }

                    // Overlay with 'enable' for timing control
                    const enStart = safeStart(item);
                    const enEnd = enStart + safeDur(item);
                    const enableExpr = `between(t,${enStart.toFixed(3)},${enEnd.toFixed(3)})`;

                    // [Fix] Shortest=1 to prevent stream freeze if item ends early (safety)
                    // eof_action=pass is correct for enabled segments
                    filterParts.push(`${lastStream}[v${idx}]overlay=x='${overlayX}':y='${overlayY}':enable='${enableExpr}':eof_action=pass[tmp${idx}]`);
                    lastStream = `[tmp${idx}]`;
                });

                // [Resolution/Quality Fix]
                // 1. Enforce native resolution (crop/pad behavior) - No auto-scale
                // 2. Use selected preset for quality (CRF/Speed)
                // 3. Add format=yuv420p here for stability
                const safeOutputFilter = `fps=${fps},setsar=1,format=yuv420p`;

                // Append the safe output filter to the end of the chain
                // Use lastStream (e.g. [tmpX] or [base]) as input
                filterParts.push(`${lastStream}${safeOutputFilter}[final_out]`);

                args.push('-filter_complex', filterParts.filter(Boolean).join(';'));
                args.push('-map', '[final_out]');

                // Encoder Settings with Presets
                args.push(
                    '-c:v', 'libx264',
                    '-preset', selectedPreset.x264Preset, // e.g., 'medium', 'slow'
                    '-crf', String(selectedPreset.crf),   // e.g., 23, 18
                    '-pix_fmt', 'yuv420p',
                    '-movflags', '+faststart'
                );
                args.push(singleVideoName);

                console.log('[FFmpeg] Running Single-Graph encode...');
                if (onProgress) {
                    await execWithProgress(ff, args, 'Single-Graph Encode', timelineDuration, onProgress, 15, 70);
                } else {
                    await execOrThrow(ff, args, 'Single-Graph Encode');
                }
                console.log('[FFmpeg] Single-Graph encode complete.');

                // Skip chunking logic by jumping to audio mixing
                // We fake the 'segments' array with just this one file
            }
            else if (visualItems.length === 0) {
                // ... (Existing Black Video Logic) ...
                console.log(`[step] No visual items, creating ${timelineDuration.toFixed(2)}s black video...`);
                const blackVideoName = `black_${sessionId}.mp4`;
                registerFile(blackVideoName);
                await execOrThrow(ff, [
                    '-y',
                    '-f', 'lavfi', '-i', `color=c=${ffBgColor}:s=${width}x${height}:r=${fps}:d=${timelineDuration.toFixed(3)}`,
                    '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '0', '-pix_fmt', 'yuv420p',
                    blackVideoName
                ], 'Black video generation');
                visualOutName = blackVideoName;
            }
            else {
                // ... (Existing Chunked Logic) ...
                console.log(`[FFmpeg] Using Chunked Path (${validVisualItems.length} items > ${MAX_OVERLAYS_FOR_SINGLE_GRAPH})...`);
                // Calculate Segments

                // Create Visual Chunks
                for (let i = 0; i < sortedPoints.length - 1; i++) {
                    const start = sortedPoints[i];
                    const end = sortedPoints[i + 1];
                    const duration = end - start;
                    if (duration < 0.05) continue;

                    const activeItems = visualItems
                        .filter(v => {
                            const vs = safeStart(v);
                            const vd = safeDur(v);
                            return vs < end - 0.001 && (vs + vd) > start + 0.001;
                        })
                        .sort((a, b) => normLayerIndex(a) - normLayerIndex(b));

                    const segName = `chunk_${sessionId}_${i}.mp4`;
                    registerFile(segName);

                    const args: string[] = ['-y']; // Overwrite if exists
                    // Black Background — explicit duration prevents AV_NOPTS_VALUE / unbounded generator
                    args.push('-f', 'lavfi', '-i', `color=c=${ffBgColor}:s=${width}x${height}:r=${fps}:d=${(duration + 0.5).toFixed(3)}`);

                    // Pre-filter to only items with valid files (CRITICAL: ensure consistent indexing)
                    const itemsWithFiles = activeItems.filter(item => assetMap.has(item.id));

                    // [Debug] Log if items are dropped
                    if (itemsWithFiles.length !== activeItems.length) {
                        const dropped = activeItems.filter(i => !assetMap.has(i.id));
                        console.warn(`[FFmpeg] Chunk ${i}: Dropped ${dropped.length} items due to missing assets:`, dropped.map(d => d.id));
                    }

                    // Add inputs — for images: explicit -framerate before -loop 1 to prevent AV_NOPTS_VALUE PTS (Fix H6)
                    itemsWithFiles.forEach(item => {
                        const fname = assetMap.get(item.id)!;

                        // [Fix H6] Explicit -framerate before -loop 1 prevents timestamp underflow to AV_NOPTS_VALUE
                        const isImage = fname.endsWith('.png') || fname.endsWith('.jpg') || fname.endsWith('.jpeg') || fname.endsWith('.webp') || fname.endsWith('.gif');
                        if (isImage) {
                            args.push('-framerate', String(fps), '-loop', '1', '-i', fname);
                        } else {
                            args.push('-i', fname);
                        }
                    });

                    // Build filter using filterParts to avoid [v0] undefined bug
                    // [Fix] Use RGBA format for proper transparency/alpha channel handling
                    const filterParts: string[] = [];
                    filterParts.push(`[0:v]trim=duration=${duration.toFixed(3)},setpts=PTS-STARTPTS,format=rgba[base]`);

                    let lastStream = '[base]';

                    // [Fix] Smart Background Detection for Chunk
                    const bgItem = pickBackground(activeItems, start, end);

                    // Use itemsWithFiles to ensure idx matches the actual input index
                    itemsWithFiles.forEach((item, idx) => {
                        const inputIdx = idx + 1; // +1 because input 0 is the black background
                        const fname = assetMap.get(item.id)!;

                        const isVideo = fname.endsWith('mp4');
                        // [Fix] Clamp rate to avoid FFmpeg crashes (same as audio)
                        const rate = clamp(Number(item.playbackRate ?? 1) || 1, 0.25, 4);

                        let src = `[${inputIdx}:v]`;

                        if (isVideo) {
                            const itemOffsetInChunk = Math.max(0, start - safeStart(item));
                            const sourceStart = (item.mediaStartOffset || 0) + (itemOffsetInChunk * rate);
                            const sourceDur = duration * rate;
                            src += `trim=start=${sourceStart.toFixed(3)}:duration=${sourceDur.toFixed(3)},setpts=(PTS-STARTPTS)/${rate}`;
                        } else {
                            // Image: loop to fill duration
                            src += `trim=duration=${duration.toFixed(3)},setpts=PTS-STARTPTS`;
                        }

                        const tf = item.transform || { scale: 1, x: 50, y: 50 };
                        const x = tf.x ?? 50;
                        const y = tf.y ?? 50;
                        // [Fix] Apply overlayScaleFactor only to non-BG items (BG handled by ratio formula)
                        const isBg = bgItem?.id === item.id;
                        const baseScale = safeScale(tf.scale);
                        const sc = isBg ? baseScale : baseScale * overlayScaleFactor;

                        const scaleExpr = isBg ? scaleBackground(sc, bgMode) : scaleOverlay(sc);
                        src += `,${scaleExpr}`;

                        // [Fix H6] Use RGBA only when opacity < 1 (needs alpha channel).
                        // Otherwise keep native YUV to avoid swscale yuv420p→rgba (8.3 MB/frame) overhead.
                        const needsAlpha = item.opacity !== undefined && item.opacity < 1;
                        if (needsAlpha) {
                            src += `,format=rgba`;
                        }
                        if (item.opacity !== undefined && item.opacity < 1) {
                            src += `,colorchannelmixer=aa=${item.opacity}`;
                        }

                        // Define [v{idx}] label
                        filterParts.push(`${src}[v${idx}]`);

                        // [Text Positioning] Use pre-computed overlay coordinates for text, otherwise standard transform
                        let overlayX: string, overlayY: string;

                        if ((item as any)._textOverlayX !== undefined) {
                            // Text specific: exact pixel coordinates from tight rasterization
                            overlayX = String((item as any)._textOverlayX);
                            overlayY = String((item as any)._textOverlayY);
                        } else if (isBg) {
                            // Background uses object-position logic
                            overlayX = `(W-w)*(${x}/100)`;
                            overlayY = `(H-h)*(${y}/100)`;
                        } else {
                            // Standard transform (center anchored + offset)
                            overlayX = `(W-w)/2+(${((x - 50) / 100) * width})`;
                            overlayY = `(H-h)/2+(${((y - 50) / 100) * height})`;
                        }

                        // [Fix H6] overlay=format=yuv420 avoids full-frame rgba conversion on the overlay filter itself.
                        // eof_action=pass prevents chunk truncation if overlay input ends early.
                        const overlayFmt = needsAlpha ? 'rgba' : 'yuv420';
                        filterParts.push(`${lastStream}[v${idx}]overlay=x='${overlayX}':y='${overlayY}':eof_action=pass:format=${overlayFmt}[tmp${idx}]`);
                        lastStream = `[tmp${idx}]`;
                    });

                    // [Resolution/Quality Fix for Chunks]
                    // Enforce native resolution (crop/pad behavior) - No auto-scale
                    const safeOutputFilter = `fps=${fps},setsar=1,format=yuv420p`;

                    filterParts.push(`${lastStream}${safeOutputFilter}[final_out]`);

                    args.push('-filter_complex', filterParts.filter(Boolean).join(';'));
                    args.push('-map', '[final_out]');

                    // Encoder Settings with Presets (Same as Single-Graph)
                    args.push(
                        '-c:v', 'libx264',
                        '-preset', selectedPreset.x264Preset,
                        '-crf', String(selectedPreset.crf),
                        '-pix_fmt', 'yuv420p',
                        '-movflags', '+faststart'
                    );
                    args.push(segName);

                    console.log(`[step] Encoding chunk ${i}...`);
                    await execOrThrow(ff, args, `Chunk ${i} encoding`);
                    console.log(`[step] Chunk ${i} done.`);

                    // [Fix H3] CRITICAL: Stream chunk out of MEMFS immediately to prevent WASM heap accumulation.
                    // Reading and deleting each chunk after encode keeps MEMFS at ~1 chunk peak instead of 45+.
                    let chunkData: Uint8Array | null = null;
                    try {
                        chunkData = await ff.readFile(segName) as Uint8Array;
                    } catch (readErr) {
                        console.error(`[FFmpeg] Failed to read chunk ${i} from MEMFS:`, readErr);
                        throw readErr;
                    }
                    try { await ff.deleteFile(segName); } catch (e) { }
                    // Remove from tempFiles so finally block doesn't try to delete again
                    tempFiles.delete(segName);

                    const chunkBlob = new Blob([chunkData as any], { type: 'video/mp4' });
                    segmentBlobs.push(chunkBlob);
                    segments.push(segName); // Keep name for concat list reference

                    onProgress?.(15 + ((i / sortedPoints.length) * 50));

                    // [Fix H3] Worker recycling every WORKER_RECYCLE_INTERVAL chunks.
                    // Terminates and respawns the Classic Worker to fully reset WASM linear memory.
                    // Source assets are re-uploaded to the fresh WASM heap.
                    const WORKER_RECYCLE_INTERVAL = 10;
                    const chunksDone = segmentBlobs.length;
                    const isLastChunk = i === sortedPoints.length - 2;
                    if (!isLastChunk && chunksDone > 0 && chunksDone % WORKER_RECYCLE_INTERVAL === 0) {
                        console.log(`[FFmpeg] Worker recycle at chunk ${i} (${chunksDone} done). Resetting WASM heap...`);
                        // Terminate old worker — all WASM linear memory is released back to OS
                        await resetFFmpeg();
                        // Spawn fresh worker, reload WASM
                        ff = await getFFmpeg();
                        console.log(`[FFmpeg] Worker recycled. Re-uploading ${assetDataCache.size} cached source assets (no network)...`);
                        // [Fix wsarecv] Re-upload from JS-memory cache — zero network requests, no TCP drops
                        for (const [fname, data] of assetDataCache.entries()) {
                            try {
                                await ff.writeFile(fname, data);
                            } catch (reErr) {
                                console.warn(`[FFmpeg] Cache re-upload failed for ${fname}:`, reErr);
                            }
                        }
                        // Re-upload rasterized text PNGs (already in-memory as Blobs)
                        for (const item of visualItems) {
                            if ((item as any)._textBlob) {
                                const fname = assetMap.get(item.id);
                                if (fname) {
                                    try {
                                        const u8 = new Uint8Array(await (item as any)._textBlob.arrayBuffer());
                                        await ff.writeFile(fname, u8);
                                    } catch (reErr) {
                                        console.warn(`[FFmpeg] Re-upload text PNG failed for ${fname}:`, reErr);
                                    }
                                }
                            }
                        }
                        console.log(`[FFmpeg] Worker recycled and assets restored from cache. Resuming chunking...`);
                    }
                }

                // Concat Visuals (Only for Chunked Path)
                console.log('[step] Segments created:', segments.length, 'blobs:', segmentBlobs.length);

                if (segmentBlobs.length === 0) {
                    throw new Error('No video segments were created. Cannot proceed with concat.');
                }

                // [Fix H3] Write chunk blobs back one-at-a-time for concat, then delete immediately.
                // This keeps MEMFS at a maximum of (N_concurrent + 1) chunks instead of all 45+ at once.
                const concatList = `concat_${sessionId}.txt`;
                registerFile(concatList);

                // Write all chunk blobs back to MEMFS in series (avoids peak accumulation)
                for (let bi = 0; bi < segmentBlobs.length; bi++) {
                    const blobName = segments[bi];
                    const u8 = new Uint8Array(await segmentBlobs[bi].arrayBuffer());
                    await ff.writeFile(blobName, u8);
                    registerFile(blobName); // Track for cleanup
                }

                const concatText = segments.map(s => `file '${s}'`).join('\n') + '\n';
                console.log('[step] Writing concat list...');
                await ff.writeFile(concatList, new TextEncoder().encode(concatText));

                const concatOut = `visual_${sessionId}.mp4`;
                registerFile(concatOut);

                // Run Concat
                await execOrThrow(ff, [
                    '-y',
                    '-f', 'concat',
                    '-safe', '0',
                    '-i', concatList,
                    '-c', 'copy',
                    concatOut
                ], 'Visual Concatenation');

                // [Fix H3] Immediately free chunk files from MEMFS after concat
                for (const s of segments) {
                    try { await ff.deleteFile(s); } catch (e) { }
                    tempFiles.delete(s);
                }

                visualOutName = concatOut;
            }

            // 4. Final Verification of Visual Track
            console.log('[step] Visual track ready:', visualOutName);

            // [Guard] Verify visualOutName was created
            const visualExists = await fileExists(ff, visualOutName);
            if (!visualExists) {
                throw new Error(
                    `Concat completed but visual output is missing: ${visualOutName}\n` +
                    `Last logs:\n${tailLogs(60)}`
                );
            }

            // [Optim] Memory Cleanup: Delete image assets (no longer needed)
            for (const [url, fname] of uniqueAssets.entries()) {
                if (fname.endsWith('.png') || fname.endsWith('.jpg') || fname.endsWith('.jpeg') || fname.endsWith('.webp')) {
                    try { await ff.deleteFile(fname); } catch (e) { }
                }
            }

            // [Optim] Immediate Cleanup: segments already deleted after concat above (Fix H3)
            // This loop is a no-op safety net in case any were re-added to tempFiles
            for (const s of segments) {
                try { await ff.deleteFile(s); } catch (e) { }
            }


            onProgress?.(70);

            // --- 2. Advanced Audio Processing ---

            const audioProcessList: AudioLikeItem[] = [];

            // A. Extract Audio from Videos (if not muted)
            for (const item of visualItems) {
                const fname = assetMap.get(item.id);
                if (fname?.endsWith('.mp4') && !(item as any).isMuted) {
                    const audName = `extracted_${sessionId}_${item.id}.m4a`;
                    registerFile(audName);

                    try {
                        const ss = (item.mediaStartOffset || 0).toFixed(3);
                        const safeDur = Math.max(0, Number(item.duration ?? 0));
                        const rate = clamp(Number(item.playbackRate ?? 1) || 1, 0.25, 4);
                        const t = (safeDur * rate).toFixed(3);

                        if (safeDur <= 0.01) {
                            console.warn('[FFmpeg] Skipping extraction for zero-duration item', item.id);
                            continue;
                        }

                        console.log(`[step] Extracting audio from video ${item.id}...`);
                        // [Fix] Put -i before -ss so FFmpeg parses MP4 container first without seeking crashes
                        await execOrThrow(ff, [
                            '-y',
                            '-i', fname,
                            '-vn',
                            '-ss', ss,
                            '-t', t,
                            '-c:a', 'aac',
                            '-b:a', '160k',
                            '-ar', '44100',
                            '-ac', '2',
                            audName
                        ], `Audio extraction for ${item.id}`);
                        console.log(`[step] Audio extraction done for ${item.id}.`);
                        audioProcessList.push({
                            ...item,
                            filename: audName,
                            trimStart: 0,
                            mediaStartOffset: 0
                        });
                    } catch (e: any) {
                        console.warn(`[FFmpeg] Video ${item.id} has no extractable audio or extraction failed:`, e?.message || e);
                    }
                }
            }

            // [Optim] Delete mp4 video assets after audio extraction (free memory)
            console.log('[step] Cleaning up video assets...');
            for (const [, fname] of assetMap.entries()) {
                if (fname.endsWith('.mp4')) {
                    try { await ff.deleteFile(fname); } catch (e) { }
                }
            }

            // B. External Audio (Voice/Music)
            let extAudCount = 0;
            for (const item of audioItems) {
                let url = item.audioUrl || (item as any).url || (typeof item.content === 'string' && (item.content.startsWith('http') || item.content.startsWith('blob') || item.content.startsWith('/')) ? item.content : null);
                if (!url) {
                    console.warn('[FFmpeg] Skipping audio item without valid url:', item.id);
                    continue;
                }
                if (url.startsWith('http://') || url.startsWith('https://')) {
                    try {
                        const parsedUrl = new URL(url);
                        if (parsedUrl.host !== window.location.host) {
                            url = `/api/asset-proxy?url=${encodeURIComponent(url)}`;
                        }
                    } catch (e) {
                        if (!url.includes(window.location.host)) {
                            url = `/api/asset-proxy?url=${encodeURIComponent(url)}`;
                        }
                    }
                }
                // [Fix] Use valid audio extension to ensure FFmpeg probes and decodes correctly
                let ext = 'mp3';
                if (url.includes('.m4a') || url.includes('.aac')) ext = 'm4a';
                else if (url.includes('.wav')) ext = 'wav';
                else if (url.includes('.ogg')) ext = 'ogg';

                const audName = `ext_aud_${sessionId}_${extAudCount++}.${ext}`;
                registerFile(audName);

                try {
                    console.log(`[step] Downloading external audio ${extAudCount - 1}...`);
                    const res = await fetch(url);
                    const blob = await res.blob();
                    await ff.writeFile(audName, await fetchFile(blob));
                    console.log(`[step] External audio ${extAudCount - 1} written.`);

                    audioProcessList.push({
                        ...item,
                        filename: audName,
                    });
                } catch (e) { console.warn("Failed to load audio", url); }
            }

            // --- 3. Final Mix & Encoding ---

            onProgress?.(80);

            const finalArgs: string[] = [];

            // Input 0: Visuals
            finalArgs.push('-i', visualOutName);

            // Inputs 1..N: Audio Files
            audioProcessList.forEach(a => {
                if (a.filename) finalArgs.push('-i', a.filename!);
            });

            const audioGraph = buildAudioFilterComplex(audioProcessList, 1); // Base index 1

            if (audioGraph) {
                finalArgs.push('-filter_complex', audioGraph.filterComplex);
                finalArgs.push('-map', '0:v');
                finalArgs.push('-map', audioGraph.outputLabel);
                // Audio Encode - use preset bitrate, sample rate 44.1kHz and stereo layout
                finalArgs.push('-c:a', 'aac', '-b:a', `${selectedPreset.audioKbps}k`, '-ar', '44100', '-ac', '2');
            } else {
                // [Fix] No audio: explicitly disable audio stream to avoid FFmpeg errors
                finalArgs.push('-map', '0:v');
                finalArgs.push('-an');
            }

            // [Optim] Mix Step: Stream Copy Video (already encoded) + Encode Audio
            // This prevents double-compression and speeds up the final step
            finalArgs.push(
                '-c:v', 'copy',              // Copy video stream as-is
                '-movflags', '+faststart'    // Enable streaming/fast start
            );

            // [Fix] Use explicit duration instead of -shortest
            // -shortest cuts to shortest stream (audio=2s), breaking video
            // -t uses our calculated timeline duration as the master
            const outName = `out_${sessionId}.mp4`;
            registerFile(outName);
            finalArgs.push('-t', timelineDuration.toFixed(3));
            finalArgs.push(outName);

            console.log('[step] Running final mux command...');
            if (onProgress) {
                await execWithProgress(ff, ['-y', ...finalArgs], 'Final mux', timelineDuration, onProgress, 80, 99);
            } else {
                await execOrThrow(ff, ['-y', ...finalArgs], 'Final mux');
            }
            console.log('[step] Final mux complete.');
            onProgress?.(100);

            // Check if output file exists before reading
            const outExists = await fileExists(ff, outName);
            if (!outExists) {
                throw new Error(
                    `FFmpeg finished but output file is missing: ${outName}\n` +
                    `Last logs:\n${tailLogs(60)}`
                );
            }

            const out = await ff.readFile(outName);
            return new Blob([out as any], { type: 'video/mp4' });

        } catch (rawErr: any) {
            let safeMsg = 'Unknown error';
            try {
                if (rawErr && typeof rawErr.message === 'string') safeMsg = rawErr.message;
                else if (typeof rawErr === 'string') safeMsg = rawErr;
                else safeMsg = String(rawErr);
            } catch (e) {
                safeMsg = 'FFmpeg render crashed, but error object could not be stringified.';
            }

            const err = rawErr instanceof Error ? rawErr : new Error(safeMsg);

            console.error("FFmpeg Render Error:", err.message);
            console.error("FFmpeg Logs:\n", tailLogs(80));

            // Reset FFmpeg instance on FS errors to prevent corruption
            if (err.message.includes('FS error')) {
                console.warn('[ffmpeg] FS error detected, resetting instance...');
                await resetFFmpeg();
            }

            throw err;
        } finally {
            // [Memory] Revoked text blobs handled by deleteFile below


            for (const f of tempFiles) {
                try { await ff.deleteFile(f); } catch (e) { }
            }
        }
    }); // End of withFFmpegLock
}
