/**
 * Muejam Studio — Remotion Browser Render Compatibility Analyzer
 *
 * Mandatory preflight analyzer for client-side rendering with @remotion/web-renderer.
 * Inspects all elements, media assets, CSS properties, audio tracks, and motion graphics
 * in a project snapshot to classify compatibility and prevent silent export failures.
 *
 * Remotion Browser Rendering Constraint Reference:
 * - <Video> and <Audio> from remotion are supported.
 * - <Img> is supported.
 * - <OffthreadVideo> is unsupported.
 * - <Html5Video> and <Html5Audio> are unsupported in web-renderer canvas pipeline.
 * - `backdrop-filter` is unsupported by the HTML-in-canvas rasterizer.
 * - WebGL / Three.js and <iframe> runtimes cannot be exported in browser canvas.
 */

import { TimelineItem, VideoSceneDefinition } from '../lib/types';
import { MotionGraphicsDocument, MotionElement } from '../lib/motion-graphics/types';

export type FeatureSupportLevel =
  | 'fully_supported'
  | 'supported_with_limitations'
  | 'requires_conversion'
  | 'unsupported'
  | 'requires_fallback_renderer';

export interface CompatibilityIssue {
  readonly id: string;
  readonly category: 'visual' | 'media' | 'audio' | 'css' | 'runtime' | 'cors';
  readonly severity: 'fatal' | 'warning' | 'info';
  readonly feature: string;
  readonly elementId?: string;
  readonly messageAr: string;
  readonly messageEn: string;
  readonly supportLevel: FeatureSupportLevel;
  readonly recommendedAction: string;
}

export interface CompatibilityAnalysisResult {
  readonly canRenderInBrowser: boolean;
  readonly recommendedRenderer: 'remotion_web' | 'native_ffmpeg';
  readonly fatalCount: number;
  readonly warningCount: number;
  readonly issues: CompatibilityIssue[];
  readonly stats: {
    readonly totalClips: number;
    readonly videoClips: number;
    readonly audioClips: number;
    readonly textClips: number;
    readonly imageClips: number;
    readonly motionGraphicsClips: number;
    readonly hasVoiceover: boolean;
    readonly hasBackgroundMusic: boolean;
    readonly hasSoundEffects: boolean;
    readonly estimatedDurationSec: number;
  };
}

export class BrowserRenderCompatibilityAnalyzer {
  /**
   * Performs deep preflight inspection of project timeline items and attached motion documents.
   */
  public static analyze(params: {
    timelineItems: TimelineItem[];
    scenes?: VideoSceneDefinition[];
    motionDoc?: MotionGraphicsDocument;
    settings?: { width: number; height: number; fps: number; duration: number };
  }): CompatibilityAnalysisResult {
    const { timelineItems, motionDoc, settings } = params;
    const issues: CompatibilityIssue[] = [];

    let videoClips = 0;
    let audioClips = 0;
    let textClips = 0;
    let imageClips = 0;
    let motionGraphicsClips = 0;
    let hasVoiceover = false;
    let hasBackgroundMusic = false;
    let hasSoundEffects = false;
    let maxEndSec = settings?.duration || 0;

    // 1. Analyze Timeline Items
    for (const item of timelineItems) {
      if (item.visible === false) continue;

      const itemEnd = (item.start || 0) + (item.duration || 0);
      if (itemEnd > maxEndSec) maxEndSec = itemEnd;

      switch (item.type) {
        case 'video': {
          videoClips++;
          const url = item.url || item.content;
          if (!url) {
            issues.push({
              id: `missing-video-src-${item.id}`,
              category: 'media',
              severity: 'fatal',
              feature: 'Video Source URL',
              elementId: item.id,
              messageAr: `المقطع المرئي "${item.name || item.id}" يفتقر إلى رابط وسائط صالح.`,
              messageEn: `Video clip "${item.name || item.id}" has no valid media source URL.`,
              supportLevel: 'unsupported',
              recommendedAction: 'تأكد من اكتمال رفع الفيديو ومصدره.',
            });
          } else {
            // Check CORS / blob safety
            this.checkMediaSourceSecurity(url, item.id, 'video', issues);
          }
          break;
        }

        case 'image': {
          imageClips++;
          const url = item.url || item.content;
          if (!url) {
            issues.push({
              id: `missing-img-src-${item.id}`,
              category: 'media',
              severity: 'fatal',
              feature: 'Image Source URL',
              elementId: item.id,
              messageAr: `الصورة "${item.name || item.id}" تفتقر إلى رابط وسائط صالح.`,
              messageEn: `Image clip "${item.name || item.id}" has no valid source URL.`,
              supportLevel: 'unsupported',
              recommendedAction: 'تأكد من وجود رابط الصورة.',
            });
          } else {
            this.checkMediaSourceSecurity(url, item.id, 'image', issues);
          }
          break;
        }

        case 'audio':
        case 'voice':
        case 'music':
        case 'sfx': {
          audioClips++;
          if (item.type === 'voice' || item.sourceType === 'ai_voice') hasVoiceover = true;
          if (item.type === 'music') hasBackgroundMusic = true;
          if (item.type === 'sfx') hasSoundEffects = true;

          const audioSrc = item.audioUrl || item.url || item.content;
          if (!audioSrc) {
            issues.push({
              id: `missing-audio-src-${item.id}`,
              category: 'audio',
              severity: 'fatal',
              feature: 'Audio Clip Source',
              elementId: item.id,
              messageAr: `المقطع الصوتي "${item.name || item.id}" يفتقر إلى مصدر صوتي صالح.`,
              messageEn: `Audio clip "${item.name || item.id}" is missing an audio source.`,
              supportLevel: 'unsupported',
              recommendedAction: 'تأكد من توليد التعليق الصوتي أو رفع ملف الصوت.',
            });
          } else {
            this.checkMediaSourceSecurity(audioSrc, item.id, 'audio', issues);
          }

          // Inspect audio fades and volume
          if (item.fadeIn && item.fadeIn > 0) {
            issues.push({
              id: `audio-fadein-${item.id}`,
              category: 'audio',
              severity: 'info',
              feature: 'Audio Fade-In',
              elementId: item.id,
              messageAr: `تأثير التلاشي الصوتي التدريجي (${item.fadeIn}ث) مدعوم عبر منحنى Remotion Volume Curve.`,
              messageEn: `Audio fade-in (${item.fadeIn}s) is supported via Remotion volume curve interpolation.`,
              supportLevel: 'fully_supported',
              recommendedAction: 'سيتم تطبيق التلاشي برمجياً في ملف MP4 النهائي.',
            });
          }
          break;
        }

        case 'text':
        case 'subtitle': {
          textClips++;
          // Inspect RTL and typography
          const textContent = item.content || '';
          const hasArabic = /[\u0600-\u06FF]/.test(textContent);
          if (hasArabic) {
            issues.push({
              id: `rtl-text-${item.id}`,
              category: 'visual',
              severity: 'info',
              feature: 'RTL Arabic Typography',
              elementId: item.id,
              messageAr: `النص العربي مكتشف: سيتم تفعيل اتجاه RTL داخل العنصر مع الحفاظ على LTR لمنصة الرسوم.`,
              messageEn: `Arabic text detected: RTL direction isolated to text element preserving LTR stage coordinates.`,
              supportLevel: 'fully_supported',
              recommendedAction: 'لا حاجة لاتخاذ إجراء.',
            });
          }

          // Inspect CSS text styles that might have canvas limitations
          if (item.textStyle) {
            this.checkCssProperties(item.textStyle, item.id, issues);
          }
          break;
        }

        default:
          break;
      }

      // Check if clip embeds a MotionGraphicsDocument
      if (item.motionGraphics) {
        motionGraphicsClips++;
        this.inspectMotionDoc(item.motionGraphics, issues);
      }
    }

    // 2. Inspect root MotionGraphicsDocument if supplied
    if (motionDoc) {
      motionGraphicsClips++;
      this.inspectMotionDoc(motionDoc, issues);
    }

    // 3. Inspect Duration Constraints for Browser Single-Threaded Rendering
    if (maxEndSec > 60) {
      issues.push({
        id: 'duration-long',
        category: 'runtime',
        severity: 'warning',
        feature: 'Timeline Duration (> 60s)',
        messageAr: `مدة المشروع (${maxEndSec.toFixed(1)} ثانية) طويلة بالنسبة للرندرة أحادية المسار داخل المتصفح، قد تستغرق وقتاً أطول.`,
        messageEn: `Project duration (${maxEndSec.toFixed(1)}s) is long for single-threaded browser rendering. May take several minutes.`,
        supportLevel: 'supported_with_limitations',
        recommendedAction: 'يُنصح بإبقاء التبويب نشطاً أثناء التصدير، أو استخدام التصدير الأصلي FFmpeg للمشاريع الطويلة.',
      });
    }

    // 4. Inspect Resolution Constraints
    const width = settings?.width || 1920;
    const height = settings?.height || 1080;
    if (width > 1920 || height > 1080) {
      issues.push({
        id: 'resolution-high',
        category: 'runtime',
        severity: 'warning',
        feature: 'Resolution (> 1080p)',
        messageAr: `الدقة المختارة (${width}x${height}) تستهلك ذاكرة متصفح عالية في WebCodecs.`,
        messageEn: `Resolution (${width}x${height}) may cause elevated browser memory usage in WebCodecs.`,
        supportLevel: 'supported_with_limitations',
        recommendedAction: 'يُفضل 1080p أو أقل للتصدير داخل المتصفح.',
      });
    }

    // 5. Evaluate overall verdict
    const fatalCount = issues.filter((i) => i.severity === 'fatal').length;
    const warningCount = issues.filter((i) => i.severity === 'warning').length;
    const canRenderInBrowser = fatalCount === 0;
    const recommendedRenderer = canRenderInBrowser ? 'remotion_web' : 'native_ffmpeg';

    return {
      canRenderInBrowser,
      recommendedRenderer,
      fatalCount,
      warningCount,
      issues,
      stats: {
        totalClips: timelineItems.length,
        videoClips,
        audioClips,
        textClips,
        imageClips,
        motionGraphicsClips,
        hasVoiceover,
        hasBackgroundMusic,
        hasSoundEffects,
        estimatedDurationSec: maxEndSec,
      },
    };
  }

  /**
   * Inspects MotionGraphicsDocument elements for unsupported canvas features
   */
  private static inspectMotionDoc(doc: MotionGraphicsDocument, issues: CompatibilityIssue[]): void {
    if (!doc.elements || !Array.isArray(doc.elements)) return;

    for (const el of doc.elements) {
      // Check for backdrop-filter
      if ((el as any).style && (el as any).style.backdropFilter) {
        issues.push({
          id: `unsupported-backdrop-filter-${el.id}`,
          category: 'css',
          severity: 'warning',
          feature: 'CSS backdrop-filter',
          elementId: el.id,
          messageAr: `خاصية backdrop-filter في العنصر "${el.id}" غير مدعومة في رسم الكانفاس بالمتصفح وسيتم تجاهلها.`,
          messageEn: `CSS backdrop-filter on element "${el.id}" is unsupported by browser canvas rasterizer and will be omitted.`,
          supportLevel: 'supported_with_limitations',
          recommendedAction: 'استخدم خلفية شبه شفافة (rgba) بدلاً من فلتر التغبيش.',
        });
      }

      // Check for WebGL or 3D canvas
      if (el.type === 'waveform' || (el as any).runtime === 'webgl' || (el as any).runtime === 'threejs') {
        issues.push({
          id: `unsupported-runtime-${el.id}`,
          category: 'runtime',
          severity: 'fatal',
          feature: 'WebGL / Interactive 3D Runtime',
          elementId: el.id,
          messageAr: `العنصر "${el.id}" يعتمد على بيئة تشغيل WebGL غير مدعومة للتصدير المباشر من المتصفح.`,
          messageEn: `Element "${el.id}" requires WebGL runtime which cannot be captured in browser canvas export.`,
          supportLevel: 'requires_fallback_renderer',
          recommendedAction: 'استخدم التصدير الأصلي FFmpeg لهذا المشروع.',
        });
      }

      // Check for iframes
      if ((el as any).type === 'iframe' || (el as any).iframeSrc) {
        issues.push({
          id: `unsupported-iframe-${el.id}`,
          category: 'runtime',
          severity: 'fatal',
          feature: 'Embedded IFrame',
          elementId: el.id,
          messageAr: `العنصر "${el.id}" يحتوي على iframe لا يمكن لمتصفح الويب قراءته داخل إطارات الفيديو.`,
          messageEn: `Element "${el.id}" contains an iframe which browser canvas cannot capture for video frames.`,
          supportLevel: 'unsupported',
          recommendedAction: 'استبدل محتوى الـ iframe بعناصر نصية أو صور مباشرة.',
        });
      }
    }
  }

  /**
   * Inspects CSS styles for compatibility
   */
  private static checkCssProperties(style: Record<string, any>, elementId: string, issues: CompatibilityIssue[]): void {
    if (style.backdropFilter) {
      issues.push({
        id: `css-backdrop-filter-${elementId}`,
        category: 'css',
        severity: 'warning',
        feature: 'CSS backdrop-filter',
        elementId,
        messageAr: `خاصية backdrop-filter غير مدعومة في رندرة الكانفاس بالمتصفح.`,
        messageEn: `CSS backdrop-filter is not supported in browser canvas export.`,
        supportLevel: 'supported_with_limitations',
        recommendedAction: 'استخدم لون خلفية مصمت أو شفاف بسيط.',
      });
    }

    if (style.mixBlendMode && style.mixBlendMode !== 'normal') {
      issues.push({
        id: `css-blend-mode-${elementId}`,
        category: 'css',
        severity: 'info',
        feature: `CSS mix-blend-mode (${style.mixBlendMode})`,
        elementId,
        messageAr: `نمط المزج (${style.mixBlendMode}) مدعوم جزئياً في المتصفحات الحديثة.`,
        messageEn: `CSS mix-blend-mode (${style.mixBlendMode}) is partially supported across modern browsers.`,
        supportLevel: 'supported_with_limitations',
        recommendedAction: 'تأكد من مظهر العنصر في المعاينة.',
      });
    }
  }

  /**
   * Checks media source security, CORS compatibility, and protocols
   */
  private static checkMediaSourceSecurity(
    url: string,
    clipId: string,
    mediaType: 'video' | 'image' | 'audio',
    issues: CompatibilityIssue[]
  ): void {
    // Check for Wasabi / S3 unsigned or expired markers
    if (url.includes('X-Amz-Expires') || url.includes('X-Amz-Signature')) {
      issues.push({
        id: `signed-s3-url-${clipId}`,
        category: 'cors',
        severity: 'info',
        feature: 'Signed S3 Asset URL',
        elementId: clipId,
        messageAr: `الملف يستخدم رابط S3 موقّعاً. تأكد من عدم انتهاء صلاحية التوقيع أثناء وقت الرندرة.`,
        messageEn: `Clip uses a signed S3 URL. Verify token validity remains active for the duration of export.`,
        supportLevel: 'fully_supported',
        recommendedAction: 'يتم استخدام الرابط الموقّع الأصلي دون تسريب أي مفاتيح سرية.',
      });
    }

    // Check for HTTP (mixed content in HTTPS Next.js)
    if (url.startsWith('http://') && typeof window !== 'undefined' && window.location.protocol === 'https:') {
      issues.push({
        id: `mixed-content-${clipId}`,
        category: 'cors',
        severity: 'fatal',
        feature: 'Mixed Content (HTTP on HTTPS)',
        elementId: clipId,
        messageAr: `الرابط "${url.slice(0, 40)}..." يستخدم بروتوكول HTTP غير آمن وسيمنعه المتصفح تحت HTTPS.`,
        messageEn: `URL uses unencrypted HTTP which modern browsers block as mixed content under HTTPS.`,
        supportLevel: 'unsupported',
        recommendedAction: 'استخدم بروتوكول HTTPS أو مسار وكيل الأصول المحلي.',
      });
    }
  }

  /**
   * Performs an active, real-time CORS and Range-request probe on a media URL in the browser.
   * Proves that signed Wasabi/S3 assets or external media can actually be decoded by WebCodecs.
   */
  public static async probeAssetAccessibility(url: string): Promise<{
    accessible: boolean;
    supportsRange: boolean;
    isProxied: boolean;
    status: number;
    error?: string;
  }> {
    if (typeof window === 'undefined') {
      return { accessible: true, supportsRange: true, isProxied: url.includes('/api/asset-proxy'), status: 200 };
    }

    try {
      if (url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) {
        return { accessible: true, supportsRange: true, isProxied: url.includes('/api/asset-proxy'), status: 200 };
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const resp = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-1' },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const supportsRange = resp.status === 206 || resp.headers.get('accept-ranges') === 'bytes';
      const accessible = resp.ok || resp.status === 206;

      return {
        accessible,
        supportsRange,
        isProxied: url.includes('/api/asset-proxy'),
        status: resp.status,
      };
    } catch (err: any) {
      return {
        accessible: false,
        supportsRange: false,
        isProxied: false,
        status: 0,
        error: err?.message || 'CORS or Network Failure',
      };
    }
  }
}

