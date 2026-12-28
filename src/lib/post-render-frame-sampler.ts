import type { CreativePlanContract } from '@/lib/creative-plan-contract';
import type { PostRenderAudioSummary, PostRenderFrameEvidence } from './post-render-quality';

export interface RenderedFrameSample extends PostRenderFrameEvidence {
  dataUri: string;
  sceneId: string | null;
}

export interface RenderedFrameBatch {
  durationSec: number;
  samples: RenderedFrameSample[];
  contactSheetDataUri: string;
  omittedSceneIds: string[];
  audioSummary?: PostRenderAudioSummary | null;
}

export interface PostRenderSamplePoint {
  timestampSec: number;
  sceneId: string | null;
  sampleRole?: PostRenderFrameEvidence['sampleRole'];
  pairId?: string;
}

const DEFAULT_MAX_SAMPLES = 12;
const MAX_FRAME_EDGE = 512;

export function computeContactSheetCellSize(
  frameWidth: number,
  frameHeight: number,
  maxEdge = MAX_FRAME_EDGE,
  labelHeight = 30
): { imageWidth: number; imageHeight: number; cellWidth: number; cellHeight: number; aspectRatio: number } {
  const safeW = Number.isFinite(frameWidth) && frameWidth > 0 ? frameWidth : 16;
  const safeH = Number.isFinite(frameHeight) && frameHeight > 0 ? frameHeight : 9;
  const aspectRatio = safeW / safeH;
  let imageWidth: number;
  let imageHeight: number;
  if (aspectRatio >= 1) {
    imageWidth = maxEdge;
    imageHeight = Math.max(64, Math.round(maxEdge / aspectRatio));
  } else {
    imageHeight = maxEdge;
    imageWidth = Math.max(64, Math.round(maxEdge * aspectRatio));
  }
  return {
    imageWidth,
    imageHeight,
    cellWidth: imageWidth,
    cellHeight: imageHeight + labelHeight,
    aspectRatio: Number(aspectRatio.toFixed(4)),
  };
}

function findUniqueSceneOwnerAtTime(
  contract: CreativePlanContract | undefined,
  timestampSec: number
): string | null {
  if (!contract?.scenes?.length) return null;
  const owners = contract.scenes.filter((candidate) =>
    candidate.timelineMapping?.items.some(
      (item) => timestampSec >= item.startSec && timestampSec <= item.startSec + item.durationSec
    )
  );
  return owners.length === 1 ? owners[0].sceneId : null;
}

export function choosePostRenderSampleTimes(
  durationSec: number,
  contract?: CreativePlanContract,
  options?: { maxSamples?: number }
): PostRenderSamplePoint[] {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1;
  const maxSamples = Math.max(4, Math.min(16, Math.floor(options?.maxSamples ?? DEFAULT_MAX_SAMPLES)));
  const selected: PostRenderSamplePoint[] = [];

  const pushUnique = (point: PostRenderSamplePoint, minGapSec = 0.08): boolean => {
    if (selected.length >= maxSamples) return false;
    const clampedTs = Number(Math.max(0, Math.min(Math.max(0, safeDur - 0.03), point.timestampSec)).toFixed(3));
    if (!Number.isFinite(clampedTs) || clampedTs < 0 || clampedTs >= safeDur) return false;
    if (selected.some((existing) => Math.abs(existing.timestampSec - clampedTs) < minGapSec)) {
      return false;
    }
    selected.push({ ...point, timestampSec: clampedTs });
    return true;
  };

  // 1. Mandatory opening frame probe (t = 0.04s) to catch black/empty opening frames
  const openingTs = Math.min(0.04, Math.max(0.01, safeDur * 0.02));
  pushUnique(
    {
      timestampSec: openingTs,
      sceneId: findUniqueSceneOwnerAtTime(contract, openingTs) || contract?.scenes?.[0]?.sceneId || null,
      sampleRole: 'opening',
    },
    0.01
  );

  const mappedSceneRanges = (contract?.scenes || [])
    .flatMap((scene) => {
      const items = scene.timelineMapping?.items || [];
      if (!items.length) return [];
      const longest = [...items].sort((a, b) => b.durationSec - a.durationSec)[0];
      const startSec = longest.startSec;
      const endSec = longest.startSec + longest.durationSec;
      const midpointSec = startSec + longest.durationSec / 2;
      const owner = findUniqueSceneOwnerAtTime(contract, midpointSec);
      return owner === scene.sceneId && Number.isFinite(midpointSec) && midpointSec >= 0 && midpointSec < safeDur
        ? [{ sceneId: scene.sceneId, startSec, endSec, durationSec: longest.durationSec, midpointSec }]
        : [];
    })
    .sort((a, b) => a.startSec - b.startSec);

  if (mappedSceneRanges.length > 0) {
    // 2. Reserve closing frame slot (duration - 0.15s) and mid-scene probes for every mapped scene
    const closingTs = Math.max(0.05, safeDur - 0.15);
    const reserveClosing = safeDur > 0.4 ? 1 : 0;
    const midpointCap = Math.max(1, maxSamples - selected.length - reserveClosing);

    for (const sc of mappedSceneRanges.slice(0, midpointCap)) {
      pushUnique(
        {
          timestampSec: sc.midpointSec,
          sceneId: sc.sceneId,
          sampleRole: 'midpoint',
        },
        0.1
      );
    }

    // 3. Closing frame probe (duration - 0.15s)
    if (reserveClosing) {
      pushUnique(
        {
          timestampSec: closingTs,
          sceneId:
            findUniqueSceneOwnerAtTime(contract, closingTs) ||
            mappedSceneRanges[mappedSceneRanges.length - 1]?.sceneId ||
            null,
          sampleRole: 'closing',
        },
        0.05
      );
    }

    // 4. Static-scene start/end pairs for scenes > 3.5s while slots remain
    for (const sc of mappedSceneRanges) {
      if (selected.length + 2 > maxSamples) break;
      if (sc.durationSec <= 3.5) continue;
      const pairId = `static_${sc.sceneId}`;
      const startProbe = sc.startSec + 0.5;
      const endProbe = sc.endSec - 0.3;
      if (endProbe - startProbe >= 1.5) {
        const addedStart = pushUnique(
          { timestampSec: startProbe, sceneId: sc.sceneId, sampleRole: 'static_start', pairId },
          0.08
        );
        if (addedStart) {
          pushUnique(
            { timestampSec: endProbe, sceneId: sc.sceneId, sampleRole: 'static_end', pairId },
            0.08
          );
        }
      }
    }

    // 5. Transition boundary pairs (cut ± 0.06s) while slots remain
    for (let i = 0; i < mappedSceneRanges.length - 1; i++) {
      if (selected.length + 2 > maxSamples) break;
      const fromSc = mappedSceneRanges[i];
      const toSc = mappedSceneRanges[i + 1];
      const cutTime = toSc.startSec;
      if (Math.abs(fromSc.endSec - cutTime) > 0.3) continue;
      const pairId = `trans_${fromSc.sceneId}_${toSc.sceneId}`;
      const beforeTs = Math.max(fromSc.startSec + 0.05, cutTime - 0.06);
      const afterTs = Math.min(toSc.endSec - 0.05, cutTime + 0.06);
      if (afterTs > beforeTs) {
        const addedBefore = pushUnique(
          { timestampSec: beforeTs, sceneId: fromSc.sceneId, sampleRole: 'transition_before', pairId },
          0.04
        );
        if (addedBefore) {
          pushUnique(
            { timestampSec: afterTs, sceneId: toSc.sceneId, sampleRole: 'transition_after', pairId },
            0.04
          );
        }
      }
    }

    return selected.sort((a, b) => a.timestampSec - b.timestampSec).slice(0, maxSamples);
  }

  // Fallback when no reliable contract mapping exists: opening + evenly spaced midpoints + closing
  const fallbackCount = Math.min(4, Math.max(1, Math.ceil(safeDur / 15)));
  for (let index = 0; index < fallbackCount; index++) {
    pushUnique(
      {
        timestampSec: Math.min(safeDur - 0.05, (safeDur * (index + 0.5)) / fallbackCount),
        sceneId: null,
        sampleRole: 'midpoint',
      },
      0.1
    );
  }
  pushUnique(
    {
      timestampSec: Math.max(0.05, safeDur - 0.15),
      sceneId: null,
      sampleRole: 'closing',
    },
    0.05
  );

  return selected.sort((a, b) => a.timestampSec - b.timestampSec).slice(0, maxSamples);
}

async function sha256(data: Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const copy = new Uint8Array(data);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer as ArrayBuffer);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  let hash = 2166136261;
  for (const byte of data) hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function waitForMediaEvent(video: HTMLVideoElement, eventName: 'loadedmetadata' | 'seeked'): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => done(new Error(`Timed out waiting for video ${eventName}.`)), 15_000);
    const onReady = () => done();
    const onError = () => done(new Error('Unable to decode the exported video.'));
    const done = (error?: Error) => {
      window.clearTimeout(timeout);
      video.removeEventListener(eventName, onReady);
      video.removeEventListener(eventName, onError);
      error ? reject(error) : resolve();
    };
    video.addEventListener(eventName, onReady, { once: true });
    video.addEventListener(eventName, onError, { once: true });
  });
}

function measureFramePixels(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): { blackPixelRatio: number; meanLuma: number } {
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const stride = 4 * 8; // deterministic 1-in-8 sample keeps browser work bounded
  let nearBlack = 0;
  let lumaSum = 0;
  let count = 0;
  for (let i = 0; i < pixels.length; i += stride) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    if (r <= 8 && g <= 8 && b <= 8) nearBlack++;
    lumaSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    count++;
  }
  return {
    blackPixelRatio: count ? nearBlack / count : 0,
    meanLuma: count ? lumaSum / count : 0,
  };
}

export async function buildContactSheet(samples: RenderedFrameSample[]): Promise<string> {
  if (!samples.length) return '';
  const labelHeight = 30;
  const decodedImages: HTMLImageElement[] = [];
  for (const sample of samples) {
    const image = new Image();
    image.src = sample.dataUri;
    await image.decode();
    decodedImages.push(image);
  }

  const refW = samples[0].width || decodedImages[0]?.naturalWidth || 16;
  const refH = samples[0].height || decodedImages[0]?.naturalHeight || 9;
  const { imageWidth, imageHeight, cellWidth, cellHeight } = computeContactSheetCellSize(
    refW,
    refH,
    MAX_FRAME_EDGE,
    labelHeight
  );

  const cols = Math.min(refW < refH ? 4 : 3, samples.length);
  const rows = Math.ceil(samples.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cols * cellWidth;
  canvas.height = rows * cellHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable for post-render review.');
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const [index, sample] of samples.entries()) {
    const image = decodedImages[index];
    const cellX = (index % cols) * cellWidth;
    const cellY = Math.floor(index / cols) * cellHeight;

    // Aspect-preserving contain draw so portrait 9:16 and landscape 16:9 never stretch
    const srcW = image.naturalWidth || sample.width || imageWidth;
    const srcH = image.naturalHeight || sample.height || imageHeight;
    const scale = Math.min(imageWidth / Math.max(1, srcW), imageHeight / Math.max(1, srcH));
    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));
    const drawX = cellX + Math.round((imageWidth - drawW) / 2);
    const drawY = cellY + Math.round((imageHeight - drawH) / 2);

    ctx.fillStyle = '#09090b';
    ctx.fillRect(cellX, cellY, imageWidth, imageHeight);
    ctx.drawImage(image, drawX, drawY, drawW, drawH);

    ctx.fillStyle = '#ffffff';
    ctx.font = '14px sans-serif';
    const roleTag = sample.sampleRole ? ` [${sample.sampleRole}]` : '';
    ctx.fillText(
      `${sample.sceneId || 'unmapped'}${roleTag} · ${sample.timestampSec.toFixed(2)}s`,
      cellX + 8,
      cellY + cellHeight - 9
    );
  }
  return canvas.toDataURL('image/jpeg', 0.78);
}

/**
 * Browser-side Web Audio probe measuring RMS, peak, last audible timestamp,
 * and trailing silence of the exported MP4/WebM Blob. Returns null safely in Node.
 */
export async function analyzeExportedAudioBlob(blob: Blob): Promise<PostRenderAudioSummary | null> {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContextClass || !blob || blob.size === 0) return null;

  const ctx = new AudioContextClass();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const durationSec = Number(decoded.duration.toFixed(3));
    const sampleRate = decoded.sampleRate || 44100;
    const ch0 = decoded.getChannelData(0);
    const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : ch0;

    let sumSquares = 0;
    let peak = 0;
    let lastAudibleIdx = -1;
    const silenceThreshold = 5.6e-4; // ~ -65 dBFS

    for (let i = 0; i < ch0.length; i++) {
      const s = 0.5 * (ch0[i] + ch1[i]);
      const absS = Math.abs(s);
      sumSquares += s * s;
      if (absS > peak) peak = absS;
      if (absS > silenceThreshold) lastAudibleIdx = i;
    }

    const rms = Math.sqrt(sumSquares / Math.max(1, ch0.length));
    const rmsDbFs = rms > 1e-7 ? Number((20 * Math.log10(rms)).toFixed(2)) : null;
    const audioEndSec =
      lastAudibleIdx >= 0 ? Number(((lastAudibleIdx + 1) / sampleRate).toFixed(3)) : 0;
    const trailingSilenceSec = Number(Math.max(0, durationSec - audioEndSec).toFixed(3));

    return {
      hasAudioStream: decoded.numberOfChannels > 0 && ch0.length > 0 && peak > 1e-6,
      durationSec,
      audioEndSec,
      trailingSilenceSec,
      rms: Number(rms.toFixed(5)),
      rmsDbFs,
      peak: Number(peak.toFixed(5)),
    };
  } catch {
    return null;
  } finally {
    try {
      await ctx.close();
    } catch {}
  }
}

export async function sampleRenderedVideo(
  blob: Blob,
  contract?: CreativePlanContract
): Promise<RenderedFrameBatch> {
  const objectUrl = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  const loaded = waitForMediaEvent(video, 'loadedmetadata');
  video.src = objectUrl;
  try {
    await loaded;
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error('Exported video has no measurable duration.');
    }
    const durationSec = video.duration;
    const times = choosePostRenderSampleTimes(durationSec, contract);
    const sampledSceneIds = new Set(
      times.map((time) => time.sceneId).filter((id): id is string => Boolean(id))
    );
    const omittedSceneIds = (contract?.scenes || [])
      .filter((scene) => scene.timelineMapping?.items.length && !sampledSceneIds.has(scene.sceneId))
      .map((scene) => scene.sceneId);
    const samples: RenderedFrameSample[] = [];
    for (const time of times) {
      const seeking = waitForMediaEvent(video, 'seeked');
      video.currentTime = time.timestampSec;
      await seeking;
      const scale = Math.min(1, MAX_FRAME_EDGE / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas is unavailable for post-render review.');
      ctx.drawImage(video, 0, 0, width, height);
      const dataUri = canvas.toDataURL('image/jpeg', 0.78);
      const bytes = Uint8Array.from(atob(dataUri.split(',')[1]), (char) => char.charCodeAt(0));
      const sha = await sha256(bytes);
      const pixelMetrics = measureFramePixels(ctx, width, height);
      samples.push({
        frameId: `frame_${sha.slice(0, 16)}`,
        timestampSec: Number(video.currentTime.toFixed(3)),
        timestampBasis: 'browser_current_time_after_seek',
        sceneId: time.sceneId,
        sampleRole: time.sampleRole,
        pairId: time.pairId,
        width,
        height,
        sha256: sha,
        blackPixelRatio: Number(pixelMetrics.blackPixelRatio.toFixed(5)),
        meanLuma: Number(pixelMetrics.meanLuma.toFixed(5)),
        dataUri,
      });
    }
    const audioSummary = await analyzeExportedAudioBlob(blob);
    return {
      durationSec,
      samples,
      contactSheetDataUri: await buildContactSheet(samples),
      omittedSceneIds,
      audioSummary,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}
