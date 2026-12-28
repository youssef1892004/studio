'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  Download,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  Crop,
  Film,
  ImagePlus,
  Mic,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  SlidersHorizontal,
} from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { getVideoStudioLabel } from '@/lib/voice-led-demo/feature-flag';
import { collectHandoffMediaUrls } from '@/lib/voice-led-demo/handoff';
import {
  estimatePromptFirstCost,
  promptExplicitlyRequestsFootage,
  roundPromptFirstUsd,
  type PromptFirstActualCost,
  type PromptFirstPrepareResponse,
  type PromptFirstProviderUsageEntry,
  type PromptFirstScreenshotVisionSummary,
  type PromptFirstTargetLengthSec,
  type PromptFirstTone,
  type PromptFirstVoiceCandidate,
} from '@/lib/voice-led-demo/prompt-first';
import type { ProductProfile } from '@/lib/voice-led-demo/products';
import { PromptFirstPanel } from './PromptFirstPanel';
import { uploadFileDirectToWasabi } from '@/lib/direct-upload-client';
import { resolvePlayableMediaUrl } from '@/lib/composition/webgpu-compositor';
import { SharedTextLayoutEngine, type TextLayoutOptions } from '@/lib/composition/text-layout';
import type {
  DetectedRegionBounds,
  DetectedTextBand,
  MediaCropRect,
} from '@/lib/composition/media-crop';
import { WebCodecsAcceleratedExporter } from '@/lib/composition/webcodecs-exporter';
import { DeterministicMotionGraphicsCanvasRenderer } from '@/lib/motion-graphics/canvas-renderer';
import {
  buildVoiceLedDemoProduction,
  collectDistinctCropBlocksForShot,
  isLogoOrEndCardShot,
} from '@/lib/voice-led-demo/compiler';
import { getProceduralSfxWavDataUrl } from '@/lib/voice-led-demo/procedural-sfx';
import {
  computeStructuralFingerprint,
  detectTextBandsFromRgba,
  detectTwoColumnLayoutFromRgba,
  detectUiRegionsFromRgba,
  sampleBackdropColorsFromRgba,
  type StructuralShotFingerprint,
} from '@/lib/voice-led-demo/region-detector';
import {
  buildSentenceSegmentsFromElevenLabsAlignment,
  buildWordTimedTranscriptSegments,
  estimateSttSavingsForDuration,
  resolveVoiceLedMasterSegments,
  type DemoTimingSource,
} from '@/lib/voice-led-demo/transcript-timing';
import type {
  DemoShotSourceChoice,
  DemoStockCandidateRef,
  VoiceLedDemoShotInput,
  VoiceLedDemoSlotOverride,
  VoiceLedDemoTranscriptSegment,
  VoiceLedDemoTranscriptWord,
} from '@/lib/voice-led-demo/types';

type AspectChoice = '9:16' | '16:9' | '1:1';

interface DemoProviderCallLog {
  id: string;
  step: 'stt' | 'vision' | 'sfx' | 'stock';
  provider: string;
  model: string;
  status: 'ok' | 'fallback' | 'skipped' | 'error';
  detail: string;
  tokensOrChars: string;
  costUsd: number;
}

interface RawSttSegment {
  id?: string;
  start: number;
  end: number;
  text: string;
  words?: readonly VoiceLedDemoTranscriptWord[];
}

function measureCanvasFrameFlatnessPct(
  canvas: HTMLCanvasElement
): { maxColorPct: number; uniqueBuckets: number } {
  const probeW = 108;
  const probeH = Math.max(108, Math.round((canvas.height / Math.max(1, canvas.width)) * probeW));
  const probe = document.createElement('canvas');
  probe.width = probeW;
  probe.height = probeH;
  const pctx = probe.getContext('2d');
  if (!pctx) return { maxColorPct: 0, uniqueBuckets: 99 };
  pctx.drawImage(canvas, 0, 0, probeW, probeH);
  const data = pctx.getImageData(0, 0, probeW, probeH).data;
  const buckets = new Map<number, number>();
  const total = probeW * probeH;
  for (let i = 0; i < data.length; i += 4) {
    const k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    buckets.set(k, (buckets.get(k) || 0) + 1);
  }
  let maxCount = 0;
  for (const c of buckets.values()) {
    if (c > maxCount) maxCount = c;
  }
  return {
    maxColorPct: (maxCount / Math.max(1, total)) * 100,
    uniqueBuckets: buckets.size,
  };
}

/**
 * Counts exact MPEG Layer III frame durations directly from raw MP3 bytes so MP3 priming/encoder
 * delays stripped by WebAudio decodeAudioData never truncate the exported master container duration.
 */
function estimateMp3ContainerDurationSec(buffer: ArrayBuffer): number {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 10) return 0;
  let offset = 0;
  // Skip ID3v2 tag if present
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const tagSize =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);
    offset = 10 + tagSize;
  }

  const bitratesV1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const bitratesV2L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
  const sampleRatesV1 = [44100, 48000, 32000, 0];
  const sampleRatesV2 = [22050, 24000, 16000, 0];
  const sampleRatesV25 = [11025, 12000, 8000, 0];

  let totalSec = 0;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) {
      offset++;
      continue;
    }
    const b1 = bytes[offset + 1];
    const b2 = bytes[offset + 2];
    const versionBits = (b1 >> 3) & 0x03; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layerBits = (b1 >> 1) & 0x03;   // 1 = Layer III
    const brIdx = (b2 >> 4) & 0x0f;
    const srIdx = (b2 >> 2) & 0x03;
    const padBit = (b2 >> 1) & 0x01;

    if (versionBits === 1 || layerBits !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) {
      offset++;
      continue;
    }
    const isV1 = versionBits === 3;
    const sr = isV1
      ? sampleRatesV1[srIdx]
      : versionBits === 2
        ? sampleRatesV2[srIdx]
        : sampleRatesV25[srIdx];
    const brKbps = isV1 ? bitratesV1L3[brIdx] : bitratesV2L3[brIdx];
    if (!sr || !brKbps) {
      offset++;
      continue;
    }
    const samplesPerFrame = isV1 ? 1152 : 576;
    const frameLen = Math.floor(((samplesPerFrame / 8) * (brKbps * 1000)) / sr) + padBit;
    if (frameLen < 24 || offset + frameLen > bytes.length + 4) {
      offset++;
      continue;
    }
    totalSec += samplesPerFrame / sr;
    offset += frameLen;
  }
  return totalSec;
}

async function decodeAudioDurationFromFile(file: File, blobUrl: string): Promise<number> {
  const htmlElDur = await new Promise<number>((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => resolve(0);
    audio.src = blobUrl;
  });
  const buf = await file.arrayBuffer();
  const mp3ContainerDur =
    file.name.toLowerCase().endsWith('.mp3') || file.type === 'audio/mpeg'
      ? estimateMp3ContainerDurationSec(buf)
      : 0;
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  try {
    const decoded = await ctx.decodeAudioData(buf.slice(0));
    const exact = Math.max(mp3ContainerDur, htmlElDur, decoded.duration);
    return Number(Math.max(0.5, exact).toFixed(3));
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function analyzeImageFileOffline(file: File): Promise<{
  imageUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  backdropColor: string;
  backdropAccentColor: string;
  backdropSecondaryColor?: string;
  detectedRegions: DetectedRegionBounds[];
  detectedTextBands: DetectedTextBand[];
  supportsColumnSplit: boolean;
  structuralFingerprint?: StructuralShotFingerprint;
  suggestedFocusRegion: MediaCropRect;
  previewDataUri?: string;
}> {
  const imageUrl = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Failed to decode image: ${file.name}`));
    el.src = imageUrl;
  });

  const naturalWidth = img.naturalWidth || 1280;
  const naturalHeight = img.naturalHeight || 720;

  const sampleW = Math.min(720, naturalWidth);
  const sampleH = Math.max(1, Math.round((naturalHeight / naturalWidth) * sampleW));
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      imageUrl,
      naturalWidth,
      naturalHeight,
      backdropColor: '#0B1324',
      backdropAccentColor: '#0EA5E9',
      detectedRegions: [],
      detectedTextBands: [],
      supportsColumnSplit: false,
      suggestedFocusRegion: { x: 4, y: 4, width: 92, height: 92 },
    };
  }
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const imageData = ctx.getImageData(0, 0, sampleW, sampleH);
  const backdrop = sampleBackdropColorsFromRgba(imageData.data, sampleW, sampleH);
  const detected = detectUiRegionsFromRgba(imageData.data, sampleW, sampleH);
  const rawBands = detectTextBandsFromRgba(imageData.data, sampleW, sampleH);
  const scaleY = naturalHeight / sampleH;
  const scaleX = naturalWidth / sampleW;
  const detectedTextBands: DetectedTextBand[] = rawBands.map((b) => ({
    ...b,
    srcPixelHeight: Math.round(b.srcPixelHeight * scaleY),
    srcPixelWidth: Math.round(b.srcPixelWidth * scaleX),
  }));
  const structuralFingerprint = computeStructuralFingerprint(imageData.data, sampleW, sampleH);
  const supportsColumnSplit = detectTwoColumnLayoutFromRgba(imageData.data, sampleW, sampleH);

  return {
    imageUrl,
    naturalWidth,
    naturalHeight,
    backdropColor: backdrop.backdropColor,
    backdropAccentColor: backdrop.backdropAccentColor,
    backdropSecondaryColor: backdrop.backdropSecondaryColor,
    detectedRegions: detected.regions,
    detectedTextBands,
    supportsColumnSplit,
    structuralFingerprint,
    suggestedFocusRegion: detected.suggestedFocusRegion,
    previewDataUri: canvas.toDataURL('image/png'),
  };
}

export const VoiceLedDemoWorkspace: React.FC<{ initialAuthenticated?: boolean }> = ({
  initialAuthenticated = false,
}) => {
  const router = useRouter();
  const { locale } = useLanguage();
  const uiLocale = locale === 'ar' ? 'ar' : 'en';
  const [title, setTitle] = useState('Voice-Led Product Demo');
  const [aspectRatio, setAspectRatio] = useState<AspectChoice>('9:16');
  const [audioFile, setAudioFile] = useState<{
    file?: File;
    url: string;
    name: string;
    durationSec: number;
  } | null>(null);
  const [scriptText, setScriptText] = useState('');
  const [rawSttSegments, setRawSttSegments] = useState<RawSttSegment[] | null>(null);
  const [timingSource, setTimingSource] = useState<DemoTimingSource>('none');
  const [sttCallsCount, setSttCallsCount] = useState<number>(0);
  const [sttSavingsInfo, setSttSavingsInfo] = useState<{
    savedSttLatencyMs: number;
    savedSttCostUsd: number;
    savedSttCredits: number;
  } | null>(null);
  const [sttStatus, setSttStatus] = useState<string>(
    initialAuthenticated ? 'Ready for automatic /api/transcript STT on upload' : 'Offline/signed-out mode (enter narration script or sign in for /api/transcript STT)'
  );
  const [sfxAsset, setSfxAsset] = useState<{ url: string; name: string } | null>(null);
  const [sfxStatus, setSfxStatus] = useState<string>('Auto Procedural CC0 SFX Ready (SFXMint when available)');
  const [sfxLevel, setSfxLevel] = useState<number>(0.22);
  const [sfxMuted, setSfxMuted] = useState<boolean>(false);
  const [allowStockFill, setAllowStockFill] = useState<boolean>(false);
  const [slotOverrides, setSlotOverrides] = useState<Record<number, VoiceLedDemoSlotOverride>>({});
  const [stockPoolBySegment, setStockPoolBySegment] = useState<
    Record<number, { video?: DemoStockCandidateRef; image?: DemoStockCandidateRef }>
  >({});
  const [stockSearchStatus, setStockSearchStatus] = useState<string>('Idle');
  const [providerLogs, setProviderLogs] = useState<DemoProviderCallLog[]>([]);
  const [shots, setShots] = useState<VoiceLedDemoShotInput[]>([]);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStage, setExportStage] = useState('Ready');
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedMp4Url, setExportedMp4Url] = useState<string | null>(null);
  const [exportedFileSize, setExportedFileSize] = useState<number>(0);
  const [isOpeningInStudio, setIsOpeningInStudio] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);

  // Prompt-First mode state (Advanced form remains accessible behind toggle)
  const [workspaceMode, setWorkspaceMode] = useState<'prompt_first' | 'advanced'>('prompt_first');
  const [pfBrief, setPfBrief] = useState('');
  const [pfTargetLengthSec, setPfTargetLengthSec] = useState<PromptFirstTargetLengthSec>(30);
  const [pfStage, setPfStage] = useState<'idle' | 'preparing' | 'prepared' | 'building' | 'built'>('idle');
  const [pfError, setPfError] = useState<string | null>(null);
  const [pfParseWarning, setPfParseWarning] = useState('');
  const [pfUnsupportedNotice, setPfUnsupportedNotice] = useState('');
  const [pfDetectedLanguage, setPfDetectedLanguage] = useState<'ar' | 'en'>('ar');
  const [pfDetectedTone, setPfDetectedTone] = useState<PromptFirstTone>('tech_saas');
  const [pfProductProfile, setPfProductProfile] = useState<ProductProfile | null>(null);
  const [pfVisionSummaries, setPfVisionSummaries] = useState<PromptFirstScreenshotVisionSummary[]>([]);
  const [pfSuggestedVoices, setPfSuggestedVoices] = useState<PromptFirstVoiceCandidate[]>([]);
  const [pfAllArabicVoices, setPfAllArabicVoices] = useState<PromptFirstVoiceCandidate[]>([]);
  const [pfSelectedVoiceId, setPfSelectedVoiceId] = useState<string>('');
  const [pfCustomAudio, setPfCustomAudio] = useState<{
    file: File;
    name: string;
    durationSec: number;
    url: string;
  } | null>(null);
  const [pfActualCost, setPfActualCost] = useState<PromptFirstActualCost>({
    visionUsd: 0,
    scriptLlmUsd: 0,
    ttsUsd: 0,
    stockVisionUsd: 0,
    sfxUsd: 0,
    totalUsd: 0,
    entries: [],
  });

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sfxFetchedRef = useRef<boolean>(false);
  const stockFetchedKeyRef = useRef<string>('');
  const previewVideoCacheRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const shotPreviewDataUriRef = useRef<Map<string, string>>(new Map());

  const getClientAuthHeaders = (): Record<string, string> => {
    const token =
      typeof window !== 'undefined' ? window.localStorage?.getItem('token') : null;
    return token && token !== 'undefined' && token !== 'null'
      ? { Authorization: `Bearer ${token}` }
      : {};
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const modeParam = new URLSearchParams(window.location.search).get('mode');
      if (modeParam === 'advanced') {
        setWorkspaceMode('advanced');
      }
    }
  }, []);

  useEffect(() => {
    const win = window as unknown as {
      __MUEJAM_DEMO_SFX__?: { url?: string; name?: string; status?: string };
      __MUEJAM_DEMO_STOCK_RESULTS__?: Record<
        number,
        { video?: DemoStockCandidateRef; image?: DemoStockCandidateRef }
      >;
    };
    const preSfx = win.__MUEJAM_DEMO_SFX__;
    if (preSfx && !sfxFetchedRef.current) {
      sfxFetchedRef.current = true;
      if (preSfx.url) {
        if (preSfx.url.startsWith('blob:') || preSfx.url.startsWith('data:')) {
          setSfxAsset({ url: preSfx.url, name: preSfx.name || 'SFXMint Transition' });
        } else {
          void cacheRemoteSfxAsBlobUrl(preSfx.url).then((blobUrl) => {
            if (blobUrl) {
              setSfxAsset({ url: blobUrl, name: preSfx.name || 'SFXMint Transition' });
            }
          });
        }
      }
      if (preSfx.status) {
        setSfxStatus(preSfx.status);
      }
    }
    if (win.__MUEJAM_DEMO_STOCK_RESULTS__) {
      setStockPoolBySegment(win.__MUEJAM_DEMO_STOCK_RESULTS__);
      setStockSearchStatus('Loaded seeded Pixabay stock candidates');
    }
  }, []);

  const derivedSegments = useMemo<VoiceLedDemoTranscriptSegment[]>(() => {
    if (!audioFile) return [];
    if (rawSttSegments && rawSttSegments.length > 0) {
      return buildWordTimedTranscriptSegments(
        rawSttSegments,
        audioFile.durationSec,
        Math.max(1, shots.length)
      );
    }
    return resolveVoiceLedMasterSegments({
      audioDurationSec: audioFile.durationSec,
      scriptText,
      shotCount: Math.max(1, shots.length),
    });
  }, [audioFile, rawSttSegments, scriptText, shots.length]);

  const production = useMemo(() => {
    if (!audioFile) {
      return null;
    }
    try {
      return buildVoiceLedDemoProduction({
        title,
        briefText: workspaceMode === 'prompt_first' ? pfBrief : undefined,
        aspectRatio,
        audioUrl: audioFile.url,
        audioDurationSec: audioFile.durationSec,
        targetDurationSec:
          workspaceMode === 'prompt_first' && !pfCustomAudio && audioFile.durationSec > pfTargetLengthSec
            ? pfTargetLengthSec
            : undefined,
        timingSource:
          timingSource !== 'none'
            ? timingSource
            : rawSttSegments?.length
              ? 'api_transcript'
              : 'script_fallback',
        productProfile: pfProductProfile || undefined,
        scriptText,
        transcriptSegments: derivedSegments,
        allowStockFill,
        explicitFootageRequested:
          workspaceMode === 'prompt_first'
            ? promptExplicitlyRequestsFootage(pfBrief)
            : allowStockFill,
        slotOverrides,
        stockPoolBySegment,
        sfxAudioUrl: sfxAsset?.url,
        sfxName: sfxAsset?.name,
        sfxLevel,
        sfxMuted,
        shots,
      });
    } catch {
      return null;
    }
  }, [
    title,
    aspectRatio,
    audioFile,
    pfTargetLengthSec,
    workspaceMode,
    pfBrief,
    timingSource,
    pfProductProfile,
    rawSttSegments,
    scriptText,
    derivedSegments,
    allowStockFill,
    slotOverrides,
    stockPoolBySegment,
    sfxAsset,
    sfxLevel,
    sfxMuted,
    shots,
  ]);

  const selectedShot = useMemo(
    () => shots.find((s) => s.id === selectedShotId) || shots[0] || null,
    [shots, selectedShotId]
  );

  const appendProviderLog = (entry: Omit<DemoProviderCallLog, 'id'>) => {
    setProviderLogs((prev) => [
      ...prev,
      { ...entry, id: `${entry.step}_${prev.length + 1}_${Date.now()}` },
    ]);
  };

  const cacheRemoteSfxAsBlobUrl = async (rawUrl: string): Promise<string | null> => {
    try {
      const proxied = resolvePlayableMediaUrl(rawUrl);
      const res = await fetch(proxied);
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('json') || ct.includes('html')) return null;
      const blob = await res.blob();
      if (blob.size < 256) return null;
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  };

  const distinctBlockOptions = useMemo(() => {
    if (!shots[0]) return [];
    const dims = production?.canonicalComposition
      ? { width: production.canonicalComposition.width, height: production.canonicalComposition.height }
      : { width: 1080, height: 1920 };
    return collectDistinctCropBlocksForShot(shots[0], dims.width, dims.height);
  }, [shots, production?.canonicalComposition]);

  // Render active timestamp into the official Canvas renderer (supports stock video layers + motion scenes + subtitles)
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !production) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const doc = production.masterDocument;
    canvas.width = doc.width;
    canvas.height = doc.height;

    const comp = production.canonicalComposition;
    const fps = comp.fps || 30;
    const activeFrame = Math.floor(currentTime * fps);
    const activeVideoLayer = comp.layers.find(
      (l) =>
        !l.hidden &&
        l.type === 'video' &&
        Boolean(l.source?.url) &&
        activeFrame >= l.startFrame &&
        activeFrame < l.endFrame
    );
    const subtitleLayers = comp.layers.filter(
      (l) => !l.hidden && l.type === 'subtitle' && l.textData
    );

    const drawSubtitles = async () => {
      for (const layer of subtitleLayers) {
        const endF = layer.startFrame + layer.durationFrames;
        if (activeFrame < layer.startFrame || activeFrame >= endF || !layer.textData) continue;
        const tf = layer.transform || {
          x: doc.width / 2,
          y: doc.height * 0.82,
          width: doc.width * 0.88,
          height: 220,
          anchorX: 0.5,
          anchorY: 0.5,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          opacity: 1,
        };
        const td = layer.textData;
        const opts: TextLayoutOptions = {
          content: td.content,
          isSubtitle: true,
          fontFamily: td.fontFamily || 'Cairo, sans-serif',
          fontSize: td.fontSize || 81,
          fontWeight: td.fontWeight || 800,
          fontStyle: td.fontStyle || 'normal',
          lineHeightMultiplier: td.lineHeight || 1.25,
          letterSpacing: td.letterSpacing || 0,
          direction: td.direction,
          containerWidth: tf.width,
          containerHeight: tf.height,
          backgroundColor: td.backgroundColor,
          backgroundOpacity: td.backgroundOpacity,
          color: td.color || '#FFFFFF',
          textShadow: td.textShadow,
          textStroke: td.textStroke,
          captionTemplate: td.captionTemplate,
          templateConfig: td.templateConfig,
          borderRadius: td.borderRadius,
          localTimeSeconds: Math.max(0, currentTime - layer.startFrame / fps),
          clipDuration: layer.durationFrames / fps,
          clipStartSeconds: layer.startFrame / fps,
          words: td.words,
          emphasis: td.emphasis,
        };
        const layout = await SharedTextLayoutEngine.computeLayout(opts, ctx);
        ctx.save();
        ctx.translate(tf.x, tf.y);
        SharedTextLayoutEngine.renderToContext(ctx, layout, opts);
        ctx.restore();
      }
    };

    const draw = async () => {
      ctx.clearRect(0, 0, doc.width, doc.height);

      if (activeVideoLayer?.source?.url) {
        ctx.fillStyle = '#08101E';
        ctx.fillRect(0, 0, doc.width, doc.height);
        const playable = resolvePlayableMediaUrl(activeVideoLayer.source.url);
        let vidEl = previewVideoCacheRef.current.get(playable);
        if (!vidEl) {
          vidEl = document.createElement('video');
          vidEl.crossOrigin = 'anonymous';
          vidEl.muted = true;
          vidEl.playsInline = true;
          vidEl.preload = 'auto';
          vidEl.src = playable;
          previewVideoCacheRef.current.set(playable, vidEl);
          vidEl.onloadeddata = () => {
            void draw();
          };
        }
        const sourceDur = Math.max(0.5, activeVideoLayer.durationFrames / fps);
        const localSec = Math.max(0, (activeFrame - activeVideoLayer.startFrame) / fps) % Math.min(5.8, sourceDur);
        if (Math.abs(vidEl.currentTime - localSec) > 0.08 && vidEl.readyState >= 1) {
          try {
            vidEl.currentTime = localSec;
          } catch {}
        }
        if (vidEl.readyState >= 2 && vidEl.videoWidth > 0 && vidEl.videoHeight > 0) {
          const vw = vidEl.videoWidth;
          const vh = vidEl.videoHeight;
          const vAspect = vw / vh;
          const dAspect = doc.width / doc.height;
          let sx = 0, sy = 0, sw = vw, sh = vh;
          if (vAspect > dAspect) {
            sw = vh * dAspect;
            sx = (vw - sw) / 2;
          } else {
            sh = vw / dAspect;
            sy = (vh - sh) / 2;
          }
          ctx.drawImage(vidEl, sx, sy, sw, sh, 0, 0, doc.width, doc.height);
        }
      } else {
        DeterministicMotionGraphicsCanvasRenderer.renderScene(
          ctx,
          doc,
          currentTime,
          doc.width,
          doc.height
        );
      }

      await drawSubtitles();
    };

    const cleanup = DeterministicMotionGraphicsCanvasRenderer.preloadSceneImages(doc, () => {
      void draw();
    });
    void draw();
    return cleanup;
  }, [production, currentTime]);

  const fetchPixabayStockForSegments = async (
    segs: readonly VoiceLedDemoTranscriptSegment[]
  ): Promise<{ count: number; costUsd: number; detail: string; model: string; tokensLabel: string }> => {
    if (segs.length === 0) {
      return { count: 0, costUsd: 0, detail: '0 segments', model: 'pixabay-v1', tokensLabel: '0 tok' };
    }
    const winStock = (
      window as unknown as { __MUEJAM_DEMO_STOCK_RESULTS__?: Record<number, any> }
    ).__MUEJAM_DEMO_STOCK_RESULTS__;
    if (winStock && Object.keys(winStock).length > 0) {
      setStockPoolBySegment(winStock);
      const count = Object.values(winStock).filter((v: any) => Boolean(v?.video || v?.image)).length;
      return {
        count,
        costUsd: 0,
        detail: `${count}/${segs.length} pre-seeded stock candidates`,
        model: 'pixabay-seeded',
        tokensLabel: '0 tok',
      };
    }

    setStockSearchStatus('Searching free-license Pixabay stock + running Vision safety filter...');
    try {
      const hasEndCardAsset = shots.some((s) => isLogoOrEndCardShot(s));
      const payloadSegments = segs
        .map((s, idx) => ({
          index: idx,
          text: s.text,
          role:
            idx === 0 && segs.length >= 3
              ? ('opener' as const)
              : idx === segs.length - 1 && segs.length >= 3
                ? ('end_card' as const)
                : ('demo' as const),
          targetDuration: Math.max(0.8, s.endSec - s.startSec),
        }))
        .filter((s) => {
          // Rule 5: For 30s-class videos, request stock ONLY for opener & end_card (max 2 shots; skip end_card if logo uploaded!)
          if (segs.length >= 3) {
            if (s.role === 'opener') return true;
            if (s.role === 'end_card') return !hasEndCardAsset;
            return false;
          }
          return true;
        });

      if (payloadSegments.length === 0) {
        setStockSearchStatus('Skipped stock search (all slots covered by product/logo assets)');
        return { count: 0, costUsd: 0, detail: '0 stock slots needed', model: 'none', tokensLabel: '0 tok' };
      }

      const res = await fetch('/api/demo/stock-media', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientAuthHeaders(),
        },
        body: JSON.stringify({
          segments: payloadSegments,
          aspectRatio,
          verifyWithVision: true,
          capToOpenerAndEndCard: true,
          transcodeOnIngest: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      const map = data.stockBySegment || {};
      setStockPoolBySegment(map);
      const count = Object.values(map).filter((v: any) => Boolean(v?.video || v?.image)).length;
      const costUsd = Number(data.usage?.costUsd || 0);
      const model = String(data.usage?.model || 'google/gemma-4-31B-it');
      const tokensLabel = `${data.usage?.promptTokens ?? 0} in / ${data.usage?.completionTokens ?? 0} out (${data.usage?.visionCalls ?? 0} vision safety calls)`;
      setStockSearchStatus(`Pixabay stock ready (${count}/${segs.length} sentence slots matched & safety screened)`);
      appendProviderLog({
        step: 'stock',
        provider: data.usage?.provider || 'pixabay+deepinfra',
        model,
        status: 'ok',
        detail: `${count}/${segs.length} safe Pixabay candidates`,
        tokensOrChars: tokensLabel,
        costUsd,
      });
      return { count, costUsd, detail: `${count}/${segs.length} safe Pixabay candidates`, model, tokensLabel };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setStockSearchStatus(`Stock search unavailable (${msg})`);
      appendProviderLog({
        step: 'stock',
        provider: 'pixabay (/api/demo/stock-media)',
        model: 'pixabay-v1',
        status: 'fallback',
        detail: msg,
        tokensOrChars: '0 tok',
        costUsd: 0,
      });
      return { count: 0, costUsd: 0, detail: msg, model: 'pixabay-v1', tokensLabel: '0 tok' };
    }
  };

  useEffect(() => {
    if (workspaceMode === 'prompt_first') return;
    if (!initialAuthenticated || !allowStockFill || !audioFile || derivedSegments.length === 0) {
      return;
    }
    const winStock = (
      window as unknown as { __MUEJAM_DEMO_STOCK_RESULTS__?: Record<number, any> }
    ).__MUEJAM_DEMO_STOCK_RESULTS__;
    if (winStock && Object.keys(winStock).length > 0) return;

    const key = `${aspectRatio}::${derivedSegments.map((s) => s.text).join('|')}`;
    if (!key || stockFetchedKeyRef.current === key) return;
    const timer = setTimeout(() => {
      stockFetchedKeyRef.current = key;
      void fetchPixabayStockForSegments(derivedSegments);
    }, 900);
    return () => clearTimeout(timer);
  }, [workspaceMode, initialAuthenticated, allowStockFill, audioFile, derivedSegments, aspectRatio]);

  useEffect(() => {
    if (!isPlaying || !audioRef.current) return;
    let raf = 0;
    const step = () => {
      const a = audioRef.current;
      if (a && !a.paused) {
        setCurrentTime(a.currentTime);
        raf = requestAnimationFrame(step);
      } else {
        setIsPlaying(false);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  const runSttForAudio = async (
    file: File,
    durationSec: number
  ): Promise<RawSttSegment[] | null> => {
    setSttStatus('Uploading audio to storage & calling /api/transcript (single run)...');
    try {
      const uploaded = await uploadFileDirectToWasabi({
        file,
        projectId: 'temp',
        role: 'voiceover',
      });
      const uploadSessionId = uploaded.uploadSessionId;
      if (!uploadSessionId) {
        throw new Error('Direct upload completed without uploadSessionId for /api/transcript.');
      }

      const res = await fetch('/api/transcript', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientAuthHeaders(),
        },
        body: JSON.stringify({
          uploadSessionId,
          provider: 'runpod',
          duration: durationSec,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data?.segments)) {
        throw new Error(data?.message || data?.detail || data?.error || `/api/transcript HTTP ${res.status}`);
      }

      const segs = data.segments as RawSttSegment[];
      const wordCount = segs.reduce(
        (acc, s) => acc + (Array.isArray(s.words) ? s.words.length : 0),
        0
      );
      setRawSttSegments(segs);
      setTimingSource('api_transcript');
      setSttCallsCount((prev) => prev + 1);
      setSttSavingsInfo(null);
      setSttStatus(`STT complete: ${segs.length} segments, ${wordCount} timed words via /api/transcript`);
      appendProviderLog({
        step: 'stt',
        provider: 'runpod (/api/transcript)',
        model: 'large-v3-turbo',
        status: 'ok',
        detail: `${segs.length} segments, ${wordCount} word timestamps (${durationSec.toFixed(2)}s)`,
        tokensOrChars: `${String(data.transcript || '').length} chars / ${wordCount} words`,
        costUsd: 0,
      });
      return segs;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setSttStatus(`STT unavailable (${msg})`);
      appendProviderLog({
        step: 'stt',
        provider: 'runpod (/api/transcript)',
        model: 'large-v3-turbo',
        status: 'error',
        detail: msg,
        tokensOrChars: '0 chars',
        costUsd: 0,
      });
      return null;
    }
  };

  const fetchTransitionSfxOnce = async () => {
    if (sfxFetchedRef.current) return;
    sfxFetchedRef.current = true;
    setSfxStatus('Fetching transition SFX via /api/ai/editing/search-sfx...');
    try {
      const res = await fetch('/api/ai/editing/search-sfx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intent: 'clean subtle ui whoosh transition',
          query: {
            queries: ['subtle whoosh transition'],
            targetDuration: 0.6,
            format: 'mp3',
            limit: 3,
          },
          maxCandidates: 3,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const cand = Array.isArray(data?.candidates) ? data.candidates[0] : undefined;
      if (res.ok && cand && (cand.previewUrl || cand.downloadUrl)) {
        const remoteSfxUrl = String(cand.previewUrl || cand.downloadUrl);
        const sfxName = String(cand.title || 'SFXMint Transition');
        const blobUrl = await cacheRemoteSfxAsBlobUrl(remoteSfxUrl);
        if (blobUrl) {
          setSfxAsset({ url: blobUrl, name: sfxName });
          setSfxStatus(`SFX ready: ${sfxName} (SFXMint CC0, cached once)`);
        } else {
          setSfxAsset({ url: getProceduralSfxWavDataUrl('whoosh'), name: 'Procedural CC0 Whoosh' });
          setSfxStatus(`SFXMint proxy unavailable/429 — using Procedural CC0 SFX`);
        }
        appendProviderLog({
          step: 'sfx',
          provider: 'sfxmint (/api/ai/editing/search-sfx)',
          model: 'sfxmint-v1',
          status: blobUrl ? 'ok' : 'fallback',
          detail: blobUrl ? sfxName : `${sfxName} (download rate-limited -> procedural CC0)`,
          tokensOrChars: `1 query (${data.candidates.length} candidates)`,
          costUsd: 0,
        });
      } else {
        const msg = data?.error || (res.ok ? 'No SFXMint candidates returned' : `HTTP ${res.status}`);
        setSfxStatus(`Procedural CC0 SFX active (SFXMint skipped: ${msg})`);
        appendProviderLog({
          step: 'sfx',
          provider: 'sfxmint (/api/ai/editing/search-sfx)',
          model: 'sfxmint-v1',
          status: 'fallback',
          detail: msg,
          tokensOrChars: '1 query',
          costUsd: 0,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setSfxStatus(`SFX unavailable (${msg})`);
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const durationSec = await decodeAudioDurationFromFile(file, url);
    setAudioFile({ file, url, name: file.name, durationSec });
    setRawSttSegments(null);
    setCurrentTime(0);
    setExportedMp4Url(null);
    if (initialAuthenticated && !scriptText.trim()) {
      await runSttForAudio(file, durationSec);
    }
  };

  const handleScreenshotsUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const loaded: VoiceLedDemoShotInput[] = [];
    for (let i = 0; i < files.length; i++) {
      const meta = await analyzeImageFileOffline(files[i]);
      const id = `shot_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`;
      if (meta.previewDataUri) {
        shotPreviewDataUriRef.current.set(id, meta.previewDataUri);
      }
      let regionSource: 'vision' | 'deterministic' = 'deterministic';
      let visionReason = initialAuthenticated
        ? 'Vision returned no regions; using deterministic detector'
        : 'Deterministic detector (unauthenticated session)';
      let visionModel: string | undefined = undefined;
      let chosenRegions: DetectedRegionBounds[] = meta.detectedRegions;
      let chosenFocus: MediaCropRect = meta.suggestedFocusRegion;
      let detectedRole: string | undefined = undefined;
      let canonicalRole: string | undefined = undefined;
      let isLogoCandidate: boolean | undefined = undefined;
      let isEndCardAsset: boolean | undefined = undefined;

      const preSuppliedVision = (
        window as unknown as {
          __MUEJAM_DEMO_VISION_RESULTS__?: Record<string, any>;
        }
      ).__MUEJAM_DEMO_VISION_RESULTS__?.[files[i].name];

      if (preSuppliedVision) {
        const va = preSuppliedVision.analysis || preSuppliedVision;
        const vRegions: DetectedRegionBounds[] = Array.isArray(va?.regions)
          ? va.regions.map((r: any) => ({
              label: String(r.label || 'Vision Region'),
              kind: String(r.kind || 'ui_panel'),
              x: Number(r.x) || 0,
              y: Number(r.y) || 0,
              width: Number(r.width) || 50,
              height: Number(r.height) || 50,
              text: typeof r.text === 'string' ? r.text : undefined,
            }))
          : [];
        const vFocus: MediaCropRect | undefined =
          va?.suggestedFocusRegion ||
          va?.primaryRegion ||
          (vRegions[0]
            ? {
                x: vRegions[0].x,
                y: vRegions[0].y,
                width: vRegions[0].width,
                height: vRegions[0].height,
              }
            : undefined);
        if (vRegions.length > 0 || vFocus) {
          regionSource = 'vision';
          visionModel = preSuppliedVision.usage?.model || va?.modelUsed || 'google/gemma-4-31B-it';
          visionReason = `DeepInfra Vision (${visionModel})`;
          if (vRegions.length > 0) chosenRegions = vRegions;
          if (vFocus) chosenFocus = vFocus;
        }
        if (preSuppliedVision.usage) {
          appendProviderLog({
            step: 'vision',
            provider: 'deepinfra (DeepInfraVisionProvider)',
            model: visionModel || 'google/gemma-4-31B-it',
            status: regionSource === 'vision' ? 'ok' : 'fallback',
            detail: `${files[i].name}: ${vRegions.length} region(s)`,
            tokensOrChars: `${preSuppliedVision.usage.promptTokens ?? 0} in / ${preSuppliedVision.usage.completionTokens ?? 0} out (${preSuppliedVision.usage.totalTokens ?? 0} tok)`,
            costUsd: Number(preSuppliedVision.usage.costUsd || 0),
          });
        }
      } else if (initialAuthenticated) {
        try {
          const vRes = await fetch('/api/ai/director/analyze-asset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              assetId: id,
              assetName: files[i].name,
              imageData: meta.previewDataUri,
              userRole: 'ui_screenshot',
              aspectRatio,
            }),
          });
          const vJson = await vRes.json().catch(() => ({}));
          if (!vRes.ok || !vJson?.success) {
            throw new Error(vJson?.error || `HTTP ${vRes.status}`);
          }
          const va = vJson.analysis || vJson.assetVisionAnalysis;
          const vRegions: DetectedRegionBounds[] = Array.isArray(va?.regions)
            ? va.regions.map((r: any) => ({
                label: String(r.label || 'Vision Region'),
                kind: String(r.kind || 'ui_panel'),
                x: Number(r.x) || 0,
                y: Number(r.y) || 0,
                width: Number(r.width) || 50,
                height: Number(r.height) || 50,
                text: typeof r.text === 'string' ? r.text : undefined,
              }))
            : [];
          const vFocus: MediaCropRect | undefined =
            va?.suggestedFocusRegion ||
            va?.primaryRegion ||
            (vRegions[0]
              ? {
                  x: vRegions[0].x,
                  y: vRegions[0].y,
                  width: vRegions[0].width,
                  height: vRegions[0].height,
                }
              : undefined);
          if (vRegions.length > 0 || vFocus) {
            regionSource = 'vision';
            visionModel = vJson.usage?.model || va?.modelUsed || 'google/gemma-4-31B-it';
            visionReason = `DeepInfra Vision (${visionModel})`;
            if (vRegions.length > 0) chosenRegions = vRegions;
            if (vFocus) chosenFocus = vFocus;
          } else {
            visionReason = 'Vision returned empty regions; fell back to deterministic detector';
          }
          detectedRole = va?.detectedRole;
          canonicalRole = va?.canonicalRole;
          isLogoCandidate =
            typeof va?.isLogoCandidate === 'boolean'
              ? va.isLogoCandidate
              : va?.canonicalRole === 'logo' || va?.detectedRole === 'logo';
          isEndCardAsset = Boolean(isLogoCandidate);
          appendProviderLog({
            step: 'vision',
            provider: 'deepinfra (/api/ai/director/analyze-asset)',
            model: vJson.usage?.model || va?.modelUsed || 'google/gemma-4-31B-it',
            status: regionSource === 'vision' ? 'ok' : 'fallback',
            detail: `${files[i].name}: ${vRegions.length} region(s)`,
            tokensOrChars: `${vJson.usage?.promptTokens ?? 0} in / ${vJson.usage?.completionTokens ?? 0} out (${vJson.usage?.totalTokens ?? 0} tok)`,
            costUsd: Number(vJson.usage?.costUsd || 0),
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          visionReason = `DeepInfra Vision failed (${msg}); fell back to deterministic detector`;
          appendProviderLog({
            step: 'vision',
            provider: 'deepinfra (/api/ai/director/analyze-asset)',
            model: 'google/gemma-4-31B-it',
            status: 'fallback',
            detail: `${files[i].name}: ${msg}`,
            tokensOrChars: '0 tok',
            costUsd: 0,
          });
        }
      }

      loaded.push({
        id,
        name: files[i].name.replace(/\.[^.]+$/, ''),
        imageUrl: meta.imageUrl,
        naturalWidth: meta.naturalWidth,
        naturalHeight: meta.naturalHeight,
        focusRegion: chosenFocus,
        hasExplicitFocusCrop: false,
        hasManualFocusCrop: false,
        snapToDetectedBounds: true,
        paddingPercentX: 5.0,
        paddingPercentY: 3.5,
        detectedRegions: chosenRegions,
        detectedTextBands: meta.detectedTextBands,
        supportsColumnSplit: meta.supportsColumnSplit,
        structuralFingerprint: meta.structuralFingerprint,
        regionSource,
        visionReason,
        visionModel,
        detectedRole,
        canonicalRole,
        isLogoCandidate,
        isEndCardAsset,
        cameraMove: 'push_in',
        backdropColor: meta.backdropColor,
        backdropAccentColor: meta.backdropAccentColor,
        backdropSecondaryColor: meta.backdropSecondaryColor,
      });
    }

    setShots((prev) => {
      const next = [...prev, ...loaded];
      if (!selectedShotId && next[0]) setSelectedShotId(next[0].id);
      return next;
    });
    setExportedMp4Url(null);
    if (initialAuthenticated && !sfxFetchedRef.current) {
      void fetchTransitionSfxOnce();
    }
  };

  const updateShot = (shotId: string, patch: Partial<VoiceLedDemoShotInput>) => {
    setShots((prev) => prev.map((s) => (s.id === shotId ? { ...s, ...patch } : s)));
    setExportedMp4Url(null);
  };

  const pfEstimatedCost = useMemo(
    () =>
      estimatePromptFirstCost({
        screenshotCount: shots.length,
        targetLengthSec: pfTargetLengthSec,
        scriptText,
        brief: pfBrief,
        hasCustomAudio: Boolean(pfCustomAudio),
        allowStockFill,
      }),
    [shots.length, pfTargetLengthSec, scriptText, pfBrief, pfCustomAudio, allowStockFill]
  );

  const handlePromptFirstScreenshotsFiles = async (files: File[]) => {
    const loaded: VoiceLedDemoShotInput[] = [];
    for (let i = 0; i < files.length; i++) {
      const meta = await analyzeImageFileOffline(files[i]);
      const id = `shot_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`;
      if (meta.previewDataUri) {
        shotPreviewDataUriRef.current.set(id, meta.previewDataUri);
      }
      loaded.push({
        id,
        name: files[i].name.replace(/\.[^.]+$/, ''),
        imageUrl: meta.imageUrl,
        naturalWidth: meta.naturalWidth,
        naturalHeight: meta.naturalHeight,
        focusRegion: meta.suggestedFocusRegion,
        hasExplicitFocusCrop: false,
        hasManualFocusCrop: false,
        snapToDetectedBounds: true,
        paddingPercentX: 5.0,
        paddingPercentY: 3.5,
        detectedRegions: meta.detectedRegions,
        detectedTextBands: meta.detectedTextBands,
        supportsColumnSplit: meta.supportsColumnSplit,
        structuralFingerprint: meta.structuralFingerprint,
        regionSource: 'deterministic',
        visionReason: 'Ready for Vision analysis on Prepare',
        cameraMove: 'push_in',
        backdropColor: meta.backdropColor,
        backdropAccentColor: meta.backdropAccentColor,
        backdropSecondaryColor: meta.backdropSecondaryColor,
      });
    }
    setShots((prev) => {
      const next = [...prev, ...loaded];
      if (!selectedShotId && next[0]) setSelectedShotId(next[0].id);
      return next;
    });
    setExportedMp4Url(null);
    if (pfStage === 'built') {
      setPfStage('idle');
    }
  };

  const handlePromptFirstCustomAudioFile = async (file: File) => {
    const url = URL.createObjectURL(file);
    const durationSec = await decodeAudioDurationFromFile(file, url);
    setPfCustomAudio({ file, name: file.name, durationSec, url });
    setAudioFile({ file, url, name: file.name, durationSec });
    setRawSttSegments(null);
    setCurrentTime(0);
    setExportedMp4Url(null);
    if (!scriptText.trim()) {
      await runSttForAudio(file, durationSec);
    }
  };

  const handlePromptFirstClearCustomAudio = () => {
    setPfCustomAudio(null);
    setAudioFile(null);
    setRawSttSegments(null);
    setExportedMp4Url(null);
  };

  const handlePromptFirstPrepare = async () => {
    if (!pfBrief.trim()) return;
    setPfError(null);
    setPfParseWarning('');
    setPfStage('preparing');
    try {
      const payload = {
        brief: pfBrief.trim(),
        targetDurationSec: pfTargetLengthSec,
        aspectRatio,
        screenshots: shots.map((s) => ({
          id: s.id,
          name: s.name,
          imageData: shotPreviewDataUriRef.current.get(s.id),
          naturalWidth: s.naturalWidth,
          naturalHeight: s.naturalHeight,
          fallbackRegions: s.detectedRegions,
          fallbackFocusRegion: s.focusRegion,
        })),
      };

      const res = await fetch('/api/demo/prompt-first/prepare', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getClientAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data: PromptFirstPrepareResponse & { error?: string } = await res.json().catch(() => ({} as any));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Prepare failed (HTTP ${res.status})`);
      }

      setScriptText(data.scriptText);
      if (data.suggestedTitle) setTitle(data.suggestedTitle);
      setPfParseWarning(data.parseWarning || '');
      setPfUnsupportedNotice(data.unsupportedNotice || '');
      setPfDetectedLanguage(data.detectedLanguage || 'ar');
      setPfDetectedTone(data.detectedTone || 'tech_saas');
      setPfProductProfile(data.productProfile || null);
      setPfVisionSummaries([...(data.screenshotAnalyses || [])]);
      setPfSuggestedVoices([...(data.suggestedVoices || [])]);
      setPfAllArabicVoices([...(data.allArabicVoices || [])]);
      if (data.suggestedVoices?.[0]?.voiceId) {
        setPfSelectedVoiceId(data.suggestedVoices[0].voiceId);
      }

      // Clear stale overrides so Prompt-First always uses identical distinct-block cycling as Advanced mode
      setSlotOverrides({});

      // Apply Vision regions, logo/end-card classification & suggested focus regions directly onto existing shots (zero duplicate Vision calls!)
      const analysisMap = new Map(
        (data.screenshotAnalyses || []).map((a) => [a.shotId, a])
      );
      setShots((prev) =>
        prev.map((shot) => {
          const vis = analysisMap.get(shot.id);
          if (!vis) return shot;
          return {
            ...shot,
            detectedRegions:
              vis.detectedRegions && vis.detectedRegions.length > 0
                ? [...vis.detectedRegions]
                : shot.detectedRegions,
            focusRegion: vis.suggestedFocusRegion || shot.focusRegion,
            hasExplicitFocusCrop: false,
            hasManualFocusCrop: false,
            regionSource: vis.regionSource,
            visionReason: vis.visionReason,
            visionModel: vis.visionModel,
            detectedRole: vis.detectedRole,
            canonicalRole: vis.canonicalRole,
            isLogoCandidate: vis.isLogoCandidate,
            isEndCardAsset: vis.isEndCardAsset,
          };
        })
      );

      const prepEntries: PromptFirstProviderUsageEntry[] = [];
      if (data.usage?.vision) {
        prepEntries.push({
          step: 'vision',
          provider: 'DeepInfra Vision',
          model: data.usage.vision.model,
          unitsLabel: `${data.usage.vision.promptTokens} in / ${data.usage.vision.completionTokens} out (${data.usage.vision.calls} calls)`,
          costUsd: data.usage.vision.costUsd,
          detail: `${shots.length} screenshot(s) analyzed`,
        });
        appendProviderLog({
          step: 'vision',
          provider: 'deepinfra (/api/demo/prompt-first/prepare)',
          model: data.usage.vision.model,
          status: data.usage.vision.calls > 0 ? 'ok' : 'fallback',
          detail: `${shots.length} screenshot(s)`,
          tokensOrChars: `${data.usage.vision.promptTokens} in / ${data.usage.vision.completionTokens} out`,
          costUsd: data.usage.vision.costUsd,
        });
      }
      if (data.usage?.deepseek) {
        prepEntries.push({
          step: 'script_llm',
          provider: 'DeepSeek Script',
          model: data.usage.deepseek.model,
          unitsLabel: `${data.usage.deepseek.promptTokens} in / ${data.usage.deepseek.completionTokens} out`,
          costUsd: data.usage.deepseek.costUsd,
          detail: `${data.detectedLanguage} / ${data.detectedTone}`,
        });
      }

      const visionUsd = Number(data.usage?.vision?.costUsd || 0);
      const scriptLlmUsd = Number(data.usage?.deepseek?.costUsd || 0);
      setPfActualCost({
        visionUsd,
        scriptLlmUsd,
        ttsUsd: 0,
        stockVisionUsd: 0,
        sfxUsd: 0,
        totalUsd: roundPromptFirstUsd(visionUsd + scriptLlmUsd),
        entries: prepEntries,
      });

      setPfStage('prepared');
    } catch (err: unknown) {
      setPfError(err instanceof Error ? err.message : String(err));
      setPfStage('idle');
    }
  };

  const handlePromptFirstBuild = async () => {
    const cleanScript = scriptText.trim();
    if (!cleanScript && !pfCustomAudio) {
      setPfError(uiLocale === 'ar' ? 'يرجى إدخال نص السكربت أو رفع تسجيل صوتي.' : 'Please provide a script or custom audio recording.');
      return;
    }

    setPfError(null);
    setExportError(null);
    setExportedMp4Url(null);
    setPfStage('building');

    try {
      let resolvedAudioDur = pfCustomAudio?.durationSec || 0;
      let resolvedTtsUsd = 0;
      let ttsEntry: PromptFirstProviderUsageEntry | null = null;
      let sttSegmentsFromBuild: RawSttSegment[] | null = null;
      let buildTimingSource: DemoTimingSource = 'none';
      let buildSttCalls = 0;
      let buildSavedLatencyMs = 0;
      let buildSavedCostUsd = 0;
      let buildSavedCredits = 0;

      if (pfCustomAudio) {
        setAudioFile({
          file: pfCustomAudio.file,
          url: pfCustomAudio.url,
          name: pfCustomAudio.name,
          durationSec: pfCustomAudio.durationSec,
        });
        sttSegmentsFromBuild = await runSttForAudio(pfCustomAudio.file, pfCustomAudio.durationSec);
        buildSttCalls = 1;
        buildTimingSource =
          sttSegmentsFromBuild && sttSegmentsFromBuild.length > 0
            ? 'api_transcript'
            : 'script_fallback';
      } else {
        const chosenVoice =
          pfAllArabicVoices.find((v) => v.voiceId === pfSelectedVoiceId) ||
          pfSuggestedVoices[0];
        const ttsRes = await fetch('/api/demo/prompt-first/tts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getClientAuthHeaders(),
          },
          body: JSON.stringify({
            text: cleanScript,
            voiceId: chosenVoice?.voiceId,
            voiceName: chosenVoice?.displayNameAr || chosenVoice?.name,
            publicOwnerId: chosenVoice?.publicOwnerId,
            tone: pfDetectedTone,
            language: pfDetectedLanguage,
          }),
        });
        const ttsJson = await ttsRes.json().catch(() => ({}));
        if (!ttsRes.ok || !ttsJson?.success || !ttsJson?.audioBase64) {
          throw new Error(ttsJson?.error || `TTS synthesis failed (HTTP ${ttsRes.status})`);
        }

        const bin = atob(String(ttsJson.audioBase64));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: ttsJson.mimeType || 'audio/mpeg' });
        const ttsFile = new File([blob], 'narration_arabic.mp3', { type: 'audio/mpeg' });
        const blobUrl = URL.createObjectURL(ttsFile);
        resolvedAudioDur = await decodeAudioDurationFromFile(ttsFile, blobUrl);

        setAudioFile({
          file: ttsFile,
          url: blobUrl,
          name: `${chosenVoice?.displayNameEn || 'ElevenLabs'}.mp3`,
          durationSec: resolvedAudioDur,
        });
        setCurrentTime(0);

        // Use character-level alignment returned by ElevenLabs in the SAME TTS call — ZERO STT calls!
        const serverSegments = Array.isArray(ttsJson.segments)
          ? (ttsJson.segments as VoiceLedDemoTranscriptSegment[])
          : [];
        const alignSegments =
          serverSegments.length > 0
            ? serverSegments
            : buildSentenceSegmentsFromElevenLabsAlignment(ttsJson.alignment, resolvedAudioDur, {
                normalizedAlignment: ttsJson.normalizedAlignment,
              });

        const fallbackSavings = estimateSttSavingsForDuration(resolvedAudioDur);
        buildSavedLatencyMs = Number(ttsJson.savedSttLatencyMs || fallbackSavings.savedSttLatencyMs);
        buildSavedCostUsd = Number(ttsJson.savedSttCostUsd || fallbackSavings.savedSttCostUsd);
        buildSavedCredits = Number(ttsJson.savedSttCredits || fallbackSavings.savedSttCredits);
        buildSttCalls = 0;

        if (alignSegments.length > 0) {
          const mappedSegs: RawSttSegment[] = alignSegments.map((s) => ({
            id: s.id,
            start: s.startSec,
            end: s.endSec,
            text: s.text,
            words: s.words,
          }));
          sttSegmentsFromBuild = mappedSegs;
          setRawSttSegments(mappedSegs);
          buildTimingSource = 'elevenlabs_alignment';
          const wordCount = mappedSegs.reduce(
            (acc, s) => acc + (Array.isArray(s.words) ? s.words.length : 0),
            0
          );
          setTimingSource('elevenlabs_alignment');
          setSttCallsCount(0);
          setSttSavingsInfo({
            savedSttLatencyMs: buildSavedLatencyMs,
            savedSttCostUsd: buildSavedCostUsd,
            savedSttCredits: buildSavedCredits,
          });
          setSttStatus(
            `Skipped STT: ${mappedSegs.length} segments, ${wordCount} timed words from ElevenLabs alignment (0 STT calls · est. saved ~${(buildSavedLatencyMs / 1000).toFixed(1)}s / ~$${buildSavedCostUsd.toFixed(5)} / ${buildSavedCredits} credits)`
          );
          appendProviderLog({
            step: 'stt',
            provider: 'elevenlabs_alignment (STT skipped)',
            model: String(ttsJson.modelId || 'eleven_multilingual_v2'),
            status: 'skipped',
            detail: `0 STT calls · ${mappedSegs.length} segments, ${wordCount} words · est. saved ~${(buildSavedLatencyMs / 1000).toFixed(1)}s / ~$${buildSavedCostUsd.toFixed(5)} / ${buildSavedCredits} credits`,
            tokensOrChars: `${ttsJson.characters || cleanScript.length} chars / ${wordCount} words`,
            costUsd: 0,
          });
        } else {
          setRawSttSegments(null);
          buildTimingSource = 'script_fallback';
          setTimingSource('script_fallback');
          setSttCallsCount(0);
          setSttSavingsInfo({
            savedSttLatencyMs: buildSavedLatencyMs,
            savedSttCostUsd: buildSavedCostUsd,
            savedSttCredits: buildSavedCredits,
          });
          setSttStatus('Skipped STT: ElevenLabs response had no alignment; using script sentence boundaries (0 STT calls)');
        }

        resolvedTtsUsd = Number(ttsJson.costUsd || 0);
        ttsEntry = {
          step: 'tts',
          provider: 'ElevenLabs TTS',
          model: String(ttsJson.modelId || 'eleven_multilingual_v2'),
          unitsLabel: `${ttsJson.characters || cleanScript.length} chars · ${resolvedAudioDur.toFixed(2)}s (${ttsJson.voiceName || chosenVoice?.voiceId})${buildTimingSource === 'elevenlabs_alignment' ? ' + alignment' : ''}`,
          costUsd: resolvedTtsUsd,
          detail: chosenVoice?.displayNameEn || ttsJson.voiceId,
        };
      }

      // Compute exact master sentence segments from real STT word timestamps when available
      const nextSegs =
        sttSegmentsFromBuild && sttSegmentsFromBuild.length > 0
          ? buildWordTimedTranscriptSegments(
              sttSegmentsFromBuild,
              Math.max(0.5, resolvedAudioDur || 1),
              Math.max(1, shots.length)
            )
          : resolveVoiceLedMasterSegments({
              audioDurationSec: Math.max(0.5, resolvedAudioDur || 1),
              scriptText: cleanScript,
              shotCount: Math.max(1, shots.length),
            });
      const stockKey = `${aspectRatio}::${nextSegs.map((s) => s.text).join('|')}`;
      stockFetchedKeyRef.current = stockKey;

      let stockEntry: PromptFirstProviderUsageEntry | null = null;
      let resolvedStockUsd = 0;
      // Priority rule: Zero-screenshot motion is default! Only fetch Pixabay stock when the brief explicitly requests footage AND user allows stock.
      const briefAsksForFootage = promptExplicitlyRequestsFootage(pfBrief);
      if (allowStockFill && briefAsksForFootage && shots.length > 0 && nextSegs.length > 0) {
        const stockRes = await fetchPixabayStockForSegments(nextSegs);
        resolvedStockUsd = stockRes.costUsd;
        stockEntry = {
          step: 'stock_vision',
          provider: 'Pixabay + Vision Filter',
          model: stockRes.model,
          unitsLabel: stockRes.tokensLabel,
          costUsd: resolvedStockUsd,
          detail: stockRes.detail,
        };
      }

      if (!sfxFetchedRef.current) {
        await fetchTransitionSfxOnce();
      }

      setPfActualCost((prev) => {
        const baseEntries = prev.entries.filter(
          (e) => e.step === 'vision' || e.step === 'script_llm'
        );
        const nextEntries: PromptFirstProviderUsageEntry[] = [...baseEntries];
        if (ttsEntry) nextEntries.push(ttsEntry);
        if (stockEntry) nextEntries.push(stockEntry);
        nextEntries.push({
          step: 'sfx',
          provider: sfxAsset ? 'SFXMint / User SFX' : 'Procedural CC0 SFX',
          model: 'cc0-wav',
          unitsLabel: 'transition + CTA cues',
          costUsd: 0,
          detail: sfxStatus,
        });
        return {
          visionUsd: prev.visionUsd,
          scriptLlmUsd: prev.scriptLlmUsd,
          ttsUsd: resolvedTtsUsd,
          stockVisionUsd: resolvedStockUsd,
          sfxUsd: 0,
          totalUsd: roundPromptFirstUsd(
            prev.visionUsd + prev.scriptLlmUsd + resolvedTtsUsd + resolvedStockUsd
          ),
          entries: nextEntries,
          timingSource: buildTimingSource,
          sttCalls: buildSttCalls,
          ...(buildSttCalls === 0 && buildSavedLatencyMs > 0
            ? {
                savedSttLatencyMs: buildSavedLatencyMs,
                savedSttCostUsd: buildSavedCostUsd,
                savedSttCredits: buildSavedCredits,
              }
            : {}),
        };
      });

      setPfStage('built');
    } catch (err: unknown) {
      setPfError(err instanceof Error ? err.message : String(err));
      setPfStage('prepared');
    }
  };

  const handlePromptFirstPrimaryAction = () => {
    if (pfStage === 'idle') {
      void handlePromptFirstPrepare();
    } else if (pfStage === 'prepared' || pfStage === 'built') {
      void handlePromptFirstBuild();
    }
  };

  const handleSnapFocusRegion = (shot: VoiceLedDemoShotInput, region: DetectedRegionBounds | MediaCropRect) => {
    updateShot(shot.id, {
      focusRegion: { x: region.x, y: region.y, width: region.width, height: region.height },
      hasExplicitFocusCrop: true,
      hasManualFocusCrop: true,
      snapToDetectedBounds: true,
    });
  };

  const handleExportMp4 = async () => {
    if (!production || isExporting) return;
    if (!production.preExportAudit.passed) {
      setExportError(
        production.preExportAudit.errors[0]?.issue.message ||
          'Pre-export readability/blank-frame/clip check failed.'
      );
      return;
    }

    setIsExporting(true);
    setExportError(null);
    setExportProgress(0);
    setExportStage('Validating rendered frames (anti-blank check)...');

    try {
      // Ensure every image inside the document is decoded in browser memory before frame loop
      await new Promise<void>((resolve) => {
        const urls = Array.from(
          new Set(
            production.masterDocument.elements
              .map((el) => el.mediaUrl || el.src)
              .filter((u): u is string => Boolean(u))
          )
        );
        if (urls.length === 0) {
          resolve();
          return;
        }
        let pending = urls.length;
        const done = () => {
          pending -= 1;
          if (pending <= 0) resolve();
        };
        for (const u of urls) {
          const im = new Image();
          im.onload = done;
          im.onerror = done;
          im.src = u;
        }
      });

      // Sample key Canvas frames before encoding to reject any blank or >95% flat gradient frame
      const doc = production.masterDocument;
      const comp = production.canonicalComposition;
      const compFps = comp.fps || 30;
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = doc.width;
      sampleCanvas.height = doc.height;
      const sctx = sampleCanvas.getContext('2d');
      if (sctx) {
        await new Promise<void>((resolve) => {
          const cleanup = DeterministicMotionGraphicsCanvasRenderer.preloadSceneImages(doc, resolve);
          setTimeout(() => {
            cleanup();
            resolve();
          }, 1500);
        });
        const checkTimes = new Set<number>([0]);
        for (const seg of production.segments) {
          checkTimes.add(seg.startSec);
          checkTimes.add(Math.min(seg.endSec, seg.startSec + 0.04));
          checkTimes.add((seg.startSec + seg.endSec) / 2);
          checkTimes.add(Math.max(seg.startSec, seg.endSec - 0.04));
        }
        for (const tSec of checkTimes) {
          const frameIdx = Math.floor(tSec * compFps);
          const videoLayer = comp.layers.find(
            (l) => !l.hidden && l.type === 'video' && frameIdx >= l.startFrame && frameIdx < l.endFrame
          );
          if (videoLayer?.source?.url) continue;
          sctx.clearRect(0, 0, doc.width, doc.height);
          DeterministicMotionGraphicsCanvasRenderer.renderScene(sctx, doc, tSec, doc.width, doc.height);
          const flat = measureCanvasFrameFlatnessPct(sampleCanvas);
          if (flat.maxColorPct > 95) {
            throw new Error(
              `BLANK_OR_FLAT_FRAME: Rendered frame at ${tSec.toFixed(2)}s is ${flat.maxColorPct.toFixed(1)}% a single flat colour (>95% limit).`
            );
          }
        }

        // Rule 6: Verify no non-video scene is pixel-frozen across its duration
        for (let sIdx = 0; sIdx < production.segments.length; sIdx++) {
          const seg = production.segments[sIdx];
          const midFrame = Math.floor(((seg.startSec + seg.endSec) / 2) * compFps);
          const videoLayer = comp.layers.find(
            (l) => !l.hidden && l.type === 'video' && midFrame >= l.startFrame && midFrame < l.endFrame
          );
          if (videoLayer?.source?.url) continue;
          const tA = Math.min(seg.endSec, seg.startSec + 0.04);
          const tB = Math.max(tA, Math.min(seg.endSec - 0.04, (seg.startSec + seg.endSec) / 2));
          if (tB - tA < 0.08) continue;
          const grabSample = (ts: number) => {
            sctx.clearRect(0, 0, doc.width, doc.height);
            DeterministicMotionGraphicsCanvasRenderer.renderScene(sctx, doc, ts, doc.width, doc.height);
            const probe = document.createElement('canvas');
            probe.width = 90;
            probe.height = 160;
            const pctx = probe.getContext('2d');
            if (!pctx) return null;
            pctx.drawImage(sampleCanvas, 0, 0, 90, 160);
            return pctx.getImageData(0, 0, 90, 160).data;
          };
          const bufA = grabSample(tA);
          const bufB = grabSample(tB);
          if (bufA && bufB) {
            let changed = 0;
            for (let p = 0; p < bufA.length; p += 16) {
              if (
                Math.abs(bufA[p] - bufB[p]) > 2 ||
                Math.abs(bufA[p + 1] - bufB[p + 1]) > 2 ||
                Math.abs(bufA[p + 2] - bufB[p + 2]) > 2
              ) {
                changed++;
                break;
              }
            }
            if (changed === 0) {
              throw new Error(
                `STATIC_FRAME_DETECTED: Scene #${sIdx + 1} (${seg.startSec.toFixed(2)}s→${seg.endSec.toFixed(2)}s) appears static between ${tA.toFixed(2)}s and ${tB.toFixed(2)}s.`
              );
            }
          }
        }
      }
      // Preflight any external stock video clips once into memory Blobs (with retry + preview fallback) before WebCodecs loop
      setExportStage('Preflighting stock video clips...');
      const videoUrlRemap = new Map<string, string>();
      for (const layer of comp.layers) {
        if (layer.hidden || layer.type !== 'video' || !layer.source?.url) continue;
        const rawU = layer.source.url;
        if (videoUrlRemap.has(rawU) || rawU.startsWith('blob:') || rawU.startsWith('data:')) continue;
        const matchedCand = production.usedStockItems.find(
          (s) => s.candidate.downloadUrl === rawU || s.candidate.previewUrl === rawU
        )?.candidate;
        const tryUrls = Array.from(
          new Set([rawU, matchedCand?.previewUrl].filter((u): u is string => Boolean(u)))
        );
        let blobUrl: string | null = null;
        for (const candU of tryUrls) {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const r = await fetch(resolvePlayableMediaUrl(candU));
              if (r.ok) {
                const b = await r.blob();
                if (b.size > 1024) {
                  blobUrl = URL.createObjectURL(b);
                  break;
                }
              }
            } catch {}
          }
          if (blobUrl) break;
        }
        if (!blobUrl) {
          throw new Error(`Stock video clip unavailable for WebCodecs export (${rawU}).`);
        }
        videoUrlRemap.set(rawU, blobUrl);
      }

      const exportComp =
        videoUrlRemap.size > 0
          ? {
              ...comp,
              layers: comp.layers.map((l) =>
                l.type === 'video' && l.source?.url && videoUrlRemap.has(l.source.url)
                  ? { ...l, source: { ...l.source, url: videoUrlRemap.get(l.source.url)! } }
                  : l
              ),
            }
          : comp;

      const res = await WebCodecsAcceleratedExporter.exportComposition(exportComp, {
        settings: {
          width: exportComp.width,
          height: exportComp.height,
          fps: exportComp.fps,
          format: 'mp4',
          quality: 'high',
          qualityProfile: 'pro',
          audioBitrate: '128k',
        },
        onProgress: (ev) => {
          setExportProgress(Math.round((ev.progressFraction || 0) * 100));
          if (ev.message) setExportStage(ev.message);
        },
      });

      if (!res?.outputBlob) {
        throw new Error('WebCodecs export failed.');
      }

      const blobUrl = URL.createObjectURL(res.outputBlob);
      setExportedMp4Url(blobUrl);
      setExportedFileSize(res.outputBlob.size);
      setExportProgress(100);
      setExportStage('Export completed');
    } catch (err: unknown) {
      setExportError(err instanceof Error ? err.message : String(err));
      setExportStage('Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  const handleOpenInStudio = async () => {
    if (!production || !production.preExportAudit.passed || isOpeningInStudio || isExporting) {
      return;
    }
    setIsOpeningInStudio(true);
    setHandoffError(null);
    try {
      const collected = collectHandoffMediaUrls(production);
      const formData = new FormData();
      const blobFieldMap: Record<string, string> = {};

      for (let i = 0; i < collected.blobOrDataUrls.length; i++) {
        const rawU = collected.blobOrDataUrls[i];
        const fieldName = `asset_${i}`;
        blobFieldMap[rawU] = fieldName;
        if (rawU.startsWith('blob:')) {
          const blobRes = await fetch(rawU);
          if (!blobRes.ok) {
            throw new Error(`Failed to read local media asset (${blobRes.status})`);
          }
          const blob = await blobRes.blob();
          const ext = blob.type.includes('audio/')
            ? blob.type.includes('wav')
              ? 'wav'
              : 'mp3'
            : blob.type.includes('video/')
              ? 'mp4'
              : 'png';
          formData.append(fieldName, new File([blob], `handoff_${i}.${ext}`, { type: blob.type }));
        }
      }

      const handoffScenes = (production.plan?.scenes || []).map((sc, idx) => {
        const linkedClipIds = production.timelineItems
          .filter((it) => it.sceneId === sc.sceneId || it.metadata?.sceneId === sc.sceneId)
          .map((it) => it.id);
        return {
          sceneId: sc.sceneId,
          id: sc.sceneId,
          name: sc.title,
          order: idx,
          start: Number((sc.startTimeSec ?? 0).toFixed(3)),
          duration: Number(Math.max(0.25, sc.durationSec ?? 0.25).toFixed(3)),
          narrativeStage: sc.narrativeRole || 'custom',
          linkedClipIds,
          metadata: {
            sceneId: sc.sceneId,
            sceneNumber: sc.sceneNumber || idx + 1,
            readinessStatus: 'ready',
          },
        };
      });

      const payloadJson = {
        locale: uiLocale,
        title,
        aspectRatio,
        timelineItems: production.timelineItems,
        scenes: handoffScenes,
        usedStockItems: production.usedStockItems,
        sfxCues: production.sfxCues,
        sfxLevel,
        sfxMuted,
        segments: production.segments,
        shotMetrics: production.shotMetrics,
        narrationScript:
          scriptText.trim() ||
          production.segments.map((s) => s.text).filter(Boolean).join(' '),
        audioDurationSec: audioFile?.durationSec,
        blobFieldMap,
        externalUrls: collected.externalUrls,
      };
      formData.append('payload', JSON.stringify(payloadJson));

      const token =
        typeof window !== 'undefined' ? window.localStorage?.getItem('token') : null;
      const headers: Record<string, string> = {};
      if (token && token !== 'undefined' && token !== 'null') {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/demo/handoff', {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.redirectUrl) {
        throw new Error(data?.error || `Failed to save project (${res.status})`);
      }
      router.push(data.redirectUrl);
    } catch (err: unknown) {
      setHandoffError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsOpeningInStudio(false);
    }
  };

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) {
      a.playbackRate = 1.0;
      void a.play();
      setIsPlaying(true);
    } else {
      a.pause();
      setIsPlaying(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#070B13] text-slate-100 p-6 font-sans"
      data-testid="voice-led-demo-workspace"
    >
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300 mb-2">
              <Film className="w-3.5 h-3.5" />
              Isolated Voice-Led Demo Pipeline (1.0x Master Audio Clock)
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white">
              {getVideoStudioLabel(uiLocale)}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Prompt-First vs Advanced Mode Toggle (Advanced form stays accessible behind toggle) */}
            <div
              className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5"
              data-testid="demo-mode-toggle"
            >
              <button
                type="button"
                data-testid="demo-mode-prompt-first"
                onClick={() => setWorkspaceMode('prompt_first')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition ${
                  workspaceMode === 'prompt_first'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {uiLocale === 'ar' ? 'بالوصف واللقطات' : 'Prompt-First'}
              </button>
              <button
                type="button"
                data-testid="demo-mode-advanced"
                onClick={() => setWorkspaceMode('advanced')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition ${
                  workspaceMode === 'advanced'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {uiLocale === 'ar' ? 'الوضع المتقدم' : 'Advanced'}
              </button>
            </div>

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Demo title"
              className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
            />
            <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
              {(['9:16', '16:9', '1:1'] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  data-testid={`demo-aspect-${ratio}`}
                  onClick={() => setAspectRatio(ratio)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition ${
                    aspectRatio === ratio
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Prompt-First One Screen OR Existing Advanced Form behind toggle */}
          <div className="lg:col-span-7 space-y-5">
            {audioFile && <audio ref={audioRef} src={audioFile.url} className="hidden" />}

            {workspaceMode === 'prompt_first' ? (
              <PromptFirstPanel
                uiLocale={uiLocale}
                brief={pfBrief}
                onBriefChange={setPfBrief}
                targetLengthSec={pfTargetLengthSec}
                onTargetLengthChange={setPfTargetLengthSec}
                shots={shots}
                onScreenshotsFiles={handlePromptFirstScreenshotsFiles}
                onRemoveShot={(shotId) => setShots((prev) => prev.filter((x) => x.id !== shotId))}
                customAudioFile={
                  pfCustomAudio
                    ? { name: pfCustomAudio.name, durationSec: pfCustomAudio.durationSec }
                    : null
                }
                onCustomAudioFile={handlePromptFirstCustomAudioFile}
                onClearCustomAudio={handlePromptFirstClearCustomAudio}
                allowStockFill={allowStockFill}
                onAllowStockFillChange={(val) => {
                  setAllowStockFill(val);
                  setExportedMp4Url(null);
                }}
                sfxLevel={sfxLevel}
                onSfxLevelChange={(val) => {
                  setSfxLevel(val);
                  setExportedMp4Url(null);
                }}
                sfxMuted={sfxMuted}
                onSfxMutedChange={(val) => {
                  setSfxMuted(val);
                  setExportedMp4Url(null);
                }}
                stage={pfStage}
                errorMsg={pfError}
                parseWarning={pfParseWarning}
                unsupportedNotice={pfUnsupportedNotice}
                detectedLanguage={pfDetectedLanguage}
                detectedTone={pfDetectedTone}
                visionSummaries={pfVisionSummaries}
                scriptText={scriptText}
                onScriptChange={(val) => {
                  setScriptText(val);
                  setExportedMp4Url(null);
                }}
                suggestedVoices={pfSuggestedVoices}
                allArabicVoices={pfAllArabicVoices}
                selectedVoiceId={pfSelectedVoiceId}
                onSelectVoiceId={(vid) => {
                  setPfSelectedVoiceId(vid);
                  setExportedMp4Url(null);
                }}
                estimatedCost={pfEstimatedCost}
                actualCost={pfActualCost}
                onPrimaryAction={handlePromptFirstPrimaryAction}
                onReprepare={() => void handlePromptFirstPrepare()}
              />
            ) : (
            <>
            {/* Step 1: Voiceover Master Track */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Mic className="w-4 h-4 text-cyan-400" />
                  1. Voiceover Audio (Master Clock @ 1.0x)
                </h2>
                {audioFile && (
                  <span
                    className="text-xs font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded px-2 py-0.5"
                    data-testid="demo-audio-duration"
                  >
                    {audioFile.name} — {audioFile.durationSec.toFixed(2)}s
                  </span>
                )}
              </div>

              <label className="flex items-center justify-center rounded-lg border border-dashed border-slate-700 bg-slate-950/60 px-4 py-3 cursor-pointer hover:border-cyan-500/60 transition">
                <input
                  type="file"
                  accept="audio/*"
                  data-testid="demo-audio-input"
                  className="hidden"
                  onChange={handleAudioUpload}
                />
                <span className="text-xs text-slate-300">
                  {audioFile ? 'Replace narration audio file' : 'Upload MP3 / WAV voiceover recording'}
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] rounded bg-slate-950/70 border border-slate-800 px-2.5 py-1.5">
                <span data-testid="demo-stt-status" className="text-slate-300">
                  STT: {sttStatus}
                </span>
                {audioFile?.file && (
                  <button
                    type="button"
                    data-testid="demo-run-stt-btn"
                    onClick={() => void runSttForAudio(audioFile.file!, audioFile.durationSec)}
                    className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-medium text-cyan-200 hover:bg-cyan-500/25"
                  >
                    Transcribe via /api/transcript
                  </button>
                )}
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Optional narration script (if omitted, word-timed STT captions from /api/transcript are used)
                </label>
                <textarea
                  rows={3}
                  data-testid="demo-script-input"
                  value={scriptText}
                  onChange={(e) => {
                    setScriptText(e.target.value);
                  }}
                  placeholder="Leave blank when using /api/transcript STT, or type narration sentences..."
                  className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                />
              </div>

              {/* Rule 4: Auto-placed SFX Level & Mute Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs">
                <div className="flex items-center gap-2 text-slate-300">
                  {sfxMuted ? (
                    <VolumeX className="w-4 h-4 text-rose-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-cyan-400" />
                  )}
                  <span className="font-medium">Transitions & CTA SFX</span>
                  {production && (
                    <span className="text-[11px] font-mono text-slate-400">
                      ({production.sfxCues.length} cues)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-[11px] text-slate-300">
                    <span>Level {Math.round(sfxLevel * 100)}%</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      data-testid="demo-sfx-level"
                      value={Math.round(sfxLevel * 100)}
                      disabled={sfxMuted}
                      onChange={(e) => {
                        setSfxLevel(Math.max(0, Math.min(1, Number(e.target.value) / 100)));
                        setExportedMp4Url(null);
                      }}
                      className="w-24 accent-cyan-500"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="demo-sfx-mute"
                      checked={sfxMuted}
                      onChange={(e) => {
                        setSfxMuted(e.target.checked);
                        setExportedMp4Url(null);
                      }}
                      className="accent-cyan-500"
                    />
                    <span>Mute SFX</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/60 border border-slate-800 px-3 py-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-cyan-200 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="demo-allow-stock-fill"
                    checked={allowStockFill}
                    onChange={(e) => {
                      setAllowStockFill(e.target.checked);
                      setExportedMp4Url(null);
                    }}
                    className="accent-cyan-500"
                  />
                  <span>Allow stock fill (Pixabay)</span>
                </label>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-slate-400 font-mono" data-testid="demo-stock-status">
                    Stock: {stockSearchStatus}
                  </span>
                  {initialAuthenticated && (
                    <button
                      type="button"
                      data-testid="demo-fetch-stock-btn"
                      onClick={() => void fetchPixabayStockForSegments(derivedSegments)}
                      className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
                    >
                      Fetch Pixabay Stock
                    </button>
                  )}
                </div>
              </div>

              {derivedSegments.length > 0 && (
                <div className="space-y-2" data-testid="demo-segments-list">
                  <div className="text-[11px] font-medium text-slate-400">
                    Per-Shot Source Picker & Cut Points ({derivedSegments.length} shots)
                  </div>
                  <div className="grid gap-2 max-h-64 overflow-y-auto">
                    {derivedSegments.map((seg, i) => {
                      const ov = slotOverrides[i];
                      const activeChoice = ov?.sourceChoice || 'auto';
                      const metric = production?.shotMetrics.find((m) => m.sceneNumber === i + 1);
                      const segStock = stockPoolBySegment[i];
                      return (
                        <div
                          key={seg.id}
                          data-testid={`demo-shot-slot-${i}`}
                          className="rounded-md bg-slate-950 border border-slate-800 px-2.5 py-2 text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-cyan-300 shrink-0">
                              S{i + 1} [{seg.startSec.toFixed(2)}s - {seg.endSec.toFixed(2)}s]
                              {metric?.role ? ` · ${metric.role}` : ''}
                            </span>
                            <span className="text-slate-300 truncate">{seg.text || '(Voice segment)'}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <select
                              aria-label={`Source for shot ${i + 1}`}
                              data-testid={`demo-shot-slot-${i}-source`}
                              value={activeChoice}
                              onChange={(e) => {
                                const val = e.target.value as DemoShotSourceChoice;
                                setSlotOverrides((prev) => ({
                                  ...prev,
                                  [i]: {
                                    ...prev[i],
                                    sourceChoice: val,
                                    stockVideo: prev[i]?.stockVideo || segStock?.video,
                                    stockImage: prev[i]?.stockImage || segStock?.image,
                                  },
                                }));
                                setExportedMp4Url(null);
                              }}
                              className="rounded bg-slate-900 border border-slate-700 px-2 py-0.5 text-white"
                            >
                              <option value="auto">
                                Auto ({metric?.sourceType || 'product priority'})
                              </option>
                              <option value="screenshot" disabled={shots.length === 0}>
                                Screenshot
                              </option>
                              <option value="stock_video" disabled={!segStock?.video && !ov?.stockVideo}>
                                Stock Video (Pixabay &lt;6s)
                              </option>
                              <option value="stock_image" disabled={!segStock?.image && !ov?.stockImage}>
                                Stock Image (Pixabay)
                              </option>
                              <option value="drop">Drop Shot</option>
                            </select>

                            {distinctBlockOptions.length > 0 &&
                              (activeChoice === 'screenshot' ||
                                (activeChoice === 'auto' && metric?.sourceType === 'screenshot')) && (
                                <select
                                  aria-label={`Crop block for shot ${i + 1}`}
                                  data-testid={`demo-shot-slot-${i}-block`}
                                  value={ov?.cropBlockLabel || metric?.cropBlockLabel || distinctBlockOptions[0].label}
                                  onChange={(e) => {
                                    const blk = distinctBlockOptions.find((b) => b.label === e.target.value);
                                    if (!blk) return;
                                    setSlotOverrides((prev) => ({
                                      ...prev,
                                      [i]: {
                                        ...prev[i],
                                        sourceChoice: 'screenshot',
                                        focusRegion: blk.crop,
                                        cropBlockLabel: blk.label,
                                      },
                                    }));
                                    setExportedMp4Url(null);
                                  }}
                                  className="rounded bg-slate-900 border border-slate-700 px-2 py-0.5 text-cyan-200 max-w-[220px]"
                                >
                                  {distinctBlockOptions.map((blk) => (
                                    <option key={blk.label} value={blk.label}>
                                      {blk.label} ({blk.uiPx}px)
                                    </option>
                                  ))}
                                </select>
                              )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Step 2: Ordered Screenshots & Focus Regions */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ImagePlus className="w-4 h-4 text-cyan-400" />
                  2. Ordered Screenshots & Focus Crop
                </h2>
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 px-3 py-1.5 text-xs font-medium text-cyan-200 cursor-pointer hover:bg-cyan-500/25">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    data-testid="demo-screenshots-input"
                    className="hidden"
                    onChange={handleScreenshotsUpload}
                  />
                  + Add Screenshots
                </label>
              </div>

              {shots.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center border border-dashed border-slate-800 rounded-lg">
                  Upload 1 or more ordered product screenshots. Each shot stays full-bleed over a
                  derived color fill (zero duplicate echo).
                </p>
              ) : (
                <div className="space-y-3">
                  {shots.map((shot, idx) => (
                    <div
                      key={shot.id}
                      data-testid={`demo-shot-card-${idx}`}
                      onClick={() => setSelectedShotId(shot.id)}
                      className={`rounded-lg border p-3 transition cursor-pointer ${
                        selectedShot?.id === shot.id
                          ? 'border-cyan-500 bg-slate-950/90'
                          : 'border-slate-800 bg-slate-950/40 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={shot.imageUrl}
                            alt={shot.name}
                            className="w-16 h-11 object-cover rounded border border-slate-700"
                          />
                          <div>
                            <div className="text-xs font-semibold text-white">
                              Shot #{idx + 1}: {shot.name}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {shot.naturalWidth || '?'}x{shot.naturalHeight || '?'} | Backdrop{' '}
                              {shot.backdropColor || '#08101E'} | Regions:{' '}
                              <span
                                className={
                                  shot.regionSource === 'vision' ? 'text-emerald-300' : 'text-amber-300'
                                }
                              >
                                {shot.visionReason || shot.regionSource || 'deterministic'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShots((prev) => prev.filter((x) => x.id !== shot.id));
                          }}
                          aria-label={`Remove ${shot.name}`}
                          className="text-slate-500 hover:text-rose-400 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Detected region buttons & padded focus crop controls */}
                      <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-400 flex items-center gap-1 mr-1">
                            <Crop className="w-3 h-3" /> Snap to detected element:
                          </span>
                          {(shot.detectedRegions || []).map((reg, rIdx) => (
                            <button
                              key={`${shot.id}_reg_${rIdx}`}
                              type="button"
                              data-testid={`demo-shot-${idx}-snap-${rIdx}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSnapFocusRegion(shot, reg);
                              }}
                              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-cyan-300 hover:border-cyan-500"
                            >
                              {reg.label || `Region ${rIdx + 1}`} ({Math.round(reg.width)}%×
                              {Math.round(reg.height)}%)
                            </button>
                          ))}
                          <button
                            type="button"
                            data-testid={`demo-shot-${idx}-snap-full`}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateShot(shot.id, {
                                focusRegion: { x: 0, y: 0, width: 100, height: 100 },
                                hasExplicitFocusCrop: true,
                                hasManualFocusCrop: true,
                                snapToDetectedBounds: false,
                                cameraMove: 'hold',
                              });
                            }}
                            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-500"
                          >
                            Full Frame
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px]">
                          {(['x', 'y', 'width', 'height'] as const).map((axis) => (
                            <label key={axis} className="block">
                              <span className="text-slate-400 uppercase">{axis} (%)</span>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                data-testid={`demo-shot-${idx}-crop-${axis}`}
                                value={Math.round(shot.focusRegion?.[axis] ?? (axis === 'width' || axis === 'height' ? 100 : 0))}
                                onChange={(e) => {
                                  const val = Number(e.target.value) || 0;
                                  const prev = shot.focusRegion || { x: 0, y: 0, width: 100, height: 100 };
                                  updateShot(shot.id, {
                                    focusRegion: { ...prev, [axis]: val },
                                    hasExplicitFocusCrop: true,
                                    hasManualFocusCrop: true,
                                  });
                                }}
                                className="mt-0.5 w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 font-mono text-white"
                              />
                            </label>
                          ))}
                          <label className="block sm:col-span-2">
                            <span className="text-slate-400">Camera Move</span>
                            <select
                              value={shot.cameraMove || 'push_in'}
                              onChange={(e) =>
                                updateShot(shot.id, {
                                  cameraMove: e.target.value as VoiceLedDemoShotInput['cameraMove'],
                                })
                              }
                              className="mt-0.5 w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-white"
                            >
                              <option value="push_in">Push In (1.04x safe)</option>
                              <option value="hold">Hold (No Zoom)</option>
                              <option value="pull_out">Pull Out</option>
                              <option value="pan_lr">Pan Left-to-Right</option>
                              <option value="pan_rl">Pan Right-to-Left</option>
                            </select>
                          </label>
                        </div>

                        <label
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            data-testid={`demo-shot-${idx}-override-floor`}
                            checked={Boolean(shot.allowSmallUiText)}
                            onChange={(e) =>
                              updateShot(shot.id, { allowSmallUiText: e.target.checked })
                            }
                            className="accent-cyan-500"
                          />
                          <span>
                            Override 4% (77px) UI text floor for this shot (keep even if UI text renders small)
                          </span>
                        </label>

                        <label className="block text-[11px]">
                          <span className="text-slate-400">Optional lower-third caption</span>
                          <input
                            type="text"
                            value={shot.headline || ''}
                            onChange={(e) => updateShot(shot.id, { headline: e.target.value })}
                            placeholder="Optional concise label"
                            className="mt-0.5 w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-white"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
            </>
            )}
          </div>

          {/* Right: Live Canvas Preview, Pre-Export Clipping Gate & Official WebCodecs Export */}
          <div className="lg:col-span-5 space-y-4">
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="font-semibold text-white">Canvas Preview</span>
                <span className="font-mono">
                  {currentTime.toFixed(2)}s / {(audioFile?.durationSec || 0).toFixed(2)}s
                </span>
              </div>

              <div className="flex items-center justify-center rounded-lg bg-black border border-slate-800 p-2 min-h-[360px]">
                {production ? (
                  <canvas
                    ref={previewCanvasRef}
                    data-testid="demo-preview-canvas"
                    className="max-h-[460px] max-w-full rounded"
                  />
                ) : (
                  <span className="text-xs text-slate-500">
                    Upload voiceover + screenshot(s) to preview compiled timeline
                  </span>
                )}
              </div>

              {production && audioFile && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {isPlaying ? 'Pause' : 'Play'}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={audioFile.durationSec}
                    step={0.05}
                    value={currentTime}
                    onChange={(e) => {
                      const t = Number(e.target.value) || 0;
                      setCurrentTime(t);
                      if (audioRef.current) audioRef.current.currentTime = t;
                    }}
                    className="w-full accent-cyan-500"
                  />
                </div>
              )}
            </section>

            {/* Dedupe notification banner when near-duplicate screenshots are dropped */}
            {production && production.droppedDuplicates.length > 0 && (
              <section
                data-testid="demo-dedupe-banner"
                className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-1 text-[11px] text-amber-200"
              >
                <div className="font-semibold">
                  Dropped {production.droppedDuplicates.length} duplicate screenshot(s):
                </div>
                {production.droppedDuplicates.map((d) => (
                  <div key={d.droppedShotId}>
                    Dropped &quot;{d.droppedShotName}&quot; — {d.reason}
                  </div>
                ))}
              </section>
            )}

            {/* Unreadable shot drop banner when shots cannot meet the 77px floor */}
            {production && production.droppedUnreadable.length > 0 && (
              <section
                data-testid="demo-unreadable-dropped-banner"
                className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-3 space-y-1 text-[11px] text-orange-200"
              >
                <div className="font-semibold">
                  Dropped {production.droppedUnreadable.length} unreadable shot(s) (&lt; 4% / 77px floor):
                </div>
                {production.droppedUnreadable.map((d) => (
                  <div key={d.droppedShotId}>
                    Dropped &quot;{d.droppedShotName}&quot; ({d.measuredUiPx}px &lt; {d.minRequiredPx}px) —{' '}
                    {d.reason}
                  </div>
                ))}
              </section>
            )}

            {/* Pre-Export Clipping, Readability & Caption Gate */}
            {production && (
              <section
                data-testid="demo-audit-status"
                className={`rounded-xl border p-4 space-y-2 ${
                  production.preExportAudit.passed
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-rose-500/40 bg-rose-500/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                  <div className="flex items-center gap-2">
                    {production.preExportAudit.passed ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <span className="text-emerald-200">
                          Pre-Export Crop Audit Passed ({production.shotMetrics.length} shots validated)
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-rose-400" />
                        <span className="text-rose-200">
                          Pre-Export Blocked: {production.preExportAudit.errors.length} Issue(s)
                        </span>
                      </>
                    )}
                  </div>
                  <span
                    data-testid="demo-timing-source"
                    className="rounded bg-slate-950/70 px-2 py-0.5 text-[10px] font-mono text-cyan-200 border border-cyan-500/25"
                  >
                    timing={timingSource !== 'none' ? timingSource : rawSttSegments?.length ? 'api_transcript' : 'script_fallback'} · sttCalls={sttCallsCount}
                    {sttSavingsInfo && sttCallsCount === 0
                      ? ` · estSaved=~${(sttSavingsInfo.savedSttLatencyMs / 1000).toFixed(1)}s/~$${sttSavingsInfo.savedSttCostUsd.toFixed(5)}/${sttSavingsInfo.savedSttCredits}cr`
                      : ''}
                  </span>
                </div>

                {production.shotMetrics.length > 0 && (
                  <div
                    data-testid="demo-shot-metrics"
                    className="space-y-1.5 rounded bg-slate-950/60 px-2.5 py-2 text-[11px] font-mono text-slate-300"
                  >
                    {production.shotMetrics.map((m) => (
                      <div
                        key={m.sceneId}
                        className={m.status === 'dropped' ? 'text-amber-300' : 'text-slate-300'}
                      >
                        S{m.sceneNumber} [{m.startSec.toFixed(2)}s→{m.endSec.toFixed(2)}s] (
                        {(m.durationSec ?? m.endSec - m.startSec).toFixed(2)}s, {m.wordCount ?? 0}w, timing=
                        {m.timingSource || timingSource || 'script_fallback'}) |{' '}
                        {m.status.toUpperCase()} | {m.sourceLabel} | {m.presentationMode} |{' '}
                        {m.regionSource} | Block: {m.cropBlockLabel} | caption={m.primaryCanvasTextPx}px
                        {m.primaryUiTextPx > 0 ? ` | ui=${m.primaryUiTextPx}px` : ''} (floor{' '}
                        {m.minRequiredPx}px)
                        {m.horizontalPaddingLeftPct !== undefined || m.horizontalPaddingRightPct !== undefined
                          ? ` | padX=${(m.horizontalPaddingLeftPct ?? 0).toFixed(1)}%/${(m.horizontalPaddingRightPct ?? 0).toFixed(1)}%`
                          : ''}
                        {m.elementLayerCount !== undefined ? ` | layers=${m.elementLayerCount}` : ''}
                        {m.animatedPropertyCount !== undefined ? ` | anim=${m.animatedPropertyCount}` : ''}
                        {m.layoutArchetype ? ` | layout=${m.layoutArchetype}` : ''}
                        {m.backgroundTreatment ? ` | bg=${m.backgroundTreatment}` : ''}
                        {m.entrancePreset ? ` | entrance=${m.entrancePreset}` : ''}
                        {m.emphasisPreset ? ` | emphasis=${m.emphasisPreset}` : ''}
                        {m.ambientPreset ? ` | ambient=${m.ambientPreset}` : ''}
                        {m.paletteSource
                          ? ` | palette=${m.paletteBackground || '?'}/${m.palettePrimary || '?'}/${m.paletteSecondary || '?'} (source: ${m.paletteSource})`
                          : ''}
                        {m.productSource
                          ? ` | product=${m.productName || 'none'} (source: ${m.productSource})`
                          : ''}
                        {m.badgeCount !== undefined ? ` | badges=${m.badgeCount}` : ''}
                        {m.hasCaptionOverlay !== undefined ? ` | captionPill=${m.hasCaptionOverlay ? 'yes' : 'no'}` : ''} | License: {m.license}
                        {m.statusReason ? ` (${m.statusReason})` : ''}
                      </div>
                    ))}
                  </div>
                )}

                {(() => {
                  const subChunks = production.timelineItems.filter((it) => it.type === 'subtitle');
                  if (subChunks.length === 0) return null;
                  return (
                    <details
                      data-testid="demo-caption-chunks"
                      className="rounded bg-slate-950/60 px-2.5 py-1.5 text-[11px] font-mono text-slate-300"
                    >
                      <summary className="cursor-pointer text-cyan-300">
                        Caption Phrases ({subChunks.length})
                      </summary>
                      <div className="mt-1.5 space-y-1 max-h-48 overflow-y-auto">
                        {subChunks.map((sub, idx) => {
                          const endSec = sub.start + sub.duration;
                          const wc = String(sub.content || '').trim().split(/\s+/).filter(Boolean).length;
                          return (
                            <div key={sub.id} data-testid={`demo-caption-chunk-${idx}`}>
                              C{idx + 1} [{sub.start.toFixed(2)}s→{endSec.toFixed(2)}s] ({wc}w) | {sub.content}
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  );
                })()}

                {production.preExportAudit.errors.map((err, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 rounded bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-rose-200"
                  >
                    <span>
                      <code className="mr-1.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-mono text-rose-300">
                        {err.issue.code}
                      </code>
                      {err.issue.message}
                    </span>
                    {err.issue.suggestedFocusRegion && (
                      <button
                        type="button"
                        data-testid={`demo-fix-clip-${i}`}
                        onClick={() => {
                          const sug = err.issue.suggestedFocusRegion!;
                          const hitsEdge =
                            sug.x <= 0.5 ||
                            sug.y <= 0.5 ||
                            sug.x + sug.width >= 99.5 ||
                            sug.y + sug.height >= 99.5;
                          const targetId = err.shotId.replace(/_part[12]$/, '');
                          updateShot(targetId, {
                            focusRegion: sug,
                            hasExplicitFocusCrop: true,
                            hasManualFocusCrop: true,
                            snapToDetectedBounds: true,
                            ...(hitsEdge ? { cameraMove: 'hold' } : {}),
                          });
                        }}
                        className="shrink-0 rounded bg-cyan-500 px-2 py-0.5 text-[11px] font-semibold text-slate-950"
                      >
                        Auto-Pad
                      </button>
                    )}
                  </div>
                ))}

                {production.preExportAudit.warnings.map((w, i) => (
                  <div key={i} className="text-[11px] text-amber-200">
                    Warning: {w.issue.message}
                  </div>
                ))}
              </section>
            )}

            {production && production.usedStockItems.length > 0 && (
              <section
                data-testid="demo-stock-used-list"
                className="rounded-xl border border-cyan-500/30 bg-slate-900/70 p-3 space-y-2 text-[11px] text-slate-200"
              >
                <div className="font-semibold text-white">
                  Pixabay Stock Media Used ({production.usedStockItems.length})
                </div>
                <div className="space-y-2">
                  {production.usedStockItems.map((item) => (
                    <div
                      key={`${item.sceneNumber}_${item.candidate.id}`}
                      className="flex items-start gap-2.5 rounded-lg bg-slate-950/70 border border-slate-800 p-2"
                    >
                      {item.candidate.thumbnailUrl && (
                        <img
                          src={item.candidate.thumbnailUrl}
                          alt={item.candidate.title}
                          className="w-12 h-9 object-cover rounded border border-slate-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-cyan-200 truncate">
                            S{item.sceneNumber} ({item.role}): {item.candidate.title}
                          </span>
                          <a
                            href={item.candidate.sourcePageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-400 hover:underline shrink-0"
                          >
                            Pixabay <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                        <div className="text-slate-400">
                          {item.candidate.mediaType === 'video' ? 'Stock Video (<6s)' : 'Stock Photo'} ·{' '}
                          {item.clipMode} · {item.appliedDurationSec.toFixed(2)}s ·{' '}
                          {item.candidate.license}
                        </div>
                        {item.candidate.safetyReason && (
                          <div className="text-emerald-300/90">
                            Safety ({item.candidate.safetyMethod}): {item.candidate.safetyReason}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {(providerLogs.length > 0 || sfxStatus !== 'Idle') && (
              <section
                data-testid="demo-provider-cost-panel"
                className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-1 text-[11px] font-mono text-slate-300"
              >
                <div className="font-semibold text-white">
                  Provider Log & Cost ($
                  {providerLogs.reduce((acc, l) => acc + l.costUsd, 0).toFixed(6)} total)
                </div>
                {providerLogs.map((l) => (
                  <div key={l.id}>
                    [{l.step.toUpperCase()}] {l.provider} | {l.model} | {l.tokensOrChars} | $
                    {l.costUsd.toFixed(6)} | {l.status} ({l.detail})
                  </div>
                ))}
                <div>[SFX] {sfxStatus}</div>
              </section>
            )}

            {/* Official WebCodecs Export & Studio Handoff Controls */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  data-testid="demo-export-btn"
                  disabled={!production || !production.preExportAudit.passed || isExporting || isOpeningInStudio}
                  onClick={handleExportMp4}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-45 disabled:cursor-not-allowed transition"
                >
                  <Sparkles className="w-4 h-4" />
                  {isExporting ? `Exporting MP4 (${exportProgress}%)...` : 'Export Vertical/HD MP4 (WebCodecs)'}
                </button>

                <button
                  type="button"
                  data-testid="demo-open-in-studio-btn"
                  disabled={!production || !production.preExportAudit.passed || isExporting || isOpeningInStudio}
                  onClick={handleOpenInStudio}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-amber-400/50 bg-amber-500/15 px-4 py-2.5 text-sm font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-45 disabled:cursor-not-allowed transition"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  {uiLocale === 'ar'
                    ? isOpeningInStudio
                      ? 'جارٍ الحفظ والفتح...'
                      : 'افتح في الاستوديو'
                    : isOpeningInStudio
                      ? 'Saving & Opening...'
                      : 'افتح في الاستوديو'}
                </button>
              </div>

              {handoffError && (
                <div
                  data-testid="demo-handoff-error"
                  className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-200"
                >
                  {handoffError}
                </div>
              )}

              {isExporting && (
                <div className="text-xs text-slate-300 text-center font-mono">
                  {exportStage}
                </div>
              )}

              {exportError && (
                <div
                  data-testid="demo-export-error"
                  className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-200"
                >
                  {exportError}
                </div>
              )}

              {exportedMp4Url && (
                <a
                  href={exportedMp4Url}
                  download={`${title.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'voice_led_demo'}.mp4`}
                  data-testid="demo-download-link"
                  className="flex items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                >
                  <span className="flex items-center gap-1.5">
                    <Download className="w-4 h-4" />
                    Download Exported MP4 ({Math.round(exportedFileSize / 1024)} KB)
                  </span>
                  <span className="font-mono text-emerald-300">{aspectRatio}</span>
                </a>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
