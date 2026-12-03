import type { CreativePlanContract } from '@/lib/creative-plan-contract';
import type { PostRenderFrameEvidence } from './post-render-quality';

export interface RenderedFrameSample extends PostRenderFrameEvidence {
  dataUri: string;
  sceneId: string | null;
}

export interface RenderedFrameBatch {
  durationSec: number;
  samples: RenderedFrameSample[];
  contactSheetDataUri: string;
  omittedSceneIds: string[];
}

const MAX_SAMPLES = 8;
const MAX_FRAME_EDGE = 512;

export function choosePostRenderSampleTimes(durationSec: number, contract?: CreativePlanContract): Array<{ timestampSec: number; sceneId: string | null }> {
  const mappedScenes = (contract?.scenes || []).flatMap((scene) => {
    const items = scene.timelineMapping?.items || [];
    if (!items.length) return [];
    const longest = [...items].sort((a, b) => b.durationSec - a.durationSec)[0];
    const timestampSec = longest.startSec + longest.durationSec / 2;
    const owners = (contract?.scenes || []).filter((candidate) => candidate.timelineMapping?.items.some((item) =>
      timestampSec >= item.startSec && timestampSec <= item.startSec + item.durationSec
    ));
    return owners.length === 1 && Number.isFinite(timestampSec) && timestampSec >= 0 && timestampSec < durationSec
      ? [{ timestampSec, sceneId: scene.sceneId }]
      : [];
  }).sort((a, b) => a.timestampSec - b.timestampSec);
  if (mappedScenes.length) {
    const mappedLimit = mappedScenes.length > 6 ? MAX_SAMPLES : 6;
    const selected: Array<{ timestampSec: number; sceneId: string | null }> = mappedScenes.slice(0, mappedLimit);
    if (mappedScenes.length <= 6) {
      for (const fraction of [0.25, 0.75]) {
        const timestampSec = Number((durationSec * fraction).toFixed(3));
        if (timestampSec <= 0 || timestampSec >= durationSec) continue;
        if (selected.some((entry) => Math.abs(entry.timestampSec - timestampSec) < 0.5)) continue;
        const owners = (contract?.scenes || []).filter((candidate) => candidate.timelineMapping?.items.some((item) =>
          timestampSec >= item.startSec && timestampSec <= item.startSec + item.durationSec
        ));
        selected.push({ timestampSec, sceneId: owners.length === 1 ? owners[0].sceneId : null });
      }
    }
    return selected.sort((a, b) => a.timestampSec - b.timestampSec).slice(0, MAX_SAMPLES);
  }
  const fallbackCount = Math.min(4, Math.max(1, Math.ceil(durationSec / 15)));
  return Array.from({ length: fallbackCount }, (_, index) => ({
    timestampSec: Math.min(durationSec - 0.05, durationSec * (index + 0.5) / fallbackCount),
    sceneId: null,
  }));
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
      video.removeEventListener('error', onError);
      error ? reject(error) : resolve();
    };
    video.addEventListener(eventName, onReady, { once: true });
    video.addEventListener('error', onError, { once: true });
  });
}

function calculateBlackPixelRatio(ctx: CanvasRenderingContext2D, width: number, height: number): number {
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const stride = 4 * 8; // deterministic 1-in-8 sample keeps browser work bounded
  let nearBlack = 0;
  let count = 0;
  for (let i = 0; i < pixels.length; i += stride) {
    if (pixels[i] <= 8 && pixels[i + 1] <= 8 && pixels[i + 2] <= 8) nearBlack++;
    count++;
  }
  return count ? nearBlack / count : 0;
}

async function buildContactSheet(samples: RenderedFrameSample[]): Promise<string> {
  const cols = Math.min(3, samples.length);
  const cellWidth = MAX_FRAME_EDGE;
  const cellHeight = Math.round(MAX_FRAME_EDGE * 9 / 16) + 30;
  const rows = Math.ceil(samples.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cols * cellWidth;
  canvas.height = rows * cellHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable for post-render review.');
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const [index, sample] of samples.entries()) {
    const image = new Image();
    image.src = sample.dataUri;
    await image.decode();
    const x = (index % cols) * cellWidth;
    const y = Math.floor(index / cols) * cellHeight;
    ctx.drawImage(image, x, y, cellWidth, cellHeight - 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = '16px sans-serif';
    ctx.fillText(`${sample.sceneId || 'unmapped'} · ${sample.timestampSec.toFixed(2)}s`, x + 8, y + cellHeight - 9);
  }
  return canvas.toDataURL('image/jpeg', 0.72);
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
    if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('Exported video has no measurable duration.');
    const durationSec = video.duration;
    const times = choosePostRenderSampleTimes(durationSec, contract);
    const sampledSceneIds = new Set(times.map((time) => time.sceneId).filter((id): id is string => Boolean(id)));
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
      const dataUri = canvas.toDataURL('image/jpeg', 0.75);
      const bytes = Uint8Array.from(atob(dataUri.split(',')[1]), (char) => char.charCodeAt(0));
      const sha = await sha256(bytes);
      samples.push({
        frameId: `frame_${sha.slice(0, 16)}`,
        timestampSec: Number(video.currentTime.toFixed(3)),
        timestampBasis: 'browser_current_time_after_seek',
        sceneId: time.sceneId,
        sha256: sha,
        blackPixelRatio: Number(calculateBlackPixelRatio(ctx, width, height).toFixed(5)),
        dataUri,
      });
    }
    return { durationSec, samples, contactSheetDataUri: await buildContactSheet(samples), omittedSceneIds };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}
