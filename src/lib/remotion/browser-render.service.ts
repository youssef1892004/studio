/**
 * Muejam Studio — Browser Render Service (Phase 2 POC)
 *
 * Dedicated client-only browser video rendering service powered by official @remotion/web-renderer.
 * Executes WebCodecs + Mediabunny in-browser MP4 export with:
 * - Dynamic lazy-loading of @remotion/web-renderer (Zero server-side bundle pollution)
 * - Browser capability preflight (canRenderMediaOnWeb)
 * - Project document compatibility inspection (BrowserRenderCompatibilityAnalyzer)
 * - Real-time frame & percentage progress with ETA
 * - AbortSignal cancellation & resource cleanup
 * - Progressive MP4 blob delivery and safe browser download
 */

'use client';

import { TimelineItem } from '../types';
import { MotionGraphicsDocument } from '../motion-graphics/types';
import { ProjectToRemotionAdapter } from '../../remotion/adapters/ProjectToRemotionAdapter';
import { MuejamRemotionComposition } from '../../remotion/compositions/MuejamRemotionComposition';
import {
  BrowserRenderCompatibilityAnalyzer,
  CompatibilityAnalysisResult,
} from '../../remotion/browser-render-compatibility';
import { RemotionProjectCompositionProps } from '../../remotion/types/project-render.types';

export interface BrowserRenderProgress {
  renderedFrames: number;
  encodedFrames: number;
  totalFrames: number;
  progress: number; // 0..1
  percent: number; // 0..100
  renderEstimatedTime: number; // Seconds remaining
  phase: 'preparing' | 'checking_compat' | 'rendering' | 'finalizing' | 'completed' | 'cancelled' | 'failed';
}

export interface BrowserRenderOptions {
  timelineItems?: TimelineItem[];
  motionDoc?: MotionGraphicsDocument;
  projectId?: string;
  title?: string;
  settings?: {
    width?: number;
    height?: number;
    fps?: number;
    duration?: number;
    background?: string;
  };
  onProgress?: (progress: BrowserRenderProgress) => void;
  signal?: AbortSignal;
}

export interface BrowserRenderResult {
  blob: Blob;
  url: string;
  durationMs: number;
  totalFrames: number;
  fileSizeBytes: number;
  width: number;
  height: number;
  fps: number;
}

export class BrowserRenderService {
  /**
   * Evaluates browser hardware and codec capabilities using official canRenderMediaOnWeb
   */
  public static async checkBrowserCapabilities(params?: {
    width?: number;
    height?: number;
    container?: 'mp4' | 'webm' | 'mkv';
    videoCodec?: any;
    audioCodec?: any;
    scale?: number;
    muted?: boolean;
  }): Promise<{
    canRender: boolean;
    issues: Array<{ message: string; severity: string }>;
    videoCodec: string | null;
    audioCodec: string | null;
  }> {
    if (typeof window === 'undefined') {
      return {
        canRender: false,
        issues: [{ message: 'Browser rendering is only available in browser environments.', severity: 'error' }],
        videoCodec: null,
        audioCodec: null,
      };
    }

    try {
      // Lazy load web-renderer
      const { canRenderMediaOnWeb } = await import('@remotion/web-renderer');
      const res = await canRenderMediaOnWeb({
        width: params?.width || 1920,
        height: params?.height || 1080,
        container: (params?.container as any) || 'mp4',
        videoCodec: (params?.videoCodec as any) || 'h264',
        audioCodec: (params?.audioCodec as any) || 'aac',
        scale: params?.scale,
        muted: params?.muted,
      });

      return {
        canRender: res.canRender,
        issues: res.issues.map((i) => ({ message: i.message, severity: i.severity })),
        videoCodec: res.resolvedVideoCodec,
        audioCodec: res.resolvedAudioCodec,
      };
    } catch (err: any) {
      return {
        canRender: false,
        issues: [{ message: err?.message || 'Failed to initialize WebCodecs inspection.', severity: 'error' }],
        videoCodec: null,
        audioCodec: null,
      };
    }
  }

  /**
   * Preflight compatibility inspection for project items
   */
  public static analyzeCompatibility(options: BrowserRenderOptions): CompatibilityAnalysisResult {
    return BrowserRenderCompatibilityAnalyzer.analyze({
      timelineItems: options.timelineItems || [],
      motionDoc: options.motionDoc,
      settings: {
        width: options.settings?.width || 1920,
        height: options.settings?.height || 1080,
        fps: options.settings?.fps || 30,
        duration: options.settings?.duration || 0,
      },
    });
  }

  /**
   * Renders the project directly to an MP4 Blob in the browser
   */
  public static async renderProjectToMp4(options: BrowserRenderOptions): Promise<BrowserRenderResult> {
    if (typeof window === 'undefined') {
      throw new Error('BrowserRenderService must be executed in a browser client environment.');
    }

    const startTime = performance.now();
    const updateProgress = (phase: BrowserRenderProgress['phase'], extra?: Partial<BrowserRenderProgress>) => {
      options.onProgress?.({
        renderedFrames: extra?.renderedFrames || 0,
        encodedFrames: extra?.encodedFrames || 0,
        totalFrames: extra?.totalFrames || 0,
        progress: extra?.progress || 0,
        percent: Math.round((extra?.progress || 0) * 100),
        renderEstimatedTime: extra?.renderEstimatedTime || 0,
        phase,
      });
    };

    updateProgress('preparing');

    // 1. Adapt project items to Remotion snapshot
    const projectProps: RemotionProjectCompositionProps = ProjectToRemotionAdapter.adapt({
      projectId: options.projectId,
      title: options.title,
      timelineItems: options.timelineItems || [],
      motionDoc: options.motionDoc,
      settings: {
        width: options.settings?.width || 1920,
        height: options.settings?.height || 1080,
        fps: options.settings?.fps || 30,
        duration: options.settings?.duration,
        background: options.settings?.background,
      },
    });

    const { width, height, fps, durationInFrames } = projectProps;

    // 2. Preflight Compatibility Analysis
    updateProgress('checking_compat');
    const compat = this.analyzeCompatibility(options);
    if (!compat.canRenderInBrowser) {
      const fatalErrors = compat.issues.filter((i) => i.severity === 'fatal').map((i) => i.messageAr).join(' | ');
      throw new Error(`تعذر التصدير من المتصفح لوجود عناصر غير متوافقة: ${fatalErrors}`);
    }

    // 2.5 Pre-warm unique visual image URLs so late-mounting scene plates hit warm browser cache instead of stalling delayRender()
    if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
      const urlsToWarm = new Set<string>();
      const pushUrl = (raw?: unknown) => {
        if (typeof raw !== 'string') return;
        const trimmed = raw.trim();
        if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return;
        if (/^https?:\/\//i.test(trimmed) && !trimmed.startsWith(window.location.origin)) {
          urlsToWarm.add(`/api/asset-proxy?url=${encodeURIComponent(trimmed)}`);
        } else {
          urlsToWarm.add(trimmed);
        }
      };

      for (const item of projectProps.visualItems || []) {
        if (item.type === 'image') pushUrl(item.src);
        const docElements = item.motionDoc?.elements || [];
        for (const el of docElements) {
          const anyEl = el as unknown as { type?: string; src?: string; props?: { src?: string } };
          if (anyEl.type === 'image' || anyEl.type === 'logo') {
            pushUrl(anyEl.props?.src ?? anyEl.src);
          }
        }
      }

      const uniqueUrls = Array.from(urlsToWarm);
      const concurrency = 4;
      for (let i = 0; i < uniqueUrls.length; i += concurrency) {
        const batch = uniqueUrls.slice(i, i + concurrency);
        await Promise.all(
          batch.map(
            (url) =>
              new Promise<void>((resolve) => {
                const img = new Image();
                let settled = false;
                const done = () => {
                  if (settled) return;
                  settled = true;
                  resolve();
                };
                const timer = setTimeout(done, 10000);
                img.onload = () => {
                  clearTimeout(timer);
                  if (typeof img.decode === 'function') {
                    img.decode().catch(() => undefined).finally(done);
                  } else {
                    done();
                  }
                };
                img.onerror = () => {
                  clearTimeout(timer);
                  done();
                };
                img.src = url;
              })
          )
        );
      }
    }

    // 3. Lazy-load official @remotion/web-renderer
    const { renderMediaOnWeb } = await import('@remotion/web-renderer');

    // 4. Start Render
    updateProgress('rendering', { totalFrames: durationInFrames });

    const result = await renderMediaOnWeb({
      composition: {
        id: 'muejam-project-render',
        component: MuejamRemotionComposition as any,
        durationInFrames,
        fps,
        width,
        height,
        defaultProps: projectProps,
        calculateMetadata: null,
      },
      inputProps: projectProps,
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      muted: false,
      pageResponsiveness: 'medium',
      preferredEffectBackend: 'auto',
      hardwareAcceleration: 'no-preference',
      signal: options.signal || null,
      onProgress: (p) => {
        updateProgress('rendering', {
          renderedFrames: p.renderedFrames,
          encodedFrames: p.encodedFrames,
          totalFrames: durationInFrames,
          progress: p.progress,
          renderEstimatedTime: p.renderEstimatedTime,
        });
      },
    });

    // 5. Finalizing MP4
    updateProgress('finalizing', {
      renderedFrames: durationInFrames,
      encodedFrames: durationInFrames,
      totalFrames: durationInFrames,
      progress: 0.99,
    });

    const blob = await result.getBlob();
    const url = URL.createObjectURL(blob);
    const durationMs = Math.round(performance.now() - startTime);

    updateProgress('completed', {
      renderedFrames: durationInFrames,
      encodedFrames: durationInFrames,
      totalFrames: durationInFrames,
      progress: 1.0,
    });

    return {
      blob,
      url,
      durationMs,
      totalFrames: durationInFrames,
      fileSizeBytes: blob.size,
      width,
      height,
      fps,
    };
  }

  /**
   * Helper to trigger native browser download of the rendered video
   */
  public static triggerDownload(blobOrUrl: Blob | string, filename = 'muejam-render.mp4'): void {
    if (typeof window === 'undefined') return;

    const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    if (typeof blobOrUrl !== 'string') {
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  }
}

