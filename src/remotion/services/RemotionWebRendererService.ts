/**
 * Muejam Studio — Remotion Web Renderer Service
 *
 * Drives client-side browser video rendering using official @remotion/web-renderer.
 * Supports:
 * - Pre-flight Compatibility Analyzer (canRenderMediaOnWeb) to avoid silent failures
 * - MP4 container with H.264 video and AAC audio
 * - Real-time progress tracking (frames, percentage, ETA)
 * - Cancellation via AbortSignal
 * - Progressive blob generation and download
 */

import {
  canRenderMediaOnWeb,
  renderMediaOnWeb,
  CanRenderMediaOnWebResult,
  RenderMediaOnWebProgress,
  WebRendererVideoCodec,
  WebRendererAudioCodec,
  WebRendererContainer,
} from '@remotion/web-renderer';
import { MotionGraphicsDocument } from '../../lib/motion-graphics/types';
import { MotionGraphicsToRemotionAdapter } from '../adapters/MotionGraphicsToRemotionAdapter';
import { MotionGraphicsRemotionComposition } from '../compositions/MotionGraphicsRemotionComposition';

export interface WebExportOptions {
  document: MotionGraphicsDocument;
  container?: WebRendererContainer;
  videoCodec?: WebRendererVideoCodec;
  audioCodec?: WebRendererAudioCodec;
  onProgress?: (progress: RenderMediaOnWebProgress) => void;
  signal?: AbortSignal;
}

export interface WebExportResult {
  blob: Blob;
  url: string;
  durationMs: number;
  totalFrames: number;
}

export class RemotionWebRendererService {
  /**
   * Pre-flight Compatibility Analyzer:
   * Inspects browser WebCodecs, WebGL, codec support, and container compatibility.
   * Prevents users from silently producing corrupt or broken videos.
   */
  public static async checkCompatibility(params?: {
    width?: number;
    height?: number;
    container?: WebRendererContainer;
    videoCodec?: WebRendererVideoCodec;
    audioCodec?: WebRendererAudioCodec;
  }): Promise<CanRenderMediaOnWebResult> {
    const width = params?.width || 1920;
    const height = params?.height || 1080;
    const container = params?.container || 'mp4';
    const videoCodec = params?.videoCodec || 'h264';
    const audioCodec = params?.audioCodec || 'aac';

    try {
      return await canRenderMediaOnWeb({
        width,
        height,
        container,
        videoCodec,
        audioCodec,
      });
    } catch (err: any) {
      return {
        canRender: false,
        issues: [
          {
            type: 'webcodecs-unavailable',
            message: err?.message || 'WebCodecs or browser rendering environment is unavailable.',
            severity: 'error',
          },
        ],
        resolvedVideoCodec: null,
        resolvedAudioCodec: null,
        resolvedOutputTarget: null as any,
      };
    }
  }

  /**
   * Executes in-browser media rendering via renderMediaOnWeb().
   * Warning: Browser rendering runs on the main/worker single thread and
   * may throttle in background tabs. Designed for short clips (5s-15s).
   */
  public static async renderVideo(options: WebExportOptions): Promise<WebExportResult> {
    const startTime = performance.now();
    const adapterResult = MotionGraphicsToRemotionAdapter.adapt(options.document);
    const { config, props } = adapterResult;

    const container = options.container || 'mp4';
    const videoCodec = options.videoCodec || 'h264';
    const audioCodec = options.audioCodec || 'aac';

    // 1. Run compatibility check before starting
    const compat = await this.checkCompatibility({
      width: config.width,
      height: config.height,
      container,
      videoCodec,
      audioCodec,
    });

    const fatalIssues = compat.issues.filter((i) => i.severity === 'error');
    if (fatalIssues.length > 0) {
      throw new Error(
        `Browser environment incompatible for export: ${fatalIssues.map((i) => i.message).join(' | ')}`
      );
    }

    // 2. Invoke official renderMediaOnWeb
    const { getBlob } = await renderMediaOnWeb({
      composition: {
        component: MotionGraphicsRemotionComposition as any,
        durationInFrames: config.durationInFrames,
        fps: config.fps,
        width: config.width,
        height: config.height,
        id: config.id,
        defaultProps: props,
      },
      inputProps: props,
      container,
      videoCodec,
      audioCodec,
      signal: options.signal || null,
      onProgress: options.onProgress || null,
      preferredEffectBackend: 'auto',
      hardwareAcceleration: 'prefer-hardware',
      pageResponsiveness: 'medium',
      licenseKey: null,
    });

    // 3. Extract final Blob and create object URL
    const blob = await getBlob();
    const url = URL.createObjectURL(blob);
    const durationMs = Math.round(performance.now() - startTime);

    return {
      blob,
      url,
      durationMs,
      totalFrames: config.durationInFrames,
    };
  }

  /**
   * Convenience helper to trigger immediate browser file download.
   */
  public static triggerDownload(blobUrl: string, filename = 'muejam-remotion-export.mp4') {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
}
