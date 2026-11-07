/**
 * Muejam Studio — Reference-Guided AI Video Generation
 * Efficient Browser-Side Video Frame Sampling & Contact Sheet Generator
 */

import { ContactSheetResult, ExtractedVideoFrame } from './reference-style-types';

export interface VideoExtractionOptions {
  sampleCount?: number; // Default 8-10 frames
  targetFramesCount?: number; // Alias for sampleCount
  frameWidth?: number; // Target frame width, default 480px
  maxWidth?: number; // Alias for frameWidth
  maxHeight?: number;
  contactSheetCols?: number;
  quality?: number; // JPEG quality, default 0.82
  onProgress?: (progressPercent: number, statusText: string) => void;
}

/**
 * Formats seconds into MM:SS.S timestamp display
 */
function formatTimestamp(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = (seconds % 60).toFixed(1);
  return `${m.toString().padStart(2, '0')}:${parseFloat(s) < 10 ? '0' : ''}${s}s`;
}

/**
 * Extracts a bounded set of representative frames from an uploaded video file,
 * and compiles them into a single chronological Contact Sheet for Gemma Vision analysis.
 */
export async function extractReferenceVideoFrames(
  file: File,
  options: VideoExtractionOptions = {}
): Promise<ContactSheetResult> {
  const sampleCount = Math.max(4, Math.min(12, options.sampleCount || options.targetFramesCount || 8));
  const targetFrameWidth = options.frameWidth || options.maxWidth || 480;
  const jpegQuality = options.quality || 0.82;
  const onProgress = options.onProgress || (() => {});

  if (!file) {
    throw new Error('لم يتم تحديد ملف فيديو مرجعي.');
  }

  // 1. Create temporary object URL
  const videoUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.crossOrigin = 'anonymous';

  onProgress(5, 'جارٍ فحص بيانات الفيديو المرجعي...');

  try {
    // 2. Load video metadata
    await new Promise<void>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error('انتهت مهلة تحميل بيانات الفيديو. يرجى التأكد من أن الملف بصيغة مدعومة (MP4, WebM, MOV).'));
      }, 12000);

      video.onloadedmetadata = () => {
        clearTimeout(timeoutId);
        resolve();
      };

      video.onerror = () => {
        clearTimeout(timeoutId);
        reject(new Error('تعذر قراءة ملف الفيديو المرجعي في المتصفح. تأكد من أن الملف سليم وصالح للتشغيل.'));
      };

      video.src = videoUrl;
    });

    const duration = video.duration;
    const width = video.videoWidth || 1920;
    const height = video.videoHeight || 1080;

    if (!duration || !Number.isFinite(duration) || duration <= 0) {
      throw new Error('مدة الفيديو غير صالحة أو تعذر حسابها.');
    }

    const calculatedAspect = width / height;
    let aspectRatio = '16:9';
    if (calculatedAspect < 0.8) {
      aspectRatio = '9:16';
    } else if (calculatedAspect >= 0.8 && calculatedAspect <= 1.25) {
      aspectRatio = '1:1';
    }

    const targetFrameHeight = Math.round(targetFrameWidth / calculatedAspect);

    // 3. Compute normalized sample timestamps across the duration
    // Ensures coverage of beginning, middle, and end without sampling frame 0 (which may be black)
    const timestamps: number[] = [];
    if (sampleCount === 4) {
      timestamps.push(0.08 * duration, 0.35 * duration, 0.65 * duration, 0.92 * duration);
    } else if (sampleCount === 6) {
      timestamps.push(0.06 * duration, 0.24 * duration, 0.44 * duration, 0.64 * duration, 0.82 * duration, 0.95 * duration);
    } else if (sampleCount === 8) {
      timestamps.push(
        0.05 * duration,
        0.18 * duration,
        0.32 * duration,
        0.46 * duration,
        0.60 * duration,
        0.74 * duration,
        0.88 * duration,
        0.96 * duration
      );
    } else {
      // 10 or 12 frames
      const step = 0.92 / (sampleCount - 1);
      for (let i = 0; i < sampleCount; i++) {
        timestamps.push(Math.min(duration - 0.1, (0.04 + i * step) * duration));
      }
    }

    // 4. Create offscreen canvas for individual frame capture
    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = targetFrameWidth;
    frameCanvas.height = targetFrameHeight;
    const frameCtx = frameCanvas.getContext('2d', { willReadFrequently: true });
    if (!frameCtx) {
      throw new Error('فشل تهيئة سياق الرسم (Canvas Context) لمعالجة الإطارات.');
    }

    const extractedFrames: ExtractedVideoFrame[] = [];

    // Helper to seek video to timestamp with timeout
    const seekTo = (time: number): Promise<void> => {
      return new Promise<void>((resolve, reject) => {
        let isDone = false;
        const timer = setTimeout(() => {
          if (!isDone) {
            isDone = true;
            // Proceed even on slow seek to prevent freezing
            resolve();
          }
        }, 3000);

        const onSeeked = () => {
          if (!isDone) {
            isDone = true;
            clearTimeout(timer);
            video.removeEventListener('seeked', onSeeked);
            resolve();
          }
        };

        video.addEventListener('seeked', onSeeked, { once: true });
        video.currentTime = Math.max(0, Math.min(duration - 0.05, time));
      });
    };

    // 5. Sequentially extract each representative frame
    for (let idx = 0; idx < timestamps.length; idx++) {
      const t = timestamps[idx];
      const percent = Math.round(10 + ((idx + 1) / timestamps.length) * 55);
      onProgress(percent, `جارٍ التقاط الإطار ${idx + 1} من ${timestamps.length} (${formatTimestamp(t)})...`);

      await seekTo(t);

      // Draw downscaled frame
      frameCtx.clearRect(0, 0, targetFrameWidth, targetFrameHeight);
      frameCtx.drawImage(video, 0, 0, targetFrameWidth, targetFrameHeight);

      // Burn semi-transparent timestamp tag into corner of the frame
      const badgeText = formatTimestamp(t);
      frameCtx.font = 'bold 13px system-ui, sans-serif';
      const textMetrics = frameCtx.measureText(badgeText);
      const badgeWidth = textMetrics.width + 12;
      const badgeHeight = 20;
      const badgeX = targetFrameWidth - badgeWidth - 8;
      const badgeY = targetFrameHeight - badgeHeight - 8;

      frameCtx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      frameCtx.beginPath();
      frameCtx.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 4);
      frameCtx.fill();

      frameCtx.fillStyle = '#FFFFFF';
      frameCtx.fillText(badgeText, badgeX + 6, badgeY + 14);

      const frameDataUri = frameCanvas.toDataURL('image/jpeg', jpegQuality);
      extractedFrames.push({
        timestamp: Number(t.toFixed(2)),
        dataUri: frameDataUri,
      });
    }

    onProgress(75, 'جارٍ تجميع الإطارات في لوحة تحليل موحدة (Contact Sheet)...');

    // 6. Build the Single Unified Contact Sheet Grid
    // 8 frames -> 4 columns × 2 rows
    // 6 frames -> 3 columns × 2 rows
    // 9 frames -> 3 columns × 3 rows
    let cols = 4;
    let rows = 2;
    if (extractedFrames.length <= 4) {
      cols = 2;
      rows = 2;
    } else if (extractedFrames.length === 6) {
      cols = 3;
      rows = 2;
    } else if (extractedFrames.length === 9) {
      cols = 3;
      rows = 3;
    } else if (extractedFrames.length > 8) {
      cols = 4;
      rows = Math.ceil(extractedFrames.length / 4);
    }

    const padding = 12;
    const headerHeight = 44;
    const gridItemWidth = targetFrameWidth;
    const gridItemHeight = targetFrameHeight;

    const contactWidth = cols * gridItemWidth + (cols + 1) * padding;
    const contactHeight = headerHeight + rows * gridItemHeight + (rows + 1) * padding;

    const contactCanvas = document.createElement('canvas');
    contactCanvas.width = contactWidth;
    contactCanvas.height = contactHeight;
    const contactCtx = contactCanvas.getContext('2d');
    if (!contactCtx) {
      throw new Error('فشل إنشاء لوحة التحليل البصري المجمعة.');
    }

    // Modern studio backdrop
    contactCtx.fillStyle = '#070F1E';
    contactCtx.fillRect(0, 0, contactWidth, contactHeight);

    // Header banner with sequence context for Vision Model
    contactCtx.fillStyle = '#00B4D8';
    contactCtx.font = 'bold 15px system-ui, sans-serif';
    contactCtx.fillText(
      `MUEJAM STUDIO — REFERENCE VIDEO VISUAL STYLE CONTACT SHEET (${sampleCount} Sequential Frames | Duration: ${duration.toFixed(1)}s | Ratio: ${aspectRatio})`,
      padding,
      28
    );

    // Draw each frame into grid
    for (let i = 0; i < extractedFrames.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = padding + col * (gridItemWidth + padding);
      const y = headerHeight + padding + row * (gridItemHeight + padding);

      const frameImg = new Image();
      await new Promise<void>((res) => {
        frameImg.onload = () => res();
        frameImg.src = extractedFrames[i].dataUri;
      });

      // Frame rounded border container
      contactCtx.save();
      contactCtx.beginPath();
      contactCtx.roundRect(x, y, gridItemWidth, gridItemHeight, 6);
      contactCtx.clip();
      contactCtx.drawImage(frameImg, 0, 0, gridItemWidth, gridItemHeight, x, y, gridItemWidth, gridItemHeight);
      contactCtx.restore();

      // Border outline
      contactCtx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      contactCtx.lineWidth = 1.5;
      contactCtx.beginPath();
      contactCtx.roundRect(x, y, gridItemWidth, gridItemHeight, 6);
      contactCtx.stroke();

      // Frame label pill at top-left of each frame in grid
      contactCtx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      contactCtx.beginPath();
      contactCtx.roundRect(x + 8, y + 8, 80, 22, 4);
      contactCtx.fill();
      contactCtx.fillStyle = '#38BDF8';
      contactCtx.font = 'bold 11px system-ui, sans-serif';
      contactCtx.fillText(`Frame ${i + 1}/${sampleCount}`, x + 14, y + 23);
    }

    onProgress(90, 'اكتمل إعداد الإطارات بنجاح!');

    const contactSheetDataUri = contactCanvas.toDataURL('image/jpeg', 0.85);

    return {
      contactSheetDataUri,
      frames: extractedFrames,
      duration: Number(duration.toFixed(2)),
      width,
      height,
      aspectRatio,
    };
  } finally {
    // 7. Cleanup resource URL
    try {
      URL.revokeObjectURL(videoUrl);
    } catch {
      // ignore
    }
  }
}
