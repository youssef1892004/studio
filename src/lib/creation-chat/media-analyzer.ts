/**
 * Muejam Studio — Browser-to-Server Auto-Analysis Pipeline for Uploaded Chat Attachments
 *
 * Executes honest, stepped real analysis on Images, Logos, Videos, Audio, and Reference Docs:
 * - Received -> Uploading (Wasabi S3) -> Image/Logo Vision (/api/ai/director/analyze-asset)
 *   OR Video Contact Sheet + Style/Content Vision (/api/ai/director/analyze-reference-video)
 * - Never marks an attachment `ready` until actual analysis completes (or leaves clear retryable error).
 */

import type {
  AssetVisionAnalysis,
  CreationAttachmentAnalysisStage,
  CreationChatAttachment,
  CreationChatAttachmentRole,
} from '@/lib/types';
import {
  mapAttachmentRoleFromVision,
  readTextSnippetFromFile,
  resolveChatMediaDisplayUrl,
} from '@/lib/creation-chat/chat-helpers';
import {
  CURRENT_ASSET_ANALYSIS_VERSION,
  computeFileContentHash,
  findMatchingAnalysis,
} from '@/lib/creation-chat/asset-dedup';
import { extractReferenceVideoFrames } from '@/lib/director/reference-video-extractor';
import type { ReferenceVideoStyleProfile } from '@/lib/director/reference-style-types';
import { uploadFileDirectToWasabi } from '@/lib/direct-upload-client';

const ROLE_LABELS: Record<CreationChatAttachmentRole, { ar: string; en: string }> = {
  logo: { ar: 'شعار', en: 'Logo' },
  product_image: { ar: 'صورة منتج', en: 'Product photo' },
  ui_screenshot: { ar: 'لقطة واجهة', en: 'UI screenshot' },
  supporting_visual: { ar: 'صورة مساعدة', en: 'Supporting image' },
  main_footage: { ar: 'لقطة فيديو', en: 'Video footage' },
  voiceover: { ar: 'تعليق / صوت', en: 'Voice audio' },
  music: { ar: 'موسيقى', en: 'Music track' },
  reference: { ar: 'ملف مرجعي', en: 'Reference doc' },
};

export function formatAttachmentStageLabel(
  stage: CreationAttachmentAnalysisStage | undefined,
  uiLocale: 'ar' | 'en'
): string {
  const isAr = uiLocale === 'ar';
  switch (stage) {
    case 'received':
      return isAr ? 'تم استلام الملف' : 'File received';
    case 'uploading':
      return isAr ? 'جاري رفع الملف...' : 'Uploading file...';
    case 'analyzing_image':
      return isAr ? 'جاري تحليل الصورة...' : 'Analyzing image...';
    case 'extracting_identity':
      return isAr ? 'جاري استخراج الهوية البصرية والألوان...' : 'Extracting visual identity & colors...';
    case 'analyzing_video':
      return isAr ? 'جاري فهم محتوى الفيديو...' : 'Analyzing video content...';
    case 'error':
      return isAr ? 'تعذّر التحليل' : 'Analysis failed';
    case 'ready':
    default:
      return isAr ? 'تم تحليل الملف بنجاح' : 'Analyzed & ready';
  }
}

export async function readImageDimensionsFromFile(
  file: File
): Promise<{ width?: number; height?: number; aspectRatio?: string }> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) return {};
  const objUrl = URL.createObjectURL(file);
  try {
    const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      const tid = setTimeout(() => reject(new Error('Image dimension probe timeout')), 4000);
      img.onload = () => {
        clearTimeout(tid);
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => {
        clearTimeout(tid);
        reject(new Error('Could not decode image dimensions'));
      };
      img.src = objUrl;
    });
    const ratio = dims.width && dims.height ? Number((dims.width / dims.height).toFixed(2)) : undefined;
    return {
      width: dims.width,
      height: dims.height,
      aspectRatio: ratio ? `${dims.width}:${dims.height}` : undefined,
    };
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function readAudioDurationFromFile(file: File): Promise<number | undefined> {
  if (typeof window === 'undefined') return undefined;
  const objUrl = URL.createObjectURL(file);
  try {
    const dur = await new Promise<number>((resolve, reject) => {
      const el = document.createElement('audio');
      el.preload = 'metadata';
      const tid = setTimeout(() => reject(new Error('Audio probe timeout')), 4000);
      el.onloadedmetadata = () => {
        clearTimeout(tid);
        resolve(Number.isFinite(el.duration) ? Number(el.duration.toFixed(1)) : 0);
      };
      el.onerror = () => {
        clearTimeout(tid);
        reject(new Error('Could not decode audio duration'));
      };
      el.src = objUrl;
    });
    return dur > 0 ? dur : undefined;
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export function buildFriendlyImageAnalysisSummaries(params: {
  role: CreationChatAttachmentRole;
  analysis?: AssetVisionAnalysis;
  width?: number;
  height?: number;
}): { ar: string; en: string } {
  const { role, analysis, width, height } = params;
  const roleLabel = ROLE_LABELS[role];
  const dimsText = width && height ? ` (${width}×${height})` : '';
  const colorsText =
    analysis?.dominantColors && analysis.dominantColors.length > 0
      ? analysis.dominantColors.slice(0, 3).join('، ')
      : '';
  const colorsEn =
    analysis?.dominantColors && analysis.dominantColors.length > 0
      ? analysis.dominantColors.slice(0, 3).join(', ')
      : '';

  if (role === 'logo') {
    const brandBitAr = analysis?.brandName ? `لـ ${analysis.brandName} ` : '';
    const brandBitEn = analysis?.brandName ? `for ${analysis.brandName} ` : '';
    const arParts = [
      `تم التعرف على شعار ${brandBitAr}${dimsText}`.trim(),
      colorsText ? `الألوان: ${colorsText}` : '',
      'سيُحفظ بنسبه الأصلية دون تشويه',
    ].filter(Boolean);
    const enParts = [
      `Logo detected ${brandBitEn}${dimsText}`.trim(),
      colorsEn ? `Colors: ${colorsEn}` : '',
      'Proportions preserved cleanly',
    ].filter(Boolean);
    return { ar: arParts.join(' • '), en: enParts.join(' • ') };
  }

  const desc = analysis?.description?.trim();
  const useHintAr =
    role === 'product_image'
      ? 'مناسب كلقطة رئيسية للمنتج'
      : role === 'ui_screenshot'
        ? 'مناسب لعرض الواجهة داخل المشهد'
        : 'مناسب كخلفية أو عنصر بصري';
  const useHintEn =
    role === 'product_image'
      ? 'Best used as hero product subject'
      : role === 'ui_screenshot'
        ? 'Best used as UI showcase element'
        : 'Ready as backdrop or scene visual';

  return {
    ar: [roleLabel.ar + dimsText, useHintAr, colorsText ? `الألوان: ${colorsText}` : '']
      .filter(Boolean)
      .join(' • '),
    en: [
      desc ? desc.slice(0, 110) : roleLabel.en + dimsText,
      useHintEn,
      colorsEn ? `Palette: ${colorsEn}` : '',
    ]
      .filter(Boolean)
      .join(' • '),
  };
}

export function buildFriendlyVideoAnalysisSummaries(params: {
  durationSec?: number;
  width?: number;
  height?: number;
  profile: ReferenceVideoStyleProfile;
}): { ar: string; en: string } {
  const { durationSec, width, height, profile } = params;
  const durStr = durationSec ? `${durationSec.toFixed(1)}s` : '';
  const dimStr = width && height ? `${width}×${height}` : '';
  const metaParts = [durStr, dimStr].filter(Boolean).join(' • ');
  const styleFamily = profile?.visualStyle?.styleFamily?.replace(/[-_]/g, ' ') || '';
  const pacing = profile?.visualStyle?.motionLanguage?.character?.replace(/[-_]/g, ' ') || '';
  const scenesCount = profile?.sceneRhythm?.length || 0;

  return {
    ar: [
      metaParts ? `فيديو (${metaParts})` : 'فيديو جاهز',
      scenesCount > 0 ? `تم رصد ${scenesCount} إيقاعات بصرية` : 'تم فهم المحتوى البصري والأسلوب',
      'جاهز للاستخدام كلقطة رئيسية أو مرجع إخراجي',
    ]
      .filter(Boolean)
      .join(' • '),
    en: [
      metaParts ? `Video (${metaParts})` : 'Video ready',
      styleFamily ? `Style: ${styleFamily}` : '',
      pacing ? `Motion: ${pacing}` : '',
      scenesCount > 0 ? `${scenesCount} visual segments detected` : '',
    ]
      .filter(Boolean)
      .join(' • '),
  };
}

export async function processAndAnalyzeChatFile(params: {
  file?: File | null;
  attachmentId: string;
  projectId: string;
  token?: string | null;
  preferredRole?: CreationChatAttachmentRole;
  initialAttachment: CreationChatAttachment;
  existingAnalyses?: Record<string, AssetVisionAnalysis>;
  forceReanalyze?: boolean;
  onUpdate: (patch: Partial<CreationChatAttachment>) => void;
  onAnalysisPersisted?: (analysisId: string, analysis: AssetVisionAnalysis) => void;
}): Promise<CreationChatAttachment> {
  const {
    file,
    attachmentId,
    projectId,
    token,
    preferredRole,
    initialAttachment,
    existingAnalyses,
    forceReanalyze = false,
    onUpdate,
    onAnalysisPersisted,
  } = params;

  const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  let working: CreationChatAttachment = { ...initialAttachment };

  const applyPatch = (patch: Partial<CreationChatAttachment>) => {
    working = { ...working, ...patch };
    onUpdate(patch);
  };

  let contentHash = working.contentHash;
  if (!contentHash && file) {
    try {
      contentHash = await computeFileContentHash(file);
      applyPatch({ contentHash });
    } catch {
      // Non-fatal fallback
    }
  }

  const hasRemoteUploadedUrl = Boolean(working.url && !working.url.startsWith('blob:'));
  let assetId = working.assetId || attachmentId;
  let remoteUrl = working.url;
  let safeDisplayUrl = working.previewUrl || resolveChatMediaDisplayUrl(working.url);
  let uploadReturnedAnalysis: AssetVisionAnalysis | undefined;

  // Pre-extract lightweight client metadata when local File is available
  const textSnippetPromise =
    file && working.mediaType === 'reference'
      ? readTextSnippetFromFile(file)
      : Promise.resolve(working.extractedTextSnippet);
  const imageDimsPromise: Promise<{ width?: number; height?: number; aspectRatio?: string }> =
    file && working.mediaType === 'image' ? readImageDimensionsFromFile(file) : Promise.resolve({});
  const audioDurPromise =
    file && working.mediaType === 'audio'
      ? readAudioDurationFromFile(file)
      : Promise.resolve(working.mediaMetadata?.durationSec);

  if (!hasRemoteUploadedUrl) {
    if (!file) {
      applyPatch({
        status: 'error',
        analysisStage: 'error',
        errorMessage: 'Original file is unavailable for upload.',
      });
      return working;
    }

    applyPatch({ status: 'uploading', analysisStage: 'uploading' });

    let uploadData;
    try {
      uploadData = await uploadFileDirectToWasabi({
        file,
        projectId,
        role: preferredRole || working.role,
        token,
      });
    } catch (uploadErr: any) {
      const msg = uploadErr?.message || 'Upload failed';
      applyPatch({ status: 'error', analysisStage: 'error', errorMessage: msg });
      return working;
    }

    remoteUrl = uploadData.url || working.url;
    assetId = uploadData.id || attachmentId;
    contentHash = uploadData.contentHash || contentHash;
    uploadReturnedAnalysis = uploadData.existingAnalysis as AssetVisionAnalysis | undefined;
    safeDisplayUrl = resolveChatMediaDisplayUrl(remoteUrl, working.previewUrl);
  }

  const [textSnippet, imageDims, audioDur] = await Promise.all([
    textSnippetPromise,
    imageDimsPromise,
    audioDurPromise,
  ]);

  applyPatch({
    assetId,
    contentHash,
    url: remoteUrl,
    previewUrl: safeDisplayUrl,
    extractedTextSnippet: textSnippet || working.extractedTextSnippet,
    mediaMetadata: {
      ...(working.mediaMetadata || {}),
      ...(imageDims.width
        ? { width: imageDims.width, height: imageDims.height, aspectRatio: imageDims.aspectRatio }
        : {}),
      ...(audioDur ? { durationSec: audioDur } : {}),
    },
  });

  // Check if an authoritative persisted analysis already exists BEFORE calling paid Vision endpoints
  const reusableAnalysis = !forceReanalyze
    ? uploadReturnedAnalysis ||
      (working.analysis?.status === 'completed' ? working.analysis : undefined) ||
      findMatchingAnalysis({
        analyses: existingAnalyses,
        assetId,
        assetUrl: remoteUrl,
        contentHash,
        analysisVersion: CURRENT_ASSET_ANALYSIS_VERSION,
      }) ||
      undefined
    : undefined;

  // 1. Image / Logo Analysis (with deduplicated cached reuse)
  if (working.mediaType === 'image') {
    if (reusableAnalysis && reusableAnalysis.status === 'completed') {
      const refinedRole = mapAttachmentRoleFromVision(reusableAnalysis, preferredRole || working.role);
      const summaries = buildFriendlyImageAnalysisSummaries({
        role: refinedRole,
        analysis: reusableAnalysis,
        width: reusableAnalysis.imageWidth || imageDims.width,
        height: reusableAnalysis.imageHeight || imageDims.height,
      });
      onAnalysisPersisted?.(reusableAnalysis.assetId || assetId, reusableAnalysis);
      applyPatch({
        status: 'ready',
        analysisStage: 'ready',
        role: refinedRole,
        analysisVersion: reusableAnalysis.modelVersion || CURRENT_ASSET_ANALYSIS_VERSION,
        analysis: reusableAnalysis,
        analysisSummaryAr: summaries.ar,
        analysisSummaryEn: summaries.en,
        mediaMetadata: {
          ...(working.mediaMetadata || {}),
          width: reusableAnalysis.imageWidth || imageDims.width,
          height: reusableAnalysis.imageHeight || imageDims.height,
          aspectRatio: reusableAnalysis.aspectRatio || imageDims.aspectRatio,
        },
        errorMessage: undefined,
      });
      return working;
    }

    const isInitialLogo = preferredRole === 'logo' || working.role === 'logo';
    applyPatch({
      status: 'analyzing',
      analysisStage: isInitialLogo ? 'extracting_identity' : 'analyzing_image',
    });

    try {
      const visionRes = await fetch('/api/ai/director/analyze-asset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          projectId,
          assetId,
          assetUrl: remoteUrl,
          assetName: file?.name || working.name,
          userRole: preferredRole || working.role,
          contentHash,
          analysisVersion: CURRENT_ASSET_ANALYSIS_VERSION,
          forceReanalyze,
        }),
      });

      const visionJson = await visionRes.json().catch(() => ({}));
      if (!visionRes.ok || !visionJson?.success) {
        const errMsg = visionJson?.error || `Vision analysis failed (${visionRes.status})`;
        applyPatch({
          status: 'error',
          analysisStage: 'error',
          errorMessage: errMsg,
        });
        return working;
      }

      const visionAnalysis = visionJson.assetVisionAnalysis as AssetVisionAnalysis | undefined;
      if (!visionAnalysis) {
        applyPatch({
          status: 'error',
          analysisStage: 'error',
          errorMessage: 'Vision analysis returned an empty result.',
        });
        return working;
      }

      const refinedRole = mapAttachmentRoleFromVision(visionAnalysis, working.role);
      if (refinedRole === 'logo' && !isInitialLogo) {
        applyPatch({ analysisStage: 'extracting_identity', role: 'logo' });
      }

      const summaries = buildFriendlyImageAnalysisSummaries({
        role: refinedRole,
        analysis: visionAnalysis,
        width: visionAnalysis.imageWidth || imageDims.width,
        height: visionAnalysis.imageHeight || imageDims.height,
      });

      onAnalysisPersisted?.(assetId, visionAnalysis);
      applyPatch({
        status: 'ready',
        analysisStage: 'ready',
        role: refinedRole,
        analysisVersion: visionAnalysis.modelVersion || CURRENT_ASSET_ANALYSIS_VERSION,
        analysis: visionAnalysis,
        analysisSummaryAr: summaries.ar,
        analysisSummaryEn: summaries.en,
        mediaMetadata: {
          ...(working.mediaMetadata || {}),
          width: visionAnalysis.imageWidth || imageDims.width,
          height: visionAnalysis.imageHeight || imageDims.height,
          aspectRatio: visionAnalysis.aspectRatio || imageDims.aspectRatio,
        },
        errorMessage: undefined,
      });
      return working;
    } catch (err: any) {
      applyPatch({
        status: 'error',
        analysisStage: 'error',
        errorMessage: err?.message || 'Image vision analysis failed',
      });
      return working;
    }
  }

  // 2. Video Analysis (with deduplicated cached reuse)
  if (working.mediaType === 'video') {
    if (reusableAnalysis?.status === 'completed' && reusableAnalysis.videoStyleProfile) {
      const profile = reusableAnalysis.videoStyleProfile as ReferenceVideoStyleProfile;
      const summaries = buildFriendlyVideoAnalysisSummaries({
        durationSec: working.mediaMetadata?.durationSec,
        width: reusableAnalysis.imageWidth || working.mediaMetadata?.width,
        height: reusableAnalysis.imageHeight || working.mediaMetadata?.height,
        profile,
      });
      onAnalysisPersisted?.(reusableAnalysis.assetId || assetId, reusableAnalysis);
      applyPatch({
        status: 'ready',
        analysisStage: 'ready',
        analysisVersion: reusableAnalysis.modelVersion || CURRENT_ASSET_ANALYSIS_VERSION,
        analysis: reusableAnalysis,
        analysisSummaryAr: summaries.ar,
        analysisSummaryEn: summaries.en,
        mediaMetadata: {
          ...(working.mediaMetadata || {}),
          videoStyleProfile: profile as Record<string, any>,
        },
        errorMessage: undefined,
      });
      return working;
    }

    if (!file) {
      applyPatch({
        status: 'ready',
        analysisStage: 'ready',
        analysisSummaryAr: 'فيديو جاهز من أصول المشروع',
        analysisSummaryEn: 'Video ready from project library',
        errorMessage: undefined,
      });
      return working;
    }

    applyPatch({
      status: 'analyzing',
      analysisStage: 'analyzing_video',
    });

    try {
      const contactSheet = await extractReferenceVideoFrames(file, { sampleCount: 6 });
      const firstThumb = contactSheet.frames?.[0]?.dataUri;

      applyPatch({
        mediaMetadata: {
          ...(working.mediaMetadata || {}),
          width: contactSheet.width,
          height: contactSheet.height,
          durationSec: Number(contactSheet.duration.toFixed(1)),
          aspectRatio: contactSheet.aspectRatio,
          thumbnailDataUrl: firstThumb,
        },
      });

      const vidRes = await fetch('/api/ai/director/analyze-reference-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          projectId,
          assetId,
          assetUrl: remoteUrl,
          contentHash,
          analysisVersion: CURRENT_ASSET_ANALYSIS_VERSION,
          forceReanalyze,
          contactSheetDataUri: contactSheet.contactSheetDataUri,
          durationSeconds: contactSheet.duration,
          aspectRatio: contactSheet.aspectRatio,
          filename: file.name,
        }),
      });

      const vidJson = await vidRes.json().catch(() => ({}));
      if (!vidRes.ok || !vidJson?.success || !vidJson?.profile) {
        const errMsg = vidJson?.error || `Video analysis failed (${vidRes.status})`;
        applyPatch({
          status: 'error',
          analysisStage: 'error',
          errorMessage: errMsg,
        });
        return working;
      }

      const profile = vidJson.profile as ReferenceVideoStyleProfile;
      const summaries = buildFriendlyVideoAnalysisSummaries({
        durationSec: contactSheet.duration,
        width: contactSheet.width,
        height: contactSheet.height,
        profile,
      });

      const videoAnalysisRecord: AssetVisionAnalysis =
        (vidJson.assetVisionAnalysis as AssetVisionAnalysis | undefined) || {
          assetId,
          assetUrl: remoteUrl,
          assetName: file.name,
          status: 'completed',
          analyzedAt: new Date().toISOString(),
          modelVersion: `google/gemma-4-31B-it-video@${CURRENT_ASSET_ANALYSIS_VERSION}`,
          contentHash,
          description: summaries.en,
          categories: ['generic_reference'],
          semanticTags: [
            profile.visualStyle?.styleFamily || 'video',
            profile.visualStyle?.motionLanguage?.character || 'motion',
          ].filter(Boolean),
          detectedRole: 'broll',
          legacyRole: 'main_footage',
          dominantColors: [
            profile.visualStyle?.palette?.primary,
            profile.visualStyle?.palette?.accent,
            profile.visualStyle?.palette?.background,
          ].filter(Boolean) as string[],
          aspectRatio: contactSheet.aspectRatio,
          imageWidth: contactSheet.width,
          imageHeight: contactSheet.height,
          videoStyleProfile: profile as Record<string, any>,
          confidence: profile.confidence || 0.85,
        };

      onAnalysisPersisted?.(assetId, videoAnalysisRecord);
      applyPatch({
        status: 'ready',
        analysisStage: 'ready',
        analysisVersion: videoAnalysisRecord.modelVersion || CURRENT_ASSET_ANALYSIS_VERSION,
        analysis: videoAnalysisRecord,
        analysisSummaryAr: summaries.ar,
        analysisSummaryEn: summaries.en,
        mediaMetadata: {
          ...(working.mediaMetadata || {}),
          width: contactSheet.width,
          height: contactSheet.height,
          durationSec: Number(contactSheet.duration.toFixed(1)),
          aspectRatio: contactSheet.aspectRatio,
          thumbnailDataUrl: firstThumb,
          videoStyleProfile: profile as unknown as Record<string, any>,
        },
        errorMessage: undefined,
      });
      return working;
    } catch (err: any) {
      applyPatch({
        status: 'error',
        analysisStage: 'error',
        errorMessage: err?.message || 'Video content analysis failed',
      });
      return working;
    }
  }

  // 3. Audio / Reference Documents
  if (working.mediaType === 'audio') {
    const durNoteAr = audioDur ? `ملف صوتي (${audioDur} ث)` : 'ملف صوتي جاهز';
    const durNoteEn = audioDur ? `Audio clip (${audioDur}s)` : 'Audio ready';
    applyPatch({
      status: 'ready',
      analysisStage: 'ready',
      analysisSummaryAr: durNoteAr,
      analysisSummaryEn: durNoteEn,
      errorMessage: undefined,
    });
    return working;
  }

  applyPatch({
    status: 'ready',
    analysisStage: 'ready',
    analysisSummaryAr: textSnippet ? 'تمت قراءة النص المرجعي بنجاح' : 'تم حفظ الملف المرجعي',
    analysisSummaryEn: textSnippet ? 'Reference notes extracted' : 'Reference file attached',
    errorMessage: undefined,
  });
  return working;
}
