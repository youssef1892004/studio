'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/contexts/LanguageContext';
import { uploadFileDirectToWasabi } from '@/lib/direct-upload-client';
import {
  Wand2,
  Sparkles,
  Film,
  Clock,
  Layout,
  Palette,
  ArrowRight,
  ArrowLeft,
  ChevronLeft,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Video,
  Image as ImageIcon,
  Type,
  Search,
  Mic,
  Volume2,
  Music,
  Play,
  Pause,
  Radio,
  Info,
  Upload,
  UploadCloud,
  Trash2,
  Plus,
  RefreshCw,
  Sliders,
  Eye,
  ChevronDown,
  ChevronUp,
  Globe,
  ShieldCheck,
  Check,
  X,
  Brain,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { AICreativeBrainView } from './AICreativeBrainView';
import type { CreativeAvailableAssetInput } from '@/lib/creative-brain/types';
import type { StudioController } from '../studio-page/hooks/useStudioController';
import { ASPECT_RATIO_PRESETS, AssetVisionAnalysis } from '@/lib/types';
import {
  GeneratedDirectorPlan,
  GeneratedDirectorScene,
  PreGenBrandAsset,
  PreGenAssetRole,
  PreGenLogoPlacement,
} from '@/server/ai/director/SceneDirectorService';
import { VisionAnalysisResult } from '@/server/providers/vision/DeepInfraVisionProvider';
import { DirectorProjectBuilder } from '@/lib/director/director-project-builder';
import { MotionGraphicsPreviewFrame } from '../motion-graphics/MotionGraphicsPreviewFrame';
import {
  ReferenceVideoStyleProfile,
  ReferenceStyleStrength,
} from '@/lib/director/reference-style-types';
import { extractReferenceVideoFrames } from '@/lib/director/reference-video-extractor';
import {
  useProjectAssetIntelligence,
  ProjectImageAssetDescriptor,
  visionResultToAssetAnalysis,
} from '@/lib/director/asset-intelligence-manager';
import { executeGraphQL, GET_ASSETS } from '@/lib/graphql';
import { getS3BaseUrl } from '@/lib/s3-url-action';
import { getRememberedAssetMeta, rememberUploadedAssetMeta, isUuidLikeFilename } from './MediaPreviewModal';
import {
  defaultMaleArabicVoice,
  defaultFemaleArabicVoice,
  CURATED_ARABIC_VOICE_PROFILES,
  CuratedVoiceProfile,
} from '@/lib/director/voice-profiles';
import { EgyptianVoiceLibraryModal } from '@/components/voice/EgyptianVoiceLibrary';
import { toVoicePreviewProxyUrl } from '@/lib/voice/egyptian-voice-catalog';
import type { ProjectVoiceSettings } from '@/lib/types';
import { claimStudioDirectorCompletionOnce, StudioDirectorSubmissionGate } from '@/lib/director/studio-director-submission-gate';
import type { AIGenerationJob } from '@/lib/director/ai-generation-jobs-db';

interface AIDirectorPanelProps {
  studio: StudioController;
}

const SUGGESTION_CHIPS = [
  {
    id: 'product_ad',
    labelAr: 'إعلان منتج',
    labelEn: 'Product ad',
    promptAr: 'إعلان احترافي سريع يبرز مزايا المنتج والحل الذي يقدمه للعملاء مع دعوة واضحة للتجربة الآن',
    promptEn: 'Fast, polished product advertisement highlighting key benefits, real workflow value, and a clear call to action',
  },
  {
    id: 'educational',
    labelAr: 'فيديو تعليمي',
    labelEn: 'Educational video',
    promptAr: 'فيديو تعليمي مبسط يشرح خطوة بخطوة أهم النصائح العملية بأسلوب واضح وجذاب للمشاهد',
    promptEn: 'Engaging step-by-step educational explainer breaking down practical tips with clear visual examples',
  },
  {
    id: 'company_intro',
    labelAr: 'تعريف بشركة',
    labelEn: 'Company intro',
    promptAr: 'فيديو تعريفي احترافي عن شركتنا وهويتنا والخدمات التي نقدمها لعملائنا بجودة عالية',
    promptEn: 'Professional company introduction showcasing our brand identity, mission, core services, and customer impact',
  },
  {
    id: 'script_to_video',
    labelAr: 'تحويل سكريبت لفيديو',
    labelEn: 'Script to video',
    promptAr: 'تحويل هذا السكريبت إلى فيديو متكامل بالمشاهد والتعليق الصوتي والمؤثرات البصرية المتناسقة:\n',
    promptEn: 'Turn this script into a complete multi-scene video with matching visuals, voiceover narration, and motion graphics:\n',
  },
  {
    id: 'social_media',
    labelAr: 'فيديو سوشيال ميديا',
    labelEn: 'Social media video',
    promptAr: 'مقطع سوشيال ميديا خاطف للأنظار يبدأ بخطاف قوي ويقدم فكرة ملهمة بإيقاع سريع ومشوق',
    promptEn: 'High-retention social media reel with a strong opening hook, fast visual pacing, and an impactful takeaway',
  },
] as const;

const DURATION_PRESETS = [15, 30, 45, 60, 90];

const ASPECT_RATIOS = [
  { id: '16:9', labelAr: '16:9 يوتيوب / ويب', labelEn: '16:9 YouTube / Web', descAr: 'أفقي عريض', descEn: 'Landscape' },
  { id: '9:16', labelAr: '9:16 ريلز / تيك توك', labelEn: '9:16 Reels / TikTok', descAr: 'طولي للموبايل', descEn: 'Vertical' },
  { id: '1:1', labelAr: '1:1 انستغرام', labelEn: '1:1 Instagram', descAr: 'مربع', descEn: 'Square' },
] as const;

const STYLE_PRESETS = [
  { id: 'cinematic', labelAr: 'سينمائي (Cinematic)', labelEn: 'Cinematic', descAr: 'ألوان عميقة وإيقاع سلس', descEn: 'Deep contrast & smooth pacing' },
  { id: 'modern', labelAr: 'عصري (Modern Tech)', labelEn: 'Modern Tech', descAr: 'ألوان تقنية ونصوص حيوية', descEn: 'Clean tech palette & kinetic text' },
  { id: 'bold', labelAr: 'جريء (Bold Social)', labelEn: 'Bold Social', descAr: 'عناوين بارزة وألوان قوية', descEn: 'High-impact headlines & vibrant accents' },
  { id: 'minimal', labelAr: 'بسيط (Minimal)', labelEn: 'Minimal', descAr: 'أناقة وهدوء مع تركيز على المحتوى', descEn: 'Generous whitespace & content focus' },
] as const;

interface ProductionProgressStep {
  id: number;
  labelAr: string;
  labelEn: string;
  status: 'waiting' | 'active' | 'done' | 'error';
}

export function AIDirectorPanel({ studio }: AIDirectorPanelProps) {
  const { locale: routeLocale } = useLanguage();
  // Language toggle: supports both Arabic and English seamlessly
  const [uiLang, setUiLang] = useState<'ar' | 'en'>('ar');
  const isAr = uiLang === 'ar';
  const t = useCallback((ar: string, en: string) => (uiLang === 'ar' ? ar : en), [uiLang]);

  // Workspace Mode: Classic 3-stage AI Director vs Phase 1 AI Creative Brain
  const [workspaceMode, setWorkspaceMode] = useState<'director' | 'creative_brain'>('director');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const requestedMode = new URLSearchParams(window.location.search).get('mode');
    if (requestedMode === 'creative_brain') {
      setWorkspaceMode('creative_brain');
    }
  }, []);

  // Auto-switch to Creative Brain workspace on Studio reload if an active/paused live progressive session exists
  useEffect(() => {
    const projectId = studio.projectId;
    if (!projectId) return;
    let cancelled = false;

    const checkActiveProgressiveSession = async () => {
      try {
        const headers: Record<string, string> = {};
        if (studio.token) headers.Authorization = `Bearer ${studio.token}`;
        const res = await fetch(
          `/api/creation-chat/jobs?projectId=${encodeURIComponent(projectId)}`,
          { method: 'GET', headers, cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
        const hasActiveProgressive = jobs.some(
          (j: any) =>
            j?.jobType === 'video_production' &&
            j?.inputPayload?.pipelineMode === 'progressive_live' &&
            (j?.status === 'queued' ||
              j?.status === 'running' ||
              j?.checkpoint?.sessionState === 'paused')
        );
        if (hasActiveProgressive && !cancelled) {
          setWorkspaceMode('creative_brain');
        }
      } catch {
        // Non-blocking best-effort check
      }
    };

    void checkActiveProgressiveSession();
    return () => {
      cancelled = true;
    };
  }, [studio.projectId, studio.token]);

  // 3-Stage Simplified Workflow: 'brief' (Stage 1) | 'assets' (Stage 2) | 'review' (Stage 3)
  const [stage, setStage] = useState<'brief' | 'assets' | 'review'>('brief');

  // Collapsible Advanced Settings in Stage 1 (collapsed by default)
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false);

  // Input Controls (respecting current project composition aspect ratio)
  const getInitialAspectRatio = (): '9:16' | '16:9' | '1:1' => {
    if (studio.activePresetId === 'tiktok' || studio.activePresetId === 'portrait_4_5') return '9:16';
    if (studio.activePresetId === 'instagram' || studio.activePresetId === 'instagram_square') return '1:1';
    return '16:9';
  };

  const [prompt, setPrompt] = useState('');
  const [duration, setDuration] = useState<number>(30);
  const [aspectRatio, setAspectRatio] = useState<'9:16' | '16:9' | '1:1'>(getInitialAspectRatio);
  const [stylePreset, setStylePreset] = useState<'cinematic' | 'modern' | 'bold' | 'minimal'>('cinematic');
  const [includeStock, setIncludeStock] = useState(true);

  // Project Media Library Image Assets + Background Vision Intelligence
  const [projectLibraryAssets, setProjectLibraryAssets] = useState<ProjectImageAssetDescriptor[]>([]);
  const [s3Base, setS3Base] = useState<string>('');
  const [isLoadingLibraryAssets, setIsLoadingLibraryAssets] = useState(false);

  const {
    analyses: assetVisionAnalyses,
    excludedSet,
    retryAsset,
    toggleAssetExcluded,
    enqueueAsset,
    syncAndBackfillProjectAssets,
  } = useProjectAssetIntelligence(
    studio.projectId || '',
    studio.aiMetadata,
    studio.setAiMetadata
  );

  // Custom / Manual Brand Assets & Logo Placement Overrides
  const [brandAssets, setBrandAssets] = useState<PreGenBrandAsset[]>([]);
  const [logoUrl, setLogoUrl] = useState<string>('');
  const [logoPlacement, setLogoPlacement] = useState<PreGenLogoPlacement['position']>('top-right');
  const [logoSizePercent, setLogoSizePercent] = useState<number>(14);
  const [logoMarginPercent, setLogoMarginPercent] = useState<number>(4);

  // New item upload form (inside Advanced / Stage 2 quick add)
  const [newAssetUrl, setNewAssetUrl] = useState('');
  const [newAssetName, setNewAssetName] = useState('');
  const [newAssetRole, setNewAssetRole] = useState<PreGenAssetRole>('product_image');
  const [newAssetType, setNewAssetType] = useState<'image' | 'video'>('image');
  const [newAssetRequired, setNewAssetRequired] = useState(true);
  const [newAssetReusable, setNewAssetReusable] = useState(false);

  // Inline slot replace scene ID in Review
  const [replacingSceneId, setReplacingSceneId] = useState<string | null>(null);
  const [replacingUrl, setReplacingUrl] = useState<string>('');

  // Audio Configuration State (Project Egyptian Voice Settings + Legacy Fallback)
  const [voices, setVoices] = useState<
    Array<{ voiceId: string; name: string; previewUrl?: string; publicOwnerId?: string }>
  >([]);
  const initialProjectVoiceSettings =
    (studio.aiMetadata?.voiceSettings as ProjectVoiceSettings | undefined) || null;
  const [voiceSettings, setVoiceSettings] = useState<ProjectVoiceSettings | null>(
    initialProjectVoiceSettings
  );
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(
    initialProjectVoiceSettings?.defaultVoiceId || defaultMaleArabicVoice.voiceId
  );
  const [selectedVoiceName, setSelectedVoiceName] = useState<string>(
    initialProjectVoiceSettings?.defaultVoiceName || defaultMaleArabicVoice.name
  );
  const [selectedVoicePublicOwnerId, setSelectedVoicePublicOwnerId] = useState<string | undefined>(
    initialProjectVoiceSettings?.defaultPublicOwnerId
  );
  const [isVoiceLibraryOpen, setIsVoiceLibraryOpen] = useState(false);
  const [generateNarrationAuto, setGenerateNarrationAuto] = useState(true);
  const [showAllVoices, setShowAllVoices] = useState(false);

  // Background Music Bed State
  const [backgroundMusicUrl, setBackgroundMusicUrl] = useState<string>('');
  const [backgroundMusicName, setBackgroundMusicName] = useState<string>('');
  const [isUploadingMusic, setIsUploadingMusic] = useState(false);

  // Generation, 8-Step Production Progress & Review State
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeProductionStep, setActiveProductionStep] = useState<number>(0);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [generatedPlan, setGeneratedPlan] = useState<GeneratedDirectorPlan | null>(null);
  const [applyMode, setApplyMode] = useState<'replace' | 'append'>('replace');
  const [activeDirectorJobId, setActiveDirectorJobId] = useState<string | null>(null);
  const directorSubmissionGateRef = useRef(new StudioDirectorSubmissionGate<{ id: string; job: AIGenerationJob; deduplicated: boolean }>());
  const handledDirectorJobIdsRef = useRef(new Set<string>());
  const autoBuildDirectorJobIdsRef = useRef(new Set<string>());

  // Sync aspectRatio default when project activePresetId changes before plan generation
  useEffect(() => {
    if (!generatedPlan) {
      setAspectRatio(getInitialAspectRatio());
    }
  }, [studio.activePresetId, generatedPlan]);

  // Audio Execution State in Review
  const [generatingVoiceSceneId, setGeneratingVoiceSceneId] = useState<string | null>(null);
  const [isGeneratingAllVoice, setIsGeneratingAllVoice] = useState(false);
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  // Durable Cloud Upload State for Brand Assets & Logo
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);

  // Vision Intelligence & Scene Image Generation State
  const [analyzingAssetId, setAnalyzingAssetId] = useState<string | null>(null);
  const [generatingImageSceneId, setGeneratingImageSceneId] = useState<string | null>(null);
  const [expandedVisionAssetId, setExpandedVisionAssetId] = useState<string | null>(null);

  // Motion Graphics Preview & Regeneration State
  const [previewingMotionSceneId, setPreviewingMotionSceneId] = useState<string | null>(null);
  const [regeneratingMotionSceneId, setRegeneratingMotionSceneId] = useState<string | null>(null);

  // Reference Video Style State
  const [referenceVideoFile, setReferenceVideoFile] = useState<File | null>(null);
  const [referenceVideoUrl, setReferenceVideoUrl] = useState<string | null>(null);
  const [referenceVideoMetadata, setReferenceVideoMetadata] = useState<{
    durationSeconds?: number;
    aspectRatio?: string;
    width?: number;
    height?: number;
    filename?: string;
  } | null>(null);
  const [isAnalyzingReference, setIsAnalyzingReference] = useState(false);
  const [referenceAnalysisProgress, setReferenceAnalysisProgress] = useState<string>('');
  const [referenceAnalysisError, setReferenceAnalysisError] = useState<string | null>(null);
  const [referenceStyleProfile, setReferenceStyleProfile] = useState<ReferenceVideoStyleProfile | null>(null);
  const [enableReferenceStyling, setEnableReferenceStyling] = useState<boolean>(true);
  const [referenceStyleStrength, setReferenceStyleStrength] = useState<ReferenceStyleStrength>('balanced');
  const [referenceContactSheetPreview, setReferenceContactSheetPreview] = useState<string | null>(null);

  // Load S3 Base URL
  useEffect(() => {
    getS3BaseUrl().then((url: string) => setS3Base(url));
  }, []);

  const resolveFullS3Url = useCallback(
    (rawUrl?: string) => {
      if (!rawUrl || typeof rawUrl !== 'string') return '';
      if (rawUrl.startsWith('http') || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
        return rawUrl;
      }
      if (!s3Base) return rawUrl;
      return `${s3Base}/${rawUrl.replace(/^\/+/, '')}`;
    },
    [s3Base]
  );

  // Fetch Project Assets from Hasura Voice_Studio_Asset + project.image_url and backfill Vision analysis
  const fetchProjectMediaLibraryAssets = useCallback(async () => {
    const projectId = studio.projectId || studio.project?.id;
    if (!projectId) return;
    setIsLoadingLibraryAssets(true);
    try {
      const res = await executeGraphQL<any>({
        query: GET_ASSETS,
        variables: { project_id: projectId },
      });

      const descriptors: ProjectImageAssetDescriptor[] = [];
      const seenUrls = new Set<string>();

      if (res.data?.Voice_Studio_Asset) {
        for (const row of res.data.Voice_Studio_Asset) {
          if (row.video_url && row.video_url.length > 0) continue;
          if (row.voice_url && row.voice_url.length > 0) continue;
          let rawImg = row.image_url;
          if (Array.isArray(rawImg)) rawImg = rawImg[0];
          if (typeof rawImg !== 'string' || !rawImg.trim()) continue;
          const resolvedUrl = resolveFullS3Url(rawImg.trim());
          if (!resolvedUrl || seenUrls.has(resolvedUrl)) continue;
          seenUrls.add(resolvedUrl);

          const remembered =
            getRememberedAssetMeta({ id: row.id, url: resolvedUrl }) ||
            getRememberedAssetMeta({ id: row.id, url: rawImg });
          const fallbackName = decodeURIComponent(
            rawImg.split('/').pop()?.split('?')[0] || 'صورة مرفوعة'
          );
          const name =
            (row.name && !isUuidLikeFilename(row.name) ? row.name : undefined) ||
            remembered?.name ||
            fallbackName;

          descriptors.push({
            assetId: row.id,
            assetUrl: resolvedUrl,
            assetName: name,
            createdAt: row.created_at,
          });
        }
      }

      // Also inspect fallback studio.project?.image_url
      const fallbackRaw = Array.isArray(studio.project?.image_url) ? studio.project.image_url : [];
      fallbackRaw.forEach((entry: any, idx: number) => {
        const rawUrl = typeof entry === 'string' ? entry : entry?.url || '';
        if (!rawUrl || /\.(mp4|mov|webm|mkv|mp3|wav|ogg|m4a)(\?|$)/i.test(rawUrl)) return;
        const resolvedUrl = resolveFullS3Url(rawUrl);
        if (!resolvedUrl || seenUrls.has(resolvedUrl)) return;
        seenUrls.add(resolvedUrl);
        const name =
          (typeof entry === 'object' && entry?.name) ||
          decodeURIComponent(rawUrl.split('/').pop()?.split('?')[0] || `Image ${idx + 1}`);
        descriptors.push({
          assetId: (typeof entry === 'object' && entry?.id) || `proj_img_${idx}`,
          assetUrl: resolvedUrl,
          assetName: name,
        });
      });

      setProjectLibraryAssets(descriptors);

      if (descriptors.length > 0) {
        syncAndBackfillProjectAssets({
          projectId,
          assets: descriptors,
          token: studio.token,
          aspectRatio,
        });
      }
    } catch (err) {
      console.warn('[AIDirectorPanel] Failed to fetch project library assets:', err);
    } finally {
      setIsLoadingLibraryAssets(false);
    }
  }, [studio.projectId, studio.project?.id, studio.project?.image_url, studio.token, resolveFullS3Url, syncAndBackfillProjectAssets, aspectRatio]);

  useEffect(() => {
    fetchProjectMediaLibraryAssets();
    const onAssetsUpdated = () => fetchProjectMediaLibraryAssets();
    window.addEventListener('project-assets-updated', onAssetsUpdated);
    return () => window.removeEventListener('project-assets-updated', onAssetsUpdated);
  }, [fetchProjectMediaLibraryAssets]);

  useEffect(() => {
    return () => {
      if (referenceVideoUrl && referenceVideoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(referenceVideoUrl);
      }
    };
  }, [referenceVideoUrl]);

  // Unified view of all project image assets (Media Library + manual uploads in panel)
  const unifiedProjectImageAssets = useMemo(() => {
    const map = new Map<
      string,
      {
        assetId: string;
        name: string;
        url: string;
        analysis?: AssetVisionAnalysis;
        isExcluded: boolean;
      }
    >();

    for (const libAsset of projectLibraryAssets) {
      const analysis = assetVisionAnalyses[libAsset.assetId];
      map.set(libAsset.assetId, {
        assetId: libAsset.assetId,
        name: libAsset.assetName,
        url: libAsset.assetUrl,
        analysis,
        isExcluded: excludedSet.has(libAsset.assetId),
      });
    }

    for (const custom of brandAssets) {
      if (custom.mediaType !== 'image') continue;
      const existingByUrl = Array.from(map.values()).find((x) => x.url === custom.url);
      if (existingByUrl) continue;
      const analysis =
        assetVisionAnalyses[custom.id] ||
        (custom.visionAnalysis
          ? visionResultToAssetAnalysis(custom.id, custom.url, custom.name, custom.visionAnalysis)
          : undefined);
      map.set(custom.id, {
        assetId: custom.id,
        name: custom.name,
        url: custom.url,
        analysis,
        isExcluded: excludedSet.has(custom.id),
      });
    }

    return Array.from(map.values());
  }, [projectLibraryAssets, brandAssets, assetVisionAnalyses, excludedSet]);

  // Asset Intelligence Summary Statistics for Stage 2 Banner
  const assetSummaryStats = useMemo(() => {
    let logos = 0;
    let products = 0;
    let screenshots = 0;
    let others = 0;
    let analyzingCount = 0;
    let failedCount = 0;
    let completedCount = 0;

    for (const item of unifiedProjectImageAssets) {
      const st = item.analysis?.status;
      if (st === 'pending' || st === 'analyzing') {
        analyzingCount++;
        continue;
      }
      if (st === 'failed') {
        failedCount++;
        continue;
      }
      if (st === 'completed' && item.analysis) {
        completedCount++;
        const role = item.analysis.detectedRole;
        const cats = item.analysis.categories || [];
        if (role === 'logo' || cats.includes('company_logo') || cats.includes('brand_symbol')) {
          logos++;
        } else if (role === 'product' || role === 'product_image' || cats.includes('product_image') || cats.includes('product_packaging')) {
          products++;
        } else if (role === 'screenshot' || role === 'ui_screenshot' || cats.includes('app_screenshot') || cats.includes('website_screenshot')) {
          screenshots++;
        } else {
          others++;
        }
      }
    }

    return {
      total: unifiedProjectImageAssets.length,
      logos,
      products,
      screenshots,
      others,
      analyzingCount,
      failedCount,
      completedCount,
    };
  }, [unifiedProjectImageAssets]);

  const handleReferenceVideoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      toast.error(t('يرجى اختيار ملف فيديو صالح كمرجع بصري', 'Please select a valid video file'));
      return;
    }

    if (referenceVideoUrl && referenceVideoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(referenceVideoUrl);
    }

    const localUrl = URL.createObjectURL(file);
    setReferenceVideoFile(file);
    setReferenceVideoUrl(localUrl);
    setReferenceStyleProfile(null);
    setReferenceAnalysisError(null);
    setReferenceContactSheetPreview(null);

    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    tempVideo.src = localUrl;
    tempVideo.onloadedmetadata = () => {
      const dur = Number(tempVideo.duration.toFixed(1));
      const w = tempVideo.videoWidth || 1920;
      const h = tempVideo.videoHeight || 1080;
      const ratio = w >= h * 1.5 ? '16:9' : h >= w * 1.5 ? '9:16' : '1:1';
      setReferenceVideoMetadata({
        durationSeconds: dur,
        aspectRatio: ratio,
        width: w,
        height: h,
        filename: file.name,
      });
    };
    tempVideo.onerror = () => {
      setReferenceVideoMetadata({
        filename: file.name,
      });
    };
  };

  const handleAnalyzeReferenceVideo = async () => {
    if (!referenceVideoFile) {
      toast.error(t('يرجى اختيار ملف فيديو مرجعي أولاً', 'Please select a reference video first'));
      return;
    }

    setIsAnalyzingReference(true);
    setReferenceAnalysisError(null);
    setReferenceAnalysisProgress(t('جارٍ استخراج اللقطات التمثيلية من الفيديو المرجعي...', 'Extracting representative frames...'));

    const toastId = toast.loading(t('جارٍ قراءة اللقطات البصرية من الفيديو...', 'Reading reference video frames...'));

    try {
      const extraction = await extractReferenceVideoFrames(referenceVideoFile, {
        sampleCount: 8,
        frameWidth: 640,
      });

      setReferenceContactSheetPreview(extraction.contactSheetDataUri);
      setReferenceAnalysisProgress(t('جارٍ تحليل الأسلوب البصري والتكوين عبر Gemma Vision...', 'Analyzing visual style with Gemma Vision...'));
      toast.loading(t('جارٍ تحليل الأسلوب البصري وقواعد الحركة...', 'Analyzing visual style and motion...'), { id: toastId });

      const response = await fetch('/api/ai/director/analyze-reference-video', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          contactSheetDataUri: extraction.contactSheetDataUri,
          videoDuration: extraction.duration || referenceVideoMetadata?.durationSeconds,
          videoAspectRatio: extraction.aspectRatio || referenceVideoMetadata?.aspectRatio || '16:9',
          scriptContext: prompt.trim() || undefined,
          filename: referenceVideoFile.name,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || t('فشل في تحليل الأسلوب البصري للفيديو المرجعي', 'Failed to analyze reference video style'));
      }

      setReferenceStyleProfile(data.profile);
      setEnableReferenceStyling(true);
      toast.success(
        data.cached
          ? t('تم استرجاع نمط الفيديو المرجعي من الذاكرة المؤقتة ⚡', 'Restored reference video style from cache ⚡')
          : t('تم استخلاص نمط الفيديو المرجعي بنجاح! 🎨', 'Reference video style extracted! 🎨'),
        { id: toastId }
      );
    } catch (err: any) {
      console.error('[AIDirectorPanel] Reference video analysis error:', err);
      const errMsg = err.message || t('حدث خطأ أثناء استخراج أو تحليل لقطات الفيديو المرجعي', 'Error analyzing reference video');
      setReferenceAnalysisError(errMsg);
      toast.error(errMsg, { id: toastId });
    } finally {
      setIsAnalyzingReference(false);
      setReferenceAnalysisProgress('');
    }
  };

  const handleRemoveReferenceVideo = () => {
    if (referenceVideoUrl && referenceVideoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(referenceVideoUrl);
    }
    setReferenceVideoFile(null);
    setReferenceVideoUrl(null);
    setReferenceVideoMetadata(null);
    setReferenceStyleProfile(null);
    setReferenceAnalysisError(null);
    setReferenceContactSheetPreview(null);
  };

  /**
   * Analyzes an uploaded image asset using DeepInfra model google/gemma-4-31B-it
   */
  const handleAnalyzeAsset = async (asset: PreGenBrandAsset) => {
    if (asset.mediaType !== 'image') {
      toast.error(t('تحليل الرؤية الذكي متاح حالياً للصور فقط', 'Vision analysis is available for images only'));
      return;
    }

    setAnalyzingAssetId(asset.id);
    setBrandAssets((prev) =>
      prev.map((a) => (a.id === asset.id ? { ...a, visionStatus: 'analyzing', visionError: undefined } : a))
    );

    const toastId = toast.loading(t(`جارٍ تحليل "${asset.name}"...`, `Analyzing "${asset.name}"...`));

    try {
      let clientImageData: string | undefined = undefined;

      if (asset.url.startsWith('blob:')) {
        try {
          const blobRes = await fetch(asset.url);
          const blob = await blobRes.blob();
          clientImageData = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        } catch (blobErr) {
          console.warn('[AIDirectorPanel] Failed to read blob URL into base64:', blobErr);
        }
      } else if (asset.url.startsWith('data:image/')) {
        clientImageData = asset.url;
      }

      const res = await fetch('/api/ai/director/analyze-asset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          assetId: asset.id,
          assetUrl: asset.url,
          imageData: clientImageData,
          assetName: asset.name,
          userRole: asset.role,
          scriptContext: prompt,
          aspectRatio,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || t('فشل تحليل الصورة', 'Image analysis failed'));
      }

      setBrandAssets((prev) =>
        prev.map((a) => {
          if (a.id !== asset.id) return a;
          return {
            ...a,
            role: data.analysis?.detectedRole || a.role,
            visionAnalysis: data.analysis,
            visionStatus: 'completed',
            visionError: undefined,
          };
        })
      );

      setExpandedVisionAssetId(asset.id);
      toast.success(t(`اكتمل تحليل "${asset.name}" بنجاح!`, `Analyzed "${asset.name}"!`), { id: toastId });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Vision analysis error:', err);
      const errorMsg = err?.message || t('خطأ في الاتصال', 'Connection error');
      setBrandAssets((prev) =>
        prev.map((a) => (a.id === asset.id ? { ...a, visionStatus: 'failed', visionError: errorMsg } : a))
      );
      toast.error(`${t('تعذر تحليل الصورة:', 'Failed to analyze image:')} ${errorMsg}`, { id: toastId });
    } finally {
      setAnalyzingAssetId(null);
    }
  };

  /**
   * Generates a contextual AI still image for a scene using DeepInfra FLUX.2 Klein 4B
   */
  const handleGenerateSceneImage = async (scene: GeneratedDirectorScene) => {
    setGeneratingImageSceneId(scene.sceneId);
    const toastId = toast.loading(t(`جارٍ توليد صورة للمشهد "${scene.name}"...`, `Generating image for "${scene.name}"...`));

    try {
      const res = await fetch('/api/ai/director/generate-scene-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          prompt: scene.visualPrompt || scene.name,
          aspectRatio: generatedPlan?.aspectRatio || aspectRatio,
          stylePreset: generatedPlan?.stylePreset || stylePreset,
          sceneId: scene.sceneId,
          projectId: studio.projectId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || t('فشل في توليد صورة المشهد', 'Failed to generate scene image'));
      }

      setGeneratedPlan((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.sceneId !== scene.sceneId) return s;
            return {
              ...s,
              visualAssetType: 'image',
              assetSlot: {
                ...s.assetSlot,
                defaultAssetUrl: data.url,
                sourceType: 'generated',
                status: 'resolved',
                mediaType: 'image',
              },
            };
          }),
        };
      });

      toast.success(t('تم توليد الصورة واعتمادها للمشهد بنجاح!', 'Scene image generated!'), { id: toastId });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Generate scene image error:', err);
      toast.error(`${t('تعذر توليد الصورة:', 'Image generation failed:')} ${err?.message || ''}`, { id: toastId });
    } finally {
      setGeneratingImageSceneId(null);
    }
  };

  /**
   * Regenerates a single motion graphics scene using server-side motion generator
   */
  const handleRegenerateMotionForScene = async (scene: GeneratedDirectorScene) => {
    setRegeneratingMotionSceneId(scene.sceneId);
    const toastId = toast.loading(t(`جارٍ إعادة تصميم الرسوم المتحركة للمشهد "${scene.name}"...`, `Regenerating animations for "${scene.name}"...`));

    try {
      const res = await fetch('/api/ai/motion-graphics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          prompt: `${scene.headlineText || scene.name} - ${scene.scriptSegment || ''}`,
          duration: scene.duration,
          aspectRatio: generatedPlan?.aspectRatio || aspectRatio,
          primaryColor: '#00B4D8',
          brandName: 'Muejam Studio',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success || !data.document) {
        throw new Error(data.error || t('فشل توليد مشهد الموشن', 'Failed to generate motion scene'));
      }

      setGeneratedPlan((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.sceneId !== scene.sceneId) return s;
            return {
              ...s,
              visualAssetType: 'motion' as const,
              motionGraphics: data.document,
            };
          }),
        };
      });

      setPreviewingMotionSceneId(scene.sceneId);
      toast.success(t('تمت إعادة تصميم الرسوم المتحركة بنجاح!', 'Animations updated!'), { id: toastId });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Regenerate motion error:', err);
      toast.error(err?.message || t('تعذر إعادة توليد الموشن', 'Failed to regenerate motion'), { id: toastId });
    } finally {
      setRegeneratingMotionSceneId(null);
    }
  };

  const handleAddBrandAsset = () => {
    if (!newAssetUrl.trim()) {
      toast.error(t('يرجى إدخال رابط أو رفع ملف أولاً', 'Please enter a URL or upload a file first'));
      return;
    }
    if (isUploadingAsset) {
      toast.error(t('يرجى الانتظار حتى يكتمل رفع الملف إلى السحابة', 'Please wait for upload to complete'));
      return;
    }
    const asset: PreGenBrandAsset = {
      id: `asset_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name:
        newAssetName.trim() ||
        t(
          `أصل ${newAssetRole === 'product_image' ? 'منتج' : newAssetRole === 'ui_screenshot' ? 'واجهة' : 'مرئي'}`,
          `${newAssetRole} asset`
        ),
      role: newAssetRole,
      mediaType: newAssetType,
      url: newAssetUrl.trim(),
      required: newAssetRequired,
      reusable: newAssetReusable,
      visionStatus: newAssetType === 'image' ? 'idle' : 'skipped',
    };
    setBrandAssets((prev) => [...prev, asset]);
    setNewAssetUrl('');
    setNewAssetName('');
    toast.success(t('تمت إضافة الأصل بنجاح', 'Asset added'));

    if (asset.mediaType === 'image') {
      handleAnalyzeAsset(asset);
    }
  };

  // Direct quick upload of an image into Project Assets with immediate automatic Vision analysis
  const handleQuickProjectImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    setIsUploadingAsset(true);
    const toastId = toast.loading(
      files.length === 1
        ? t(`جارٍ رفع "${files[0].name}" وتحليلها بالذكاء الاصطناعي...`, `Uploading & analyzing "${files[0].name}"...`)
        : t(`جارٍ رفع ${files.length} صور وتحليلها...`, `Uploading & analyzing ${files.length} images...`)
    );

    try {
      const projectId =
        studio.projectId ||
        studio.project?.id ||
        (typeof window !== 'undefined' ? window.location.pathname.split('/').pop()?.split('?')[0] : '');

      for (const file of files) {
        const uploaded = await uploadFileDirectToWasabi({
          file,
          projectId: projectId || 'temp',
          token: studio.token,
        });
        if (uploaded?.url) {
          rememberUploadedAssetMeta(
            { id: uploaded.id, url: uploaded.url },
            { name: file.name, size: file.size }
          );

          const resolvedUrl = resolveFullS3Url(uploaded.url);
          if (projectId && file.type.startsWith('image/')) {
            enqueueAsset({
              projectId,
              asset: {
                assetId: uploaded.id || resolvedUrl,
                assetUrl: resolvedUrl,
                assetName: file.name,
              },
              token: studio.token,
              scriptContext: prompt || undefined,
              aspectRatio,
            });
          }
        }
      }

      toast.success(
        t('تم رفع الصور وبدء التحليل البصري التلقائي!', 'Images uploaded and queued for AI analysis!'),
        { id: toastId }
      );

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('project-assets-updated'));
      }
      await fetchProjectMediaLibraryAssets();
    } catch (err: any) {
      console.error('[AIDirectorPanel] Quick image upload error:', err);
      toast.error(err?.message || t('فشل رفع الصورة', 'Image upload failed'), { id: toastId });
    } finally {
      setIsUploadingAsset(false);
      e.target.value = '';
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, isLogo: boolean = false) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const tempUrl = URL.createObjectURL(file);
    if (isLogo) {
      setLogoUrl(tempUrl);
      setIsUploadingLogo(true);
    } else {
      setNewAssetUrl(tempUrl);
      setNewAssetName(file.name.replace(/\.[^/.]+$/, ''));
      if (file.type.startsWith('video/')) {
        setNewAssetType('video');
      } else {
        setNewAssetType('image');
      }
      setIsUploadingAsset(true);
    }

    const toastId = toast.loading(
      isLogo ? t('جارٍ حفظ الشعار في السحابة...', 'Uploading logo...') : t(`جارٍ رفع "${file.name}"...`, `Uploading "${file.name}"...`)
    );

    try {
      const projectId =
        studio.projectId || (typeof window !== 'undefined' ? window.location.pathname.split('/').pop()?.split('?')[0] : '');

      const resData = await uploadFileDirectToWasabi({
        file,
        projectId: projectId || 'temp',
        role: isLogo ? 'logo' : undefined,
        token: studio.token,
      });
      if (!resData.url) {
        throw new Error('No URL returned from upload');
      }

      const resolvedUrl = resolveFullS3Url(resData.url);
      rememberUploadedAssetMeta({ id: resData.id, url: resData.url }, { name: file.name, size: file.size });

      if (projectId && file.type.startsWith('image/')) {
        enqueueAsset({
          projectId,
          asset: {
            assetId: resData.id || resolvedUrl,
            assetUrl: resolvedUrl,
            assetName: file.name,
            userRole: isLogo ? 'logo' : undefined,
          },
          token: studio.token,
          scriptContext: prompt || undefined,
          aspectRatio,
        });
      }

      if (isLogo) {
        setLogoUrl(resolvedUrl);
        toast.success(t('تم رفع وحفظ الشعار بنجاح في السحابة', 'Logo uploaded!'), { id: toastId });
      } else {
        setNewAssetUrl(resolvedUrl);
        toast.success(t('تم حفظ الأصل بنجاح وجاهز للاستخدام الدائم', 'Asset uploaded!'), { id: toastId });
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('project-assets-updated'));
      }

      try {
        URL.revokeObjectURL(tempUrl);
      } catch { }
    } catch (err: any) {
      console.error('[AIDirectorPanel] Upload error:', err);
      toast.error(`${t('فشل رفع الملف:', 'Upload failed:')} ${err?.message || ''}`, { id: toastId });
    } finally {
      if (isLogo) {
        setIsUploadingLogo(false);
      } else {
        setIsUploadingAsset(false);
      }
      e.target.value = '';
    }
  };

  const handleMusicUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const tempUrl = URL.createObjectURL(file);
    setBackgroundMusicUrl(tempUrl);
    setBackgroundMusicName(file.name.replace(/\.[^/.]+$/, ''));
    setIsUploadingMusic(true);

    const toastId = toast.loading(t(`جارٍ رفع المقطع الموسيقي "${file.name}"...`, `Uploading music "${file.name}"...`));

    try {
      const projectId =
        studio.projectId || (typeof window !== 'undefined' ? window.location.pathname.split('/').pop()?.split('?')[0] : '');

      const resData = await uploadFileDirectToWasabi({
        file,
        projectId: projectId || 'temp',
        token: studio.token,
      });
      if (!resData.url) {
        throw new Error('No URL returned from upload');
      }

      setBackgroundMusicUrl(resolveFullS3Url(resData.url));
      toast.success(t('تم حفظ الخلفية الموسيقية بنجاح', 'Background music uploaded!'), { id: toastId });
      try {
        URL.revokeObjectURL(tempUrl);
      } catch { }
    } catch (err: any) {
      console.error('[AIDirectorPanel] Music upload error:', err);
      toast.error(`${t('فشل رفع ملف الموسيقى:', 'Music upload failed:')} ${err?.message || ''}`, { id: toastId });
    } finally {
      setIsUploadingMusic(false);
      e.target.value = '';
    }
  };

  // Sync saved project voice settings when loaded asynchronously (never overwrites existing project voices unexpectedly)
  useEffect(() => {
    const pvs = studio.aiMetadata?.voiceSettings as ProjectVoiceSettings | undefined;
    if (pvs?.defaultVoiceId) {
      setVoiceSettings(pvs);
      setSelectedVoiceId(pvs.defaultVoiceId);
      if (pvs.defaultVoiceName) setSelectedVoiceName(pvs.defaultVoiceName);
      setSelectedVoicePublicOwnerId(pvs.defaultPublicOwnerId);
    }
  }, [studio.aiMetadata?.voiceSettings]);

  // Load Voices on Mount
  useEffect(() => {
    let isMounted = true;
    async function loadVoices() {
      try {
        const query = studio.projectId
          ? `/api/voice/library?projectId=${encodeURIComponent(studio.projectId)}`
          : '/api/voice/library';
        const res = await fetch(query, {
          headers: studio.token ? { Authorization: `Bearer ${studio.token}` } : undefined,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!isMounted) return;
        if (data.projectVoiceSettings?.defaultVoiceId) {
          const pvs = data.projectVoiceSettings as ProjectVoiceSettings;
          setVoiceSettings(pvs);
          setSelectedVoiceId(pvs.defaultVoiceId);
          if (pvs.defaultVoiceName) setSelectedVoiceName(pvs.defaultVoiceName);
          setSelectedVoicePublicOwnerId(pvs.defaultPublicOwnerId);
        }
        if (Array.isArray(data.voices) && data.voices.length > 0) {
          setVoices(data.voices);
          if (!data.projectVoiceSettings?.defaultVoiceId && (!selectedVoiceId || selectedVoiceId === '21m00Tcm4TlvDq8ikWAM')) {
            setSelectedVoiceId(defaultMaleArabicVoice.voiceId);
            setSelectedVoiceName(defaultMaleArabicVoice.name);
          }
        }
      } catch (err) {
        console.warn('[AIDirectorPanel] Failed to load voice library:', err);
      }
    }
    loadVoices();
    return () => {
      isMounted = false;
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
      }
    };
  }, [studio.projectId, studio.token]);

  const toggleAudioPreview = (rawUrl?: string) => {
    if (!rawUrl) return;

    if (playingAudioUrl === rawUrl) {
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
      }
      setPlayingAudioUrl(null);
      return;
    }

    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause();
    }

    const targetSrc =
      rawUrl.includes('elevenlabs.io') || rawUrl.includes('eleven-public-prod')
        ? toVoicePreviewProxyUrl(rawUrl)
        : rawUrl.startsWith('http')
          ? `/api/asset-proxy?url=${encodeURIComponent(rawUrl)}`
          : rawUrl;

    const audio = new Audio(targetSrc);
    audioPreviewRef.current = audio;
    setPlayingAudioUrl(rawUrl);

    audio.play().catch((err) => {
      console.warn('[AIDirectorPanel] Audio preview play failed:', err);
      setPlayingAudioUrl(null);
    });

    audio.onended = () => setPlayingAudioUrl(null);
    audio.onerror = () => setPlayingAudioUrl(null);
  };

  const currentProjectRatioLabel = useMemo(() => {
    const preset = ASPECT_RATIO_PRESETS.find((p) => p.id === studio.activePresetId);
    return preset ? `${preset.name} (${preset.width}×${preset.height})` : studio.activePresetId || '16:9';
  }, [studio.activePresetId]);

  /**
   * Compiles all included Project Media Library image assets (with their Vision analyses)
   * + manual brandAssets + logo override + background music into PreGenBrandAsset[].
   */
  const compileAllIncludedBrandAssets = useCallback((): PreGenBrandAsset[] => {
    const compiled: PreGenBrandAsset[] = [];
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();

    // 1. Include all non-excluded Project Media Library assets with their Vision intelligence
    for (const item of unifiedProjectImageAssets) {
      if (item.isExcluded || !item.url) continue;
      if (seenIds.has(item.assetId) || seenUrls.has(item.url)) continue;

      const analysis = item.analysis;
      const legacyRole: PreGenAssetRole =
        analysis?.legacyRole ||
        (analysis?.detectedRole === 'logo'
          ? 'logo'
          : analysis?.detectedRole === 'product' || analysis?.detectedRole === 'product_image'
            ? 'product_image'
            : analysis?.detectedRole === 'screenshot' || analysis?.detectedRole === 'ui_screenshot'
              ? 'ui_screenshot'
              : analysis?.detectedRole === 'person' || analysis?.detectedRole === 'broll' || analysis?.detectedRole === 'main_footage'
                ? 'main_footage'
                : 'supporting_visual');

      const visionResult: VisionAnalysisResult | undefined =
        analysis && analysis.status === 'completed'
          ? {
            description: analysis.description,
            detectedRole: legacyRole,
            canonicalRole: analysis.detectedRole,
            categories: analysis.categories,
            semanticTags: analysis.semanticTags,
            confidence: analysis.confidence,
            objects: analysis.semanticTags,
            purpose: analysis.description,
            visibleText: analysis.extractedText ? [analysis.extractedText] : undefined,
            extractedText: analysis.extractedText,
            textLanguage: analysis.textLanguage,
            brandName: analysis.brandName,
            isLogoCandidate: legacyRole === 'logo',
            composition: analysis.composition || { framing: 'medium', subjectPlacement: 'center' },
            dominantColors: analysis.dominantColors || [],
            suggestedPlacement: legacyRole === 'logo' ? 'overlay' : 'scene_specific',
            suggestedUsageRationale: analysis.description,
            contentHash: analysis.contentHash || item.assetId,
            imageWidth: analysis.imageWidth,
            imageHeight: analysis.imageHeight,
            aspectRatio: analysis.aspectRatio,
            hasTransparency: analysis.hasTransparency,
            analyzedAt: analysis.analyzedAt,
            modelUsed: analysis.modelVersion,
            modelVersion: analysis.modelVersion,
          }
          : undefined;

      compiled.push({
        id: item.assetId,
        name: item.name,
        url: item.url,
        mediaType: 'image',
        role: legacyRole,
        required: legacyRole === 'logo' || legacyRole === 'ui_screenshot' || legacyRole === 'product_image',
        reusable: legacyRole === 'logo',
        logoPlacement:
          legacyRole === 'logo'
            ? {
              position: logoPlacement,
              sizePercent: logoSizePercent,
              marginPercent: logoMarginPercent,
            }
            : undefined,
        width: analysis?.imageWidth,
        height: analysis?.imageHeight,
        visionAnalysis: visionResult,
        visionStatus: analysis?.status === 'completed' ? 'completed' : 'idle',
      });

      seenIds.add(item.assetId);
      seenUrls.add(item.url);
    }

    // 2. Include any custom non-image brandAssets (e.g. video assets)
    for (const custom of brandAssets) {
      if (excludedSet.has(custom.id)) continue;
      if (seenIds.has(custom.id) || seenUrls.has(custom.url)) continue;
      compiled.push(custom);
      seenIds.add(custom.id);
      seenUrls.add(custom.url);
    }

    // 3. Explicit Logo URL override from Advanced Settings
    if (logoUrl.trim() && !seenUrls.has(logoUrl.trim())) {
      compiled.unshift({
        id: `logo_override_${Date.now()}`,
        name: t('شعار العلامة التجارية المخصص', 'Custom Brand Logo'),
        role: 'logo',
        mediaType: 'image',
        url: logoUrl.trim(),
        required: true,
        reusable: true,
        logoPlacement: {
          position: logoPlacement,
          sizePercent: logoSizePercent,
          marginPercent: logoMarginPercent,
        },
      });
    }

    // 4. Explicit Background Music Bed
    if (backgroundMusicUrl.trim()) {
      const existingMusicIdx = compiled.findIndex((a) => a.role === 'background_music' || a.mediaType === 'audio');
      const musicItem: PreGenBrandAsset = {
        id: `music_${Date.now()}`,
        name: backgroundMusicName.trim() || t('الموسيقى التصويرية', 'Background Music Bed'),
        role: 'background_music',
        mediaType: 'audio',
        url: backgroundMusicUrl.trim(),
        required: true,
        reusable: true,
      };
      if (existingMusicIdx >= 0) {
        compiled[existingMusicIdx] = musicItem;
      } else {
        compiled.push(musicItem);
      }
    }

    return compiled;
  }, [
    unifiedProjectImageAssets,
    brandAssets,
    excludedSet,
    logoUrl,
    logoPlacement,
    logoSizePercent,
    logoMarginPercent,
    backgroundMusicUrl,
    backgroundMusicName,
    t,
  ]);

  /**
   * Measures the exact browser-decoded audio duration for a generated voiceover URL
   * using HTMLAudioElement so that VBR/CBR MP3 header estimates never truncate speech.
   */
  const measureBrowserAudioDuration = useCallback(
    async (rawAudioUrl?: string, fallbackDuration?: number): Promise<number> => {
      const safeFallback =
        typeof fallbackDuration === 'number' && Number.isFinite(fallbackDuration) && fallbackDuration > 0
          ? fallbackDuration
          : 0;
      if (!rawAudioUrl || typeof window === 'undefined' || typeof Audio === 'undefined') {
        return safeFallback;
      }

      const targetSrc = rawAudioUrl.startsWith('http')
        ? `/api/asset-proxy?url=${encodeURIComponent(rawAudioUrl)}`
        : rawAudioUrl;

      return new Promise<number>((resolve) => {
        const audio = new Audio();
        audio.preload = 'metadata';
        let settled = false;

        const finish = (val: number) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          audio.onloadedmetadata = null;
          audio.onerror = null;
          resolve(val);
        };

        const timer = setTimeout(() => {
          finish(safeFallback);
        }, 3000);

        audio.onloadedmetadata = () => {
          const decodedDur = audio.duration;
          if (typeof decodedDur === 'number' && Number.isFinite(decodedDur) && decodedDur > 0.2) {
            finish(Number(Math.max(safeFallback, decodedDur).toFixed(2)));
          } else {
            finish(safeFallback);
          }
        };

        audio.onerror = () => {
          finish(safeFallback);
        };

        audio.src = targetSrc;
      });
    },
    []
  );

  /**
   * Verifies all generated voiceovers in a plan against the browser's audio decoder
   * and expands any scene whose narration exceeds `scene.duration - 0.55s`.
   */
  const synchronizePlanWithBrowserAudioDurations = useCallback(
    async (plan: GeneratedDirectorPlan): Promise<GeneratedDirectorPlan> => {
      const updatedScenes = await Promise.all(
        plan.scenes.map(async (scene) => {
          const narration = scene.audioIntent?.narration;
          if (!narration?.audioUrl || narration.status !== 'generated') {
            return scene;
          }
          const authoritativeSpeechDur = await measureBrowserAudioDuration(
            narration.audioUrl,
            narration.targetDuration
          );
          if (!authoritativeSpeechDur || authoritativeSpeechDur <= 0) {
            return scene;
          }
          const requiredSceneDur = Number((0.15 + authoritativeSpeechDur + 0.40).toFixed(2));
          const syncedSceneDur = Math.max(scene.duration, requiredSceneDur);
          const updatedMotionGraphics = scene.motionGraphics
            ? { ...scene.motionGraphics, duration: syncedSceneDur }
            : undefined;

          return {
            ...scene,
            duration: syncedSceneDur,
            motionGraphics: updatedMotionGraphics,
            audioIntent: {
              ...scene.audioIntent,
              narration: {
                ...narration,
                targetDuration: authoritativeSpeechDur,
              },
            },
          };
        })
      );

      const newTotalDuration = Number(
        updatedScenes.reduce((acc, s) => acc + (Number(s.duration) || 0), 0).toFixed(2)
      );

      return {
        ...plan,
        totalDuration: newTotalDuration,
        scenes: updatedScenes,
      };
    },
    [measureBrowserAudioDuration]
  );

  /**
   * Materializes a GeneratedDirectorPlan onto the native Timeline, layers, cards, scenes, and assetSlots.
   */
  const materializePlanOntoTimeline = useCallback(
    (planToApply: GeneratedDirectorPlan) => {
      const result = DirectorProjectBuilder.buildProject({
        plan: planToApply,
        projectId: studio.projectId,
        activePresetId: studio.activePresetId,
        mode: applyMode,
        existingItems: studio.videoTrackItems,
        existingLayers: studio.layersState,
        existingCards: studio.cards,
        existingScenes: studio.scenes,
        existingSlots: studio.assetSlots,
      });

      // Preserve assetAnalyses inside aiMetadata when updating project aiMetadata
      const mergedAiMetadata = {
        ...(studio.aiMetadata || {}),
        ...(result.aiMetadata || {}),
        assetAnalyses: {
          ...(studio.aiMetadata?.assetAnalyses || {}),
          ...assetVisionAnalyses,
        },
        excludedAssetIds: Array.from(excludedSet),
      };

      studio.setVideoTrackItems(result.timelineItems);
      studio.setLayersState(result.layers);
      studio.setManualLayerCount(result.manualLayerCount);
      studio.setCards(result.cards);
      studio.setScenes(result.scenes);
      studio.setAssetSlots(result.assetSlots);
      studio.setStyleTokens(result.styleTokens);
      studio.setAiMetadata(mergedAiMetadata);

      if (applyMode === 'replace' && result.activePresetId) {
        studio.setActivePresetId(result.activePresetId);
      }

      studio.recordHistory(
        result.cards,
        result.timelineItems,
        result.layers,
        result.manualLayerCount,
        result.scenes,
        result.assetSlots
      );

      studio.setHasDismissedEmptyOverlay(true);

      toast.success(
        applyMode === 'replace'
          ? t('تم إنشاء الفيديو وتجميعه بالكامل على التايم لاين! 🎬', 'Your video has been assembled on the Timeline! 🎬')
          : t('تمت إضافة المشاهد الجديدة إلى التايم لاين بنجاح! 🎬', 'New scenes appended to Timeline! 🎬')
      );

      studio.setActiveLeftTool('properties');
    },
    [studio, applyMode, assetVisionAnalyses, excludedSet, t]
  );

  // Consume only the job submitted by this panel. Unrelated completed jobs must not
  // replace the current plan or trigger an unintended Timeline application.
  useEffect(() => {
    if (!studio.aiGenerationCenter || !activeDirectorJobId) return;
    const job = studio.aiGenerationCenter.jobs.find((item) => item.id === activeDirectorJobId);
    if (!job || ['queued', 'running', 'waiting_provider', 'saving', 'cancel_requested'].includes(job.status)) return;
    if (!claimStudioDirectorCompletionOnce(handledDirectorJobIdsRef.current, job.id)) return;

    if (job.status !== 'completed' || !job.result?.plan) {
      autoBuildDirectorJobIdsRef.current.delete(job.id);
      directorSubmissionGateRef.current.finish(job.id);
      setActiveDirectorJobId(null);
      setIsGenerating(false);
      setActiveProductionStep(0);
      setGenerationError(job.errorMessage || (job.status === 'cancelled'
        ? t('تم إلغاء التوليد', 'Generation was cancelled')
        : t('تعذر إكمال توليد الخطة', 'The plan generation did not complete')));
      return;
    }

    void (async () => {
      try {
        const plan = await synchronizePlanWithBrowserAudioDurations(job.result!.plan!);
        setGeneratedPlan(plan);
        if (autoBuildDirectorJobIdsRef.current.delete(job.id)) {
          setActiveProductionStep(7);
          materializePlanOntoTimeline(plan);
          setActiveProductionStep(8);
        } else {
          toast.success(
            t('تم إعداد خطة المشاهد واختيار الأصول بنجاح! راجع الخطة ثم أنشئ الفيديو.', 'Scene plan & visuals ready! Review the plan then create your video.'),
            { icon: '✨' }
          );
        }
        setStage('review');
      } catch (error: any) {
        autoBuildDirectorJobIdsRef.current.delete(job.id);
        setGenerationError(error?.message || t('تعذر تجهيز الخطة الناتجة', 'Could not prepare the generated plan'));
      } finally {
        directorSubmissionGateRef.current.finish(job.id);
        setActiveDirectorJobId(null);
        setIsGenerating(false);
        setActiveProductionStep(0);
      }
    })();
  }, [studio.aiGenerationCenter?.jobs, activeDirectorJobId, synchronizePlanWithBrowserAudioDurations, materializePlanOntoTimeline, t]);

  /**
   * Generates the scene plan (and optionally auto-builds the Timeline immediately when autoBuildTimeline === true).
   * Updates the 8-step production progress tracker honestly at each real milestone.
   */
  const handleGeneratePlan = async (autoBuildTimeline: boolean = false) => {
    if (isGenerating || directorSubmissionGateRef.current.isBusy) return;
    if (!prompt.trim()) {
      toast.error(t("يرجى كتابة فكرة أو وصف الفيديو أولاً", "Please describe your video first"));
      return;
    }

    setIsGenerating(true);
    setGenerationError(null);
    setActiveProductionStep(1);
    try {
      setActiveProductionStep(2);
      const compiledBrandAssets = compileAllIncludedBrandAssets();
      if (!studio.aiGenerationCenter) {
        throw new Error(t("مركز التوليد غير متاح حالياً", "Generation center is unavailable"));
      }

      // Submit one durable job; the synchronous route is intentionally not a fallback.
      const submitted = await directorSubmissionGateRef.current.submit(async () => {
        const result = await studio.aiGenerationCenter!.startGeneration({
          prompt: prompt.trim(),
          targetDuration: duration,
          aspectRatio,
          stylePreset,
          language: /[\u0600-\u06FF]/.test(prompt.trim()) ? "ar" : uiLang,
          includeStockMedia: includeStock,
          voiceId: selectedVoiceId,
          voiceName: selectedVoiceName,
          generateNarrationAudio: generateNarrationAuto,
          brandAssets: compiledBrandAssets,
          generateVisualFallbacks: true,
          backgroundMusicUrl: backgroundMusicUrl.trim() || undefined,
          backgroundMusicName: backgroundMusicName.trim() || undefined,
          referenceStyleProfile: enableReferenceStyling && referenceStyleProfile ? referenceStyleProfile : undefined,
          referenceStyleStrength,
          enableReferenceStyling: Boolean(enableReferenceStyling && referenceStyleProfile),
          // Timeline application happens once in this panel after the durable result is read.
          autoBuildTimeline: false,
        });
        return result ? { id: result.id, job: result, deduplicated: Boolean(result.deduplicated) } : null;
      });

      if (!submitted) throw new Error(t("فشل بدء عملية التوليد", "Failed to start generation"));
      if (submitted.deduplicated) {
        directorSubmissionGateRef.current.finish(submitted.id);
        setIsGenerating(false);
        setActiveProductionStep(0);
        return;
      }

      if (autoBuildTimeline) autoBuildDirectorJobIdsRef.current.add(submitted.id);
      setActiveDirectorJobId(submitted.id);
      setActiveProductionStep(3);
    } catch (err: any) {
      console.error("[AIDirectorPanel] Error:", err);
      setGenerationError(err.message || t("حدث خطأ غير متوقع أثناء المعالجة", "Unexpected error during generation"));
      setIsGenerating(false);
      setActiveProductionStep(0);
    }
  };

  // Single scene voiceover generation in Stage 3
  const handleGenerateVoiceoverForScene = async (sceneId: string) => {
    if (!generatedPlan) return;
    const targetScene = generatedPlan.scenes.find((s) => s.sceneId === sceneId);
    if (!targetScene || !targetScene.scriptSegment) return;

    const sceneOverride = voiceSettings?.perSceneOverrides?.[sceneId];
    setGeneratingVoiceSceneId(sceneId);
    try {
      const res = await fetch('/api/ai/director/generate-voiceover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          sceneId,
          text: targetScene.scriptSegment,
          voiceId: sceneOverride?.voiceId || selectedVoiceId,
          voiceName: sceneOverride?.voiceName || selectedVoiceName,
          publicOwnerId: sceneOverride?.publicOwnerId || selectedVoicePublicOwnerId,
          narrationControls: sceneOverride?.controls || voiceSettings?.narrationControls,
          projectId: studio.projectId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          (uiLang === 'ar' ? data.messageAr : data.messageEn) ||
          data.messageAr ||
          data.messageEn ||
          data.error ||
          t('فشل توليد التعليق الصوتي', 'Voiceover generation failed')
        );
      }

      const authoritativeDur = await measureBrowserAudioDuration(data.audioUrl, data.duration);

      setGeneratedPlan((prev) => {
        if (!prev) return prev;
        const updatedScenes = prev.scenes.map((s) => {
          if (s.sceneId !== sceneId) return s;
          const nextSpeechDur = authoritativeDur > 0 ? authoritativeDur : (s.audioIntent.narration.targetDuration || s.duration);
          const nextSceneDur = authoritativeDur > 0
            ? Math.max(s.duration, Number((0.15 + authoritativeDur + 0.40).toFixed(2)))
            : s.duration;
          return {
            ...s,
            duration: nextSceneDur,
            motionGraphics: s.motionGraphics ? { ...s.motionGraphics, duration: nextSceneDur } : undefined,
            audioIntent: {
              ...s.audioIntent,
              narration: {
                ...s.audioIntent.narration,
                audioUrl: data.audioUrl,
                assetId: data.assetId,
                generationId: data.generationId,
                targetDuration: nextSpeechDur,
                status: 'generated' as const,
                errorMessage: undefined,
              },
            },
          };
        });
        const nextTotalDur = Number(updatedScenes.reduce((acc, sc) => acc + sc.duration, 0).toFixed(2));
        return {
          ...prev,
          totalDuration: nextTotalDur,
          scenes: updatedScenes,
        };
      });

      toast.success(t('تم توليد التعليق الصوتي ومزامنة مدة المشهد بنجاح!', 'Voiceover generated and scene duration synced!'), { icon: '🎙️' });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Voiceover error:', err);
      toast.error(err?.message || t('فشل توليد التعليق الصوتي', 'Voiceover generation failed'));
    } finally {
      setGeneratingVoiceSceneId(null);
    }
  };

  // Batch voiceover generation in Stage 3
  const handleGenerateAllVoiceovers = async () => {
    if (!generatedPlan) return;
    const scenesToGenerate = generatedPlan.scenes.filter(
      (s) => s.scriptSegment && s.audioIntent?.narration?.status !== 'generated'
    );
    if (scenesToGenerate.length === 0) {
      toast(t('جميع المشاهد تحتوي بالفعل على تعليق صوتي جاهز.', 'All scenes already have voiceovers.'), { icon: 'ℹ️' });
      return;
    }

    setIsGeneratingAllVoice(true);
    try {
      const res = await fetch('/api/ai/director/generate-voiceover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          scenes: scenesToGenerate.map((s) => {
            const ov = voiceSettings?.perSceneOverrides?.[s.sceneId];
            return {
              sceneId: s.sceneId,
              text: s.scriptSegment,
              voiceId: ov?.voiceId || selectedVoiceId,
              voiceName: ov?.voiceName || selectedVoiceName,
              publicOwnerId: ov?.publicOwnerId || selectedVoicePublicOwnerId,
              narrationControls: ov?.controls || voiceSettings?.narrationControls,
            };
          }),
          projectId: studio.projectId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          (uiLang === 'ar' ? data.messageAr : data.messageEn) ||
          data.messageAr ||
          data.messageEn ||
          data.error ||
          t('فشل توليد التعليقات الصوتية', 'Batch voiceover failed')
        );
      }

      const resultMap = new Map<string, any>();
      for (const r of data.results || []) {
        if (r && r.success && r.audioUrl) {
          const authDur = await measureBrowserAudioDuration(r.audioUrl, r.duration);
          resultMap.set(r.sceneId, { ...r, authoritativeDuration: authDur });
        } else if (r) {
          resultMap.set(r.sceneId, r);
        }
      }

      setGeneratedPlan((prev) => {
        if (!prev) return prev;
        const updatedScenes = prev.scenes.map((s) => {
          const r = resultMap.get(s.sceneId);
          if (!r || !r.success) return s;
          const nextSpeechDur = r.authoritativeDuration > 0 ? r.authoritativeDuration : (r.duration || s.audioIntent.narration.targetDuration || s.duration);
          const nextSceneDur = nextSpeechDur > 0
            ? Math.max(s.duration, Number((0.15 + nextSpeechDur + 0.40).toFixed(2)))
            : s.duration;
          return {
            ...s,
            duration: nextSceneDur,
            motionGraphics: s.motionGraphics ? { ...s.motionGraphics, duration: nextSceneDur } : undefined,
            audioIntent: {
              ...s.audioIntent,
              narration: {
                ...s.audioIntent.narration,
                audioUrl: r.audioUrl,
                assetId: r.assetId,
                generationId: r.generationId,
                targetDuration: nextSpeechDur,
                status: 'generated' as const,
                errorMessage: undefined,
              },
            },
          };
        });
        const nextTotalDur = Number(updatedScenes.reduce((acc, sc) => acc + sc.duration, 0).toFixed(2));
        return {
          ...prev,
          totalDuration: nextTotalDur,
          scenes: updatedScenes,
        };
      });

      toast.success(t('تم توليد جميع المقاطع الصوتية ومزامنة توقيت المشاهد بنجاح!', 'All voiceovers generated and scene timings synced!'), { icon: '🎙️' });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Batch voice error:', err);
      toast.error(err?.message || t('فشل توليد المقاطع الصوتية', 'Batch voiceover failed'));
    } finally {
      setIsGeneratingAllVoice(false);
    }
  };

  // Apply Approved Plan in Stage 3
  const handleApplyPlan = async () => {
    if (!generatedPlan) return;
    try {
      const syncedPlan = await synchronizePlanWithBrowserAudioDurations(generatedPlan);
      setGeneratedPlan(syncedPlan);
      materializePlanOntoTimeline(syncedPlan);
    } catch (applyErr: any) {
      console.error('[AIDirectorPanel] Apply error:', applyErr);
      toast.error(`${t('فشل تطبيق الخطة:', 'Failed to apply plan:')} ${applyErr.message}`);
    }
  };

  const productionSteps: ProductionProgressStep[] = useMemo(() => {
    const rawSteps = [
      { id: 1, labelAr: 'فهم فكرة الفيديو والهدف الإبداعي', labelEn: 'Understanding your video' },
      { id: 2, labelAr: 'تحليل الصور وأصول العلامة التجارية', labelEn: 'Analyzing your images and brand assets' },
      { id: 3, labelAr: 'تخطيط المشاهد والسيناريو', labelEn: 'Planning the scenes' },
      { id: 4, labelAr: 'اختيار المرئيات والشعار المناسب', labelEn: 'Selecting the right visuals' },
      { id: 5, labelAr: 'تصميم الرسوم المتحركة والموشن جرافيك', labelEn: 'Creating animations and graphics' },
      { id: 6, labelAr: 'تجهيز التعليق الصوتي والمؤثرات', labelEn: 'Preparing voice and audio' },
      { id: 7, labelAr: 'تجميع الفيديو على التايم لاين', labelEn: 'Assembling the video' },
      { id: 8, labelAr: 'مراجعة النتيجة النهائية', labelEn: 'Reviewing the final result' },
    ];
    return rawSteps.map((s) => ({
      ...s,
      status:
        activeProductionStep === 0
          ? 'waiting'
          : s.id < activeProductionStep
            ? 'done'
            : s.id === activeProductionStep
              ? 'active'
              : 'waiting',
    }));
  }, [activeProductionStep]);

  const roleBadgeLabel = (role?: string) => {
    switch (role) {
      case 'logo':
        return t('شعار العلامة', 'Company Logo');
      case 'product':
      case 'product_image':
        return t('صورة منتج', 'Product Image');
      case 'screenshot':
      case 'ui_screenshot':
        return t('لقطة شاشة', 'UI Screenshot');
      case 'person':
        return t('شخصية / متحدث', 'Person');
      case 'broll':
      case 'main_footage':
        return t('لقطة رئيسية', 'Primary Footage');
      case 'illustration':
        return t('رسم توضيحي', 'Illustration');
      case 'icon':
        return t('أيقونة', 'Icon');
      default:
        return t('عنصر بصري داعم', 'Supporting Visual');
    }
  };

  return (
    <div
      className="h-full flex flex-col bg-[#0A121D] text-white overflow-hidden select-none"
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {/* Clean Header with 3-Stage Stepper & Language Toggle */}
      <div className="p-3.5 border-b border-white/10 bg-[#0E1726]/90 flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-gradient-to-br from-[#00B4D8]/20 to-[#90E0EF]/10 border border-[#00B4D8]/30 text-[#00B4D8] shrink-0">
              <Wand2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-white truncate">
                {t('مخرج الفيديو الذكي', 'AI Video Director')}
              </h3>
              <p className="text-[11px] text-gray-400 truncate">
                {stage === 'brief'
                  ? t('اوصف فكرتك وسيتولى الذكاء الاصطناعي الإخراج الكامل', 'Describe your idea and AI will direct the entire video')
                  : stage === 'assets'
                    ? t('فهم العلامة التجارية وتحليل صور المشروع تلقائياً', 'Automatic brand & project media understanding')
                    : t('مراجعة المشاهد والأصول المختارة قبل الإنشاء', 'Review scenes & matched visuals before creating')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {studio.projectId && (
              <Link
                href={`/${routeLocale === 'en' ? 'en' : 'ar'}/projects/${studio.projectId}/create`}
                data-testid="studio-open-creation-chat"
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-cyan-500/15 border border-white/10 hover:border-cyan-400/30 text-[10px] font-semibold text-cyan-200 flex items-center gap-1 transition-colors"
                title={t('فتح محادثة الإنشاء بالذكاء الاصطناعي', 'Open AI Creation Chat')}
              >
                <Sparkles className="w-3 h-3 text-cyan-300" />
                <span className="hidden sm:inline">{t('محادثة AI', 'AI Chat')}</span>
              </Link>
            )}
            {studio.aiGenerationCenter && (
              <button
                type="button"
                onClick={() => studio.aiGenerationCenter.openCenter()}
                className="px-2.5 py-1 rounded-lg bg-[#00B4D8]/15 hover:bg-[#00B4D8]/25 border border-[#00B4D8]/30 text-[10px] font-bold text-[#90E0EF] flex items-center gap-1.5 transition-colors"
                title={t('عرض مركز وسجل التوليدات السابقة', 'Open AI Generation Center History')}
              >
                <Sparkles className="w-3 h-3 text-[#00B4D8]" />
                <span className="hidden sm:inline">{t('سجل التوليدات', 'History')}</span>
                {studio.aiGenerationCenter.completedJobs.length > 0 && (
                  <span className="px-1 py-0.2 rounded-full bg-white/10 text-[9px] font-mono">
                    {studio.aiGenerationCenter.completedJobs.length}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setUiLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-semibold text-gray-300 flex items-center gap-1 shrink-0 transition-colors"
              title={t('Switch interface to English', 'التبديل إلى العربية')}
            >
              <Globe className="w-3 h-3 text-[#00B4D8]" />
              <span>{isAr ? 'EN' : 'عربي'}</span>
            </button>
          </div>
        </div>

        {/* Live Running Background Job Banner */}
        {studio.aiGenerationCenter?.activeJobs?.[0] && (
          <div className="p-2.5 rounded-xl bg-[#00B4D8]/10 border border-[#00B4D8]/30 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-3.5 h-3.5 text-[#00B4D8] animate-spin shrink-0" />
              <div className="min-w-0">
                <span className="font-bold text-white block truncate">
                  {t('عملية جارية بالخلفية:', 'Running in Background:')} {studio.aiGenerationCenter.activeJobs[0].stageLabel}
                </span>
                <span className="text-[10px] text-[#90E0EF] font-mono">
                  {studio.aiGenerationCenter.activeJobs[0].progress}% • {studio.aiGenerationCenter.activeJobs[0].configuration.aspectRatio}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => studio.aiGenerationCenter.openCenter(studio.aiGenerationCenter.activeJobs[0].id)}
              className="py-1 px-2.5 rounded-lg bg-[#00B4D8]/20 hover:bg-[#00B4D8]/30 text-[#90E0EF] text-[10px] font-bold shrink-0 transition-colors"
            >
              {t('متابعة', 'Monitor')}
            </button>
          </div>
        )}

        {/* Workspace Mode Switcher: Classic AI Director vs AI Creative Brain */}
        <div className="grid grid-cols-2 gap-1.5 bg-[#070C14] p-1 rounded-xl border border-white/10">
          <button
            type="button"
            onClick={() => setWorkspaceMode('director')}
            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 ${workspaceMode === 'director'
                ? 'bg-[#00B4D8]/20 text-[#90E0EF] border border-[#00B4D8]/40'
                : 'text-gray-400 hover:text-white border border-transparent'
              }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span className="truncate">{t('المخرج الذكي (سريع)', 'Classic AI Director')}</span>
          </button>

          <button
            type="button"
            onClick={() => setWorkspaceMode('creative_brain')}
            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 ${workspaceMode === 'creative_brain'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                : 'text-gray-400 hover:text-white border border-transparent'
              }`}
          >
            <Brain className="w-3.5 h-3.5" />
            <span className="truncate">{t('العقل الإبداعي (AI Brain)', 'AI Creative Brain')}</span>
          </button>
        </div>

        {/* Simplified 3-Stage Navigation Pill Bar */}
        {workspaceMode === 'director' && (
          <div className="grid grid-cols-3 gap-1.5 bg-[#070C14] p-1 rounded-xl border border-white/[0.06]">
            <button
              type="button"
              onClick={() => setStage('brief')}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 ${stage === 'brief'
                  ? 'bg-[#00B4D8] text-[#0b0e14] shadow-sm'
                  : 'text-gray-400 hover:text-white'
                }`}
            >
              <span className="w-4 h-4 rounded-full bg-black/20 flex items-center justify-center text-[10px]">1</span>
              <span className="truncate">{t('فكرة الفيديو', 'Describe')}</span>
            </button>

            <button
              type="button"
              onClick={() => setStage('assets')}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 ${stage === 'assets'
                  ? 'bg-[#00B4D8] text-[#0b0e14] shadow-sm'
                  : 'text-gray-400 hover:text-white'
                }`}
            >
              <span className="w-4 h-4 rounded-full bg-black/20 flex items-center justify-center text-[10px]">2</span>
              <span className="truncate">{t('الهوية والصور', 'Brand & Media')}</span>
              {assetSummaryStats.total > 0 && (
                <span
                  className={`px-1 py-0.2 rounded text-[9px] font-mono ${stage === 'assets' ? 'bg-black/20 text-[#0b0e14]' : 'bg-[#00B4D8]/20 text-[#00B4D8]'
                    }`}
                >
                  {assetSummaryStats.total}
                </span>
              )}
            </button>

            <button
              type="button"
              disabled={!generatedPlan}
              onClick={() => generatedPlan && setStage('review')}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 ${stage === 'review'
                  ? 'bg-[#00B4D8] text-[#0b0e14] shadow-sm'
                  : generatedPlan
                    ? 'text-gray-300 hover:text-white'
                    : 'text-gray-600 cursor-not-allowed'
                }`}
            >
              <span className="w-4 h-4 rounded-full bg-black/20 flex items-center justify-center text-[10px]">3</span>
              <span className="truncate">{t('المراجعة والإنشاء', 'Review & Create')}</span>
            </button>
          </div>
        )}
      </div>

      {/* 8-Step Production Progress Overlay Modal when Generating */}
      {workspaceMode === 'director' && isGenerating && (
        <div className="p-4 bg-[#12151c] border-b border-[#00B4D8]/30 space-y-3 shrink-0 animate-fadeIn">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 text-[#00B4D8] animate-spin" />
              <span className="text-xs font-bold text-white">
                {t('جارٍ إنتاج الفيديو بالذكاء الاصطناعي...', 'AI Director is producing your video...')}
              </span>
            </div>
            <span className="text-[10px] font-mono text-[#00B4D8] bg-[#00B4D8]/10 px-2 py-0.5 rounded-full">
              {activeProductionStep}/8
            </span>
          </div>

          <div className="grid grid-cols-1 gap-1.5">
            {productionSteps.map((step) => (
              <div
                key={step.id}
                className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[11px] transition-all ${step.status === 'active'
                    ? 'bg-[#00B4D8]/15 border border-[#00B4D8]/40 text-white font-semibold'
                    : step.status === 'done'
                      ? 'bg-emerald-500/10 text-emerald-300'
                      : 'text-gray-500'
                  }`}
              >
                {step.status === 'done' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : step.status === 'active' ? (
                  <Loader2 className="w-3.5 h-3.5 text-[#00B4D8] animate-spin shrink-0" />
                ) : (
                  <span className="w-3.5 h-3.5 rounded-full border border-gray-600 flex items-center justify-center text-[9px] shrink-0">
                    {step.id}
                  </span>
                )}
                <span className="truncate">{isAr ? step.labelAr : step.labelEn}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Scrollable Body */}
      {workspaceMode === 'creative_brain' ? (
        <AICreativeBrainView
          studio={studio}
          uiLang={uiLang}
          sharedBrief={prompt}
          onBriefChange={setPrompt}
          sharedDuration={duration}
          onDurationChange={setDuration}
          sharedAspectRatio={aspectRatio}
          onAspectRatioChange={(nextAr) => {
            if (nextAr === '16:9' || nextAr === '9:16' || nextAr === '1:1') {
              setAspectRatio(nextAr);
            }
          }}
          sharedLogoUrl={logoUrl}
          availableAssets={[
            ...unifiedProjectImageAssets
              .filter((a) => !a.isExcluded)
              .map<CreativeAvailableAssetInput>((a) => ({
                id: a.assetId,
                name: a.name,
                mediaType: 'image',
                role: a.analysis?.detectedRole || a.analysis?.legacyRole,
                description: a.analysis?.description,
                url: a.url,
              })),
            ...brandAssets
              .filter((b) => b.mediaType !== 'image' && !excludedSet.has(b.id))
              .map<CreativeAvailableAssetInput>((b) => ({
                id: b.id,
                name: b.name,
                mediaType: b.mediaType,
                role: b.role,
                url: b.url,
              })),
          ]}
          onReturnToDirector={() => setWorkspaceMode('director')}
        />
      ) : (
        <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
          {/* ============================================================
            STAGE 1: DESCRIBE YOUR VIDEO (فكرة الفيديو)
           ============================================================ */}
          {stage === 'brief' && (
            <div className="space-y-4">
              {/* Primary Prompt Card */}
              <div className="p-3.5 rounded-2xl bg-[#181c26]/90 border border-white/10 space-y-3 shadow-inner">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#00B4D8]" />
                    {t('عايز تعمل فيديو عن إيه؟', 'What video would you like to create?')}
                  </label>
                  {prompt.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPrompt('')}
                      className="text-[10px] text-gray-400 hover:text-white transition-colors"
                    >
                      {t('مسح النص', 'Clear')}
                    </button>
                  )}
                </div>

                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={5}
                  placeholder={t(
                    'اكتب فكرة الفيديو، أو الصق السكريبت، أو صف منتجك وجمهورك المستهدف...\nمثال: إعلان لمدة 30 ثانية عن استوديو معجم يوضح سهولة مونتاج الفيديو بالذكاء الاصطناعي.',
                    'Describe your video idea, paste a script, or explain your product and target audience...\nExample: A 30-second promo for Muejam Studio showcasing AI-powered video editing.'
                  )}
                  className="w-full rounded-xl bg-[#0b0e14] border border-white/10 focus:border-[#00B4D8] focus:ring-1 focus:ring-[#00B4D8]/30 p-3 text-xs text-white placeholder-gray-500 leading-relaxed resize-none outline-none transition-all"
                />

                {/* 5 Quick Suggestion Chips */}
                <div className="space-y-1.5">
                  <span className="text-[10px] text-gray-400 block">
                    {t('أو ابدأ بقالب جاهز بضغطة واحدة:', 'Or start with a quick suggestion:')}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTION_CHIPS.map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setPrompt(isAr ? chip.promptAr : chip.promptEn)}
                        className="text-[11px] px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-[#00B4D8]/20 text-gray-200 hover:text-[#90E0EF] border border-white/10 hover:border-[#00B4D8]/40 transition-all"
                      >
                        {isAr ? chip.labelAr : chip.labelEn}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Automatic Project Assets Intelligence Pill (Links to Stage 2) */}
              <div
                onClick={() => setStage('assets')}
                className="p-3 rounded-xl bg-gradient-to-r from-[#00B4D8]/10 via-[#181c26] to-emerald-500/10 border border-[#00B4D8]/25 hover:border-[#00B4D8]/50 cursor-pointer transition-all flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-lg bg-[#00B4D8]/15 text-[#00B4D8] shrink-0">
                    <ImageIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-white block truncate">
                      {assetSummaryStats.total === 0
                        ? t('لم يتم رفع صور للمشروع بعد (اضغط لإضافة شعار أو صور)', 'No project images uploaded yet (Click to add logo or visuals)')
                        : t(
                          `تم التعرف على ${assetSummaryStats.total} صور في مكتبة المشروع`,
                          `Detected ${assetSummaryStats.total} images in your Project Assets`
                        )}
                    </span>
                    <span className="text-[10px] text-gray-400 block truncate">
                      {assetSummaryStats.analyzingCount > 0
                        ? t(
                          `جارٍ تحليل ${assetSummaryStats.analyzingCount} صورة تلقائياً عبر الذكاء الاصطناعي...`,
                          `Automatically analyzing ${assetSummaryStats.analyzingCount} image(s) with AI Vision...`
                        )
                        : assetSummaryStats.total > 0
                          ? t(
                            `${assetSummaryStats.logos} شعار • ${assetSummaryStats.products} منتج • ${assetSummaryStats.screenshots} لقطة شاشة`,
                            `${assetSummaryStats.logos} logo(s) • ${assetSummaryStats.products} product(s) • ${assetSummaryStats.screenshots} screenshot(s)`
                          )
                          : t(
                            'سيقوم المخرج الذكي بتحليل أي صورة ترفعها واختيار الأنسب لكل مشهد',
                            'AI Director automatically analyzes uploaded images and matches them to scenes'
                          )}
                    </span>
                  </div>
                </div>
                <span className="text-[10px] font-semibold text-[#00B4D8] shrink-0">
                  {t('مراجعة ←', 'Review →')}
                </span>
              </div>

              {/* Basic Optional Choices: Platform / Aspect Ratio & Duration */}
              <div className="grid grid-cols-1 gap-3 p-3.5 rounded-2xl bg-[#181c26]/60 border border-white/[0.07]">
                {/* Aspect Ratio */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-gray-300 flex items-center gap-1.5">
                      <Layout className="w-3.5 h-3.5 text-[#00B4D8]" />
                      {t('مقاس الفيديو والمنصة', 'Platform & Aspect Ratio')}
                    </label>
                    <span className="text-[10px] text-gray-400 font-mono">
                      {currentProjectRatioLabel}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ASPECT_RATIOS.map((ar) => (
                      <button
                        key={ar.id}
                        type="button"
                        onClick={() => setAspectRatio(ar.id)}
                        className={`p-2 rounded-xl border text-center transition-all ${aspectRatio === ar.id
                            ? 'bg-[#00B4D8]/15 border-[#00B4D8] text-white'
                            : 'bg-[#0b0e14] border-white/10 text-gray-400 hover:text-white'
                          }`}
                      >
                        <div className="text-[11px] font-bold">{isAr ? ar.labelAr : ar.labelEn}</div>
                        <div className="text-[9px] opacity-70">{isAr ? ar.descAr : ar.descEn}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Approximate Duration */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-gray-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#00B4D8]" />
                      {t('المدة التقريبية للفيديو', 'Approximate Duration')}
                    </label>
                    <span className="text-[11px] font-mono text-[#00B4D8] font-bold">
                      {duration} {t('ثانية', 'sec')}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {DURATION_PRESETS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDuration(d)}
                        className={`py-1.5 rounded-lg text-xs font-mono font-semibold border transition-all ${duration === d
                            ? 'bg-[#00B4D8] border-[#00B4D8] text-[#0b0e14]'
                            : 'bg-[#0b0e14] border-white/10 text-gray-400 hover:text-white'
                          }`}
                      >
                        {d}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Collapsible Advanced Settings (Collapsed by Default) */}
              <div className="rounded-2xl border border-white/10 bg-[#0E1726]/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvancedSettings((prev) => !prev)}
                  className="w-full p-3 flex items-center justify-between text-xs font-semibold text-gray-300 hover:text-white hover:bg-white/[0.02] transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Sliders className="w-3.5 h-3.5 text-[#00B4D8]" />
                    {t('إعدادات متقدمة (الصوت، الموسيقى، الأسلوب البصري، فيديو مرجعي)', 'Advanced Settings (Voice, Music, Visual Style, Reference Video)')}
                  </span>
                  {showAdvancedSettings ? (
                    <ChevronUp className="w-4 h-4 text-gray-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-gray-400" />
                  )}
                </button>

                {showAdvancedSettings && (
                  <div className="p-3.5 pt-1 border-t border-white/10 space-y-4">
                    {/* 1. Visual Style Preset */}
                    <div className="space-y-1.5 pt-2">
                      <label className="text-[11px] font-semibold text-gray-300 flex items-center gap-1.5">
                        <Palette className="w-3.5 h-3.5 text-[#00B4D8]" />
                        {t('الطابع البصري وحركة الكاميرا', 'Visual Style Preset')}
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {STYLE_PRESETS.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setStylePreset(st.id)}
                            className={`p-2 rounded-xl border text-start transition-all ${stylePreset === st.id
                                ? 'bg-[#00B4D8]/15 border-[#00B4D8] text-white'
                                : 'bg-[#0b0e14] border-white/10 text-gray-400 hover:text-white'
                              }`}
                          >
                            <div className="text-[11px] font-bold">{isAr ? st.labelAr : st.labelEn}</div>
                            <div className="text-[9px] text-gray-400 mt-0.5">{isAr ? st.descAr : st.descEn}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 2. Reference Video Style (Gemma 4 Vision) */}
                    <div className="p-3 rounded-xl bg-[#0b0e14] border border-white/10 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#90E0EF] flex items-center gap-1.5">
                          <Video className="w-3.5 h-3.5 text-[#00B4D8]" />
                          {t('محاكاة أسلوب فيديو مرجعي (اختياري)', 'Reference Video Style Extraction (Optional)')}
                        </span>
                        {referenceVideoFile && (
                          <button
                            type="button"
                            onClick={handleRemoveReferenceVideo}
                            className="text-[10px] text-red-400 hover:text-red-300 flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            {t('إزالة', 'Remove')}
                          </button>
                        )}
                      </div>

                      {!referenceVideoFile ? (
                        <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-dashed border-white/15 hover:border-[#00B4D8]/50 bg-white/[0.02] cursor-pointer text-[11px] text-gray-300">
                          <Upload className="w-3.5 h-3.5 text-[#00B4D8]" />
                          <span>{t('ارفع فيديو مرجعي لاستخلاص ألوانه وإيقاعه البصري', 'Upload a reference video to extract its palette & motion style')}</span>
                          <input
                            type="file"
                            accept="video/mp4,video/webm,video/quicktime"
                            onChange={handleReferenceVideoSelected}
                            className="hidden"
                          />
                        </label>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[11px] text-gray-300">
                            <span className="truncate">{referenceVideoFile.name}</span>
                            {!referenceStyleProfile && (
                              <button
                                type="button"
                                disabled={isAnalyzingReference}
                                onClick={handleAnalyzeReferenceVideo}
                                className="px-2.5 py-1 rounded-lg bg-[#00B4D8] text-[#0b0e14] font-bold text-[10px] flex items-center gap-1"
                              >
                                {isAnalyzingReference ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                                <span>{t('تحليل الأسلوب', 'Analyze Style')}</span>
                              </button>
                            )}
                          </div>
                          {referenceStyleProfile && (
                            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-200 flex items-center justify-between">
                              <span>
                                ✓ {t('تم استخلاص النمط:', 'Style extracted:')} {referenceStyleProfile.visualStyle.styleFamily}
                              </span>
                              <div className="flex items-center gap-1">
                                {(['subtle', 'balanced', 'strong'] as const).map((str) => (
                                  <button
                                    key={str}
                                    type="button"
                                    onClick={() => setReferenceStyleStrength(str)}
                                    className={`px-1.5 py-0.5 rounded text-[9px] ${referenceStyleStrength === str ? 'bg-[#00B4D8] text-black font-bold' : 'bg-white/10 text-gray-300'
                                      }`}
                                  >
                                    {str}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 3. Voiceover & Curated ElevenLabs Voice Selection */}
                    <div className="p-3 rounded-xl bg-[#0b0e14] border border-white/10 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-gray-200 flex items-center gap-1.5">
                          <Mic className="w-3.5 h-3.5 text-[#00B4D8]" />
                          {t('التعليق الصوتي الذكي التلقائي', 'Automatic Smart Voiceover')}
                        </span>
                        <input
                          type="checkbox"
                          checked={generateNarrationAuto}
                          onChange={(e) => setGenerateNarrationAuto(e.target.checked)}
                          className="rounded border-white/20 bg-black text-[#00B4D8]"
                        />
                      </div>

                      {generateNarrationAuto && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[10px] text-gray-400">
                            <span>{t('اختر النبرة الصوتية للإعلان:', 'Select Narration Voice:')}</span>
                            <span className="text-[#00B4D8] font-mono text-[9px]">{t('أصوات مصرية وعربية احترافية', 'Egyptian & Arabic Voices')}</span>
                          </div>

                          {/* Active Selected Voice + Egyptian Library Button */}
                          <div className="p-2.5 rounded-xl bg-[#0B1628] border border-[#00B4D8]/35 flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[10px] text-gray-400">
                                {t('الصوت المختار حالياً للمشروع:', 'Active Project Voice:')}
                              </div>
                              <div className="text-xs font-bold text-white truncate">
                                {selectedVoiceName}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsVoiceLibraryOpen(true)}
                              data-testid="ai-director-open-egyptian-voice-library"
                              className="px-2.5 py-1.5 rounded-lg bg-[#00B4D8]/15 hover:bg-[#00B4D8]/25 border border-[#00B4D8]/40 text-[11px] font-bold text-[#90E0EF] transition-colors"
                            >
                              {t('فتح مكتبة الأصوات المصرية', 'Open Egyptian Voice Library')}
                            </button>
                          </div>

                          {/* Profile A: Curated Male Voice */}
                          <div
                            onClick={() => {
                              setSelectedVoiceId(defaultMaleArabicVoice.voiceId);
                              setSelectedVoiceName(defaultMaleArabicVoice.name);
                              setSelectedVoicePublicOwnerId(undefined);
                            }}
                            className={`p-2.5 rounded-xl border cursor-pointer transition-all ${selectedVoiceId === defaultMaleArabicVoice.voiceId
                                ? 'bg-[#00B4D8]/10 border-[#00B4D8] ring-1 ring-[#00B4D8]/40'
                                : 'bg-[#181c26] border-white/10 hover:border-white/20'
                              }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-xs text-white">
                                    {defaultMaleArabicVoice.name}
                                  </span>
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                    ⭐ {t('صوت قياسي بديل', 'Standard Male Preset')}
                                  </span>
                                </div>
                                <p className="text-[10px] text-gray-300 leading-snug">
                                  {defaultMaleArabicVoice.descriptionAr}
                                </p>
                                <span className="inline-block text-[9px] text-[#90E0EF] bg-white/5 px-1.5 py-0.5 rounded">
                                  {defaultMaleArabicVoice.languageLabelAr}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleAudioPreview(defaultMaleArabicVoice.previewUrl);
                                }}
                                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#00B4D8] shrink-0"
                                title={t('استماع للنموذج الصوتي', 'Listen to preview')}
                              >
                                {playingAudioUrl === defaultMaleArabicVoice.previewUrl ? (
                                  <Pause className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Profile B: Curated Female Voice */}
                          <div
                            onClick={() => {
                              setSelectedVoiceId(defaultFemaleArabicVoice.voiceId);
                              setSelectedVoiceName(defaultFemaleArabicVoice.name);
                              setSelectedVoicePublicOwnerId(undefined);
                            }}
                            className={`p-2.5 rounded-xl border cursor-pointer transition-all ${selectedVoiceId === defaultFemaleArabicVoice.voiceId
                                ? 'bg-[#00B4D8]/10 border-[#00B4D8] ring-1 ring-[#00B4D8]/40'
                                : 'bg-[#181c26] border-white/10 hover:border-white/20'
                              }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-xs text-white">
                                    {defaultFemaleArabicVoice.name}
                                  </span>
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30">
                                    {t('صوت نسائي واثق', 'Confident Female Voice')}
                                  </span>
                                </div>
                                <p className="text-[10px] text-gray-300 leading-snug">
                                  {defaultFemaleArabicVoice.descriptionAr}
                                </p>
                                <span className="inline-block text-[9px] text-[#90E0EF] bg-white/5 px-1.5 py-0.5 rounded">
                                  {defaultFemaleArabicVoice.languageLabelAr}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleAudioPreview(defaultFemaleArabicVoice.previewUrl);
                                }}
                                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#00B4D8] shrink-0"
                                title={t('استماع للنموذج الصوتي', 'Listen to preview')}
                              >
                                {playingAudioUrl === defaultFemaleArabicVoice.previewUrl ? (
                                  <Pause className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Collapsible More Voices Selector */}
                          {voices.length > 0 && (
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() => setShowAllVoices(!showAllVoices)}
                                className="text-[10px] text-gray-400 hover:text-white flex items-center gap-1"
                              >
                                {showAllVoices ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                <span>{t('المزيد من أصوات الحساب (متقدم)', 'More Account Voices (Advanced)')}</span>
                              </button>

                              {showAllVoices && (
                                <select
                                  value={selectedVoiceId}
                                  onChange={(e) => {
                                    const v = voices.find((x) => x.voiceId === e.target.value);
                                    setSelectedVoiceId(e.target.value);
                                    if (v) {
                                      setSelectedVoiceName(v.name);
                                      setSelectedVoicePublicOwnerId(v.publicOwnerId);
                                    }
                                  }}
                                  className="w-full mt-1.5 rounded-lg bg-[#181c26] border border-white/10 px-2.5 py-1.5 text-xs text-white outline-none"
                                >
                                  {voices.map((v) => (
                                    <option key={v.voiceId} value={v.voiceId} className="bg-[#181c26]">
                                      {v.name}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Background Music Bed Upload */}
                      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-gray-300 flex items-center gap-1.5 truncate">
                          <Music className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          {backgroundMusicName
                            ? `${t('موسيقى:', 'Music:')} ${backgroundMusicName}`
                            : t('خلفية موسيقية مخصصة (اختياري)', 'Custom Background Music (Optional)')}
                        </span>
                        <label className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-gray-200 cursor-pointer shrink-0 flex items-center gap-1">
                          {isUploadingMusic ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                          <span>{t('رفع ملف صوتي', 'Upload Audio')}</span>
                          <input type="file" accept="audio/*" onChange={handleMusicUpload} className="hidden" />
                        </label>
                      </div>
                    </div>

                    {/* 4. Stock Media & Brand Logo Placement */}
                    <div className="p-3 rounded-xl bg-[#0b0e14] border border-white/10 space-y-2.5">
                      <label className="flex items-center justify-between cursor-pointer">
                        <span className="text-[11px] text-gray-300">
                          {t('استخدام لقطات مساندة من مكتبة Pixabay عند الحاجة', 'Use Stock Media (Pixabay) when needed')}
                        </span>
                        <input
                          type="checkbox"
                          checked={includeStock}
                          onChange={(e) => setIncludeStock(e.target.checked)}
                          className="rounded border-white/20 bg-black text-[#00B4D8]"
                        />
                      </label>

                      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-gray-300">
                          {t('موضع شعار العلامة التجارية:', 'Brand Logo Corner Position:')}
                        </span>
                        <select
                          value={logoPlacement}
                          onChange={(e) => setLogoPlacement(e.target.value as any)}
                          className="rounded-lg bg-[#181c26] border border-white/10 px-2 py-1 text-[11px] text-white outline-none"
                        >
                          <option value="top-right">{t('أعلى اليمين', 'Top Right')}</option>
                          <option value="top-left">{t('أعلى اليسار', 'Top Left')}</option>
                          <option value="bottom-right">{t('أسفل اليمين', 'Bottom Right')}</option>
                          <option value="bottom-left">{t('أسفل اليسار', 'Bottom Left')}</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {generationError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-2.5 text-red-200 text-xs">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">{generationError}</div>
                </div>
              )}

              {/* Stage 1 Action Buttons */}
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={isGenerating || !prompt.trim()}
                  onClick={() => handleGeneratePlan(true)}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#00B4D8] to-[#0096C7] hover:from-[#0096C7] hover:to-[#0077B6] disabled:opacity-50 text-[#06101B] font-extrabold text-xs shadow-lg shadow-[#00B4D8]/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('جارٍ إخراج وتجميع الفيديو...', 'Directing & assembling your video...')}</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-4 h-4" />
                      <span>{t('أنشئ الفيديو الآن (تلقائي بالكامل)', 'Create My Video Now (One-Click)')}</span>
                    </>
                  )}
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setStage('assets')}
                    className="py-2 px-3 rounded-xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-gray-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition-all"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#00B4D8]" />
                    <span>{t('مراجعة صور وهوية المشروع', 'Review Brand & Assets')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isGenerating || !prompt.trim()}
                    onClick={() => handleGeneratePlan(false)}
                    className="py-2 px-3 rounded-xl bg-[#00B4D8]/15 hover:bg-[#00B4D8]/25 border border-[#00B4D8]/30 text-[#90E0EF] font-semibold text-[11px] flex items-center justify-center gap-1.5 transition-all disabled:opacity-40"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{t('معاينة خطة المشاهد أولاً', 'Preview Scene Plan First')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================
            STAGE 2: BRAND & MEDIA UNDERSTANDING (فهم العلامة التجارية والوسائط)
           ============================================================ */}
          {stage === 'assets' && (
            <div className="space-y-4">
              {/* Automatic Detection Summary Banner */}
              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#00B4D8]/15 via-[#181c26] to-emerald-500/10 border border-[#00B4D8]/30 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#00B4D8]" />
                    {t('ملخص فهم أصول المشروع والهوية البصرية', 'Project Brand & Media Intelligence')}
                  </span>
                  <label className="px-2.5 py-1 rounded-lg bg-[#00B4D8] hover:bg-[#0096C7] text-[#0b0e14] font-bold text-[10px] cursor-pointer flex items-center gap-1 transition-colors">
                    {isUploadingAsset ? <Loader2 className="w-3 h-3 animate-spin" /> : <UploadCloud className="w-3 h-3" />}
                    <span>{t('+ رفع صور للمشروع', '+ Upload Images')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      onChange={handleQuickProjectImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                <p className="text-[11px] text-gray-200 leading-relaxed">
                  {assetSummaryStats.total === 0
                    ? t(
                      'لا توجد صور مرفوعة في هذا المشروع حالياً. ارفع شعارك أو صور منتجك أو لقطات الشاشة ليقوم الذكاء الاصطناعي بتحليلها واستخدامها تلقائياً في المشاهد المناسبة.',
                      'No images uploaded to this project yet. Upload your logo, product photos, or UI screenshots and AI Vision will analyze and match them automatically.'
                    )
                    : t(
                      `تم العثور على ${assetSummaryStats.logos} شعار، ${assetSummaryStats.products} صور منتجات، و${assetSummaryStats.screenshots} لقطات شاشة${assetSummaryStats.others > 0 ? `، و${assetSummaryStats.others} صور مساندة` : ''}.`,
                      `Found ${assetSummaryStats.logos} logo(s), ${assetSummaryStats.products} product image(s), and ${assetSummaryStats.screenshots} screenshot(s)${assetSummaryStats.others > 0 ? `, plus ${assetSummaryStats.others} supporting visual(s)` : ''}.`
                    )}
                </p>

                {assetSummaryStats.analyzingCount > 0 && (
                  <div className="flex items-center gap-2 text-[11px] text-blue-300 bg-blue-500/15 border border-blue-500/30 px-2.5 py-1.5 rounded-lg">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>
                      {t(
                        `جارٍ تحليل ${assetSummaryStats.analyzingCount} صورة في الخلفية عبر نموذج الرؤية الذكي...`,
                        `Analyzing ${assetSummaryStats.analyzingCount} image(s) in the background with AI Vision...`
                      )}
                    </span>
                  </div>
                )}
              </div>

              {/* Project Image Assets List with Include/Exclude & Live Vision Status */}
              <div className={unifiedProjectImageAssets.length > 0 ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' : 'space-y-2.5'}>
                {isLoadingLibraryAssets && unifiedProjectImageAssets.length === 0 ? (
                  <div className="py-10 flex flex-col items-center justify-center gap-2 text-gray-400">
                    <Loader2 className="w-5 h-5 animate-spin text-[#00B4D8]" />
                    <span className="text-xs">{t('جارٍ فحص مكتبة أصول المشروع...', 'Scanning project assets...')}</span>
                  </div>
                ) : unifiedProjectImageAssets.length === 0 ? (
                  <div className="p-6 rounded-2xl border border-dashed border-white/10 bg-white/[0.01] text-center space-y-2">
                    <ImageIcon className="w-8 h-8 text-gray-500 mx-auto" />
                    <p className="text-xs text-gray-400">
                      {t(
                        'يمكنك المتابعة بدون صور (سيستخدم المخرج الذكي موشن جرافيك ولقطات مكتبية)، أو رفع صورك الآن.',
                        'You can continue without images (AI Director will use Motion Graphics and stock visuals), or upload your images above.'
                      )}
                    </p>
                  </div>
                ) : (
                  unifiedProjectImageAssets.map((item) => {
                    const vision = item.analysis;
                    const status = vision?.status || 'pending';
                    const isIncluded = !item.isExcluded;

                    return (
                      <div
                        key={item.assetId}
                        className={`p-3 rounded-xl border transition-all flex items-start gap-3 ${isIncluded
                            ? 'bg-[#181c26]/90 border-white/15'
                            : 'bg-[#0b0e14]/60 border-white/5 opacity-55'
                          }`}
                      >
                        {/* Thumbnail */}
                        <div className="w-14 h-14 rounded-lg bg-black/50 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center relative">
                          <img
                            src={
                              item.url.startsWith('http')
                                ? `/api/asset-proxy?url=${encodeURIComponent(item.url)}`
                                : item.url
                            }
                            alt={item.name}
                            className="w-full h-full object-contain"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                          {vision?.hasTransparency && (
                            <span
                              className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-black/80 text-[8px] text-[#90E0EF] font-mono"
                              title={t('خلفية شفافة (PNG/WebP)', 'Transparent background')}
                            >
                              PNG
                            </span>
                          )}
                        </div>

                        {/* Description & Badges */}
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white truncate" title={item.name}>
                              {item.name}
                            </span>

                            {/* Include / Exclude Toggle */}
                            <button
                              type="button"
                              onClick={() => toggleAssetExcluded(item.assetId, isIncluded)}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all shrink-0 flex items-center gap-1 ${isIncluded
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                  : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                                }`}
                            >
                              {isIncluded ? (
                                <>
                                  <Check className="w-2.5 h-2.5" />
                                  <span>{t('مُضمّن', 'Included')}</span>
                                </>
                              ) : (
                                <>
                                  <X className="w-2.5 h-2.5" />
                                  <span>{t('مستبعد', 'Excluded')}</span>
                                </>
                              )}
                            </button>
                          </div>

                          {/* Status & Detected Category/Role Badges */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {status === 'pending' && (
                              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                {t('بانتظار التحليل', 'Waiting for analysis')}
                              </span>
                            )}
                            {status === 'analyzing' && (
                              <span className="text-[10px] px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30 flex items-center gap-1">
                                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                {t('جارٍ التحليل...', 'Analyzing...')}
                              </span>
                            )}
                            {status === 'completed' && vision && (
                              <>
                                <span className="text-[10px] px-2 py-0.5 rounded bg-[#00B4D8]/15 text-[#90E0EF] border border-[#00B4D8]/30 font-semibold">
                                  {roleBadgeLabel(vision.detectedRole)}
                                </span>
                                {vision.brandName && (
                                  <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold">
                                    {t('العلامة:', 'Brand:')} {vision.brandName}
                                  </span>
                                )}
                                <span className="text-[9px] text-emerald-400 font-mono">
                                  {Math.round((vision.confidence || 0.85) * 100)}%
                                </span>
                              </>
                            )}
                            {status === 'failed' && (
                              <button
                                type="button"
                                onClick={() =>
                                  retryAsset(
                                    {
                                      assetId: item.assetId,
                                      assetUrl: item.url,
                                      assetName: item.name,
                                    },
                                    studio.token,
                                    prompt || undefined
                                  )
                                }
                                className="text-[10px] px-2 py-0.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 flex items-center gap-1"
                              >
                                <RefreshCw className="w-2.5 h-2.5" />
                                {t('فشل التحليل • إعادة المحاولة', 'Analysis failed • Retry')}
                              </button>
                            )}
                          </div>

                          {/* Short AI Vision Description & OCR Text */}
                          {status === 'completed' && vision && (
                            <p className="text-[11px] text-gray-300 leading-snug line-clamp-2">
                              {vision.description}
                            </p>
                          )}
                          {status === 'completed' && vision?.extractedText && (
                            <div className="text-[10px] text-gray-400 truncate">
                              <span className="text-gray-500">{t('نص مقروء:', 'Detected text:')} </span>
                              <span className="text-gray-300 font-mono">{vision.extractedText}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Stage 2 Footer Navigation */}
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStage('brief')}
                  className="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <ArrowRight className={`w-3.5 h-3.5 ${isAr ? '' : 'rotate-180'}`} />
                  <span>{t('العودة للوصف', 'Back')}</span>
                </button>

                <button
                  type="button"
                  disabled={isGenerating || !prompt.trim()}
                  onClick={() => handleGeneratePlan(false)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#00B4D8] to-[#0096C7] disabled:opacity-50 text-[#06101B] font-extrabold text-xs flex items-center justify-center gap-2"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('جارٍ بناء خطة المشاهد...', 'Building scene plan...')}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>{t('تخطيط المشاهد ومطابقة الأصول ←', 'Plan Scenes & Match Assets →')}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* ============================================================
            STAGE 3: REVIEW & CREATE (المراجعة والإنشاء)
           ============================================================ */}
          {stage === 'review' && generatedPlan && (
            <div className="space-y-4">
              {/* Concise Creative Summary Card */}
              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#00B4D8]/15 via-[#181c26] to-[#0A121D] border border-[#00B4D8]/30 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#00B4D8] block">
                      {t('الملخص الإبداعي للفيديو', 'Video Creative Summary')}
                    </span>
                    <h4 className="font-bold text-sm text-white mt-0.5">{generatedPlan.title}</h4>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-[#00B4D8]/20 text-[#90E0EF] border border-[#00B4D8]/30 shrink-0">
                    {generatedPlan.scenes.length} {t('مشاهد', 'scenes')} • {generatedPlan.totalDuration}s
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-gray-300">
                    {t('المقاس:', 'Ratio:')} {generatedPlan.aspectRatio}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-gray-300">
                    {t('الأسلوب:', 'Style:')} {generatedPlan.stylePreset}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                    🎙️ {t('التعليق الصوتي:', 'Voiceover:')} {generatedPlan.audioSummary?.generatedNarrationCount || 0}/{generatedPlan.audioSummary?.totalNarrationSegments || 0}
                  </span>
                  {generatedPlan.selectedBrandLogoId && (
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-200 flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-sky-300" />
                      {t('تم اختيار الشعار المطابق للهوية', 'Matched Brand Logo Selected')}
                    </span>
                  )}
                </div>

                {/* Batch Voiceover Button if any scene is pending narration */}
                {generatedPlan.scenes.some(
                  (s) => s.scriptSegment && s.audioIntent?.narration?.status !== 'generated'
                ) && (
                    <button
                      type="button"
                      disabled={isGeneratingAllVoice}
                      onClick={handleGenerateAllVoiceovers}
                      className="w-full py-1.5 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {isGeneratingAllVoice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{t('توليد جميع التعليقات الصوتية المتبقية', 'Generate Remaining Voiceovers')}</span>
                    </button>
                  )}
              </div>

              {/* Asset Selection & Timeline Utilization Diagnostics */}
              {generatedPlan.assetSelectionDiagnostics && generatedPlan.assetSelectionDiagnostics.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-[#0C1523]/95 border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#00B4D8]" />
                      <span className="text-xs font-bold text-white">
                        {t('تقرير استخدام ومطابقة أصول المشروع', 'Project Asset Selection Diagnostics')}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      {generatedPlan.assetSelectionDiagnostics.filter((d) => d.wasSelected).length}/
                      {generatedPlan.assetSelectionDiagnostics.length} {t('مُستخدم', 'selected')}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {generatedPlan.assetSelectionDiagnostics.map((diag) => (
                      <div
                        key={diag.assetId}
                        className={`p-2.5 rounded-xl border text-[10px] space-y-1 ${diag.wasSelected
                            ? 'bg-emerald-500/[0.07] border-emerald-500/30'
                            : 'bg-white/[0.02] border-white/10 opacity-75'
                          }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-bold text-white truncate" title={diag.assetName}>
                            {diag.assetName}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold shrink-0 ${diag.wasSelected
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-300'
                              }`}
                          >
                            {diag.wasSelected && diag.wasInsertedIntoTimeline
                              ? t('مُدرج بالتايم لاين', 'In Timeline')
                              : diag.wasSelected
                                ? t('مختار للمشهد', 'Selected')
                                : diag.isIncluded
                                  ? t('غير مختار', 'Not Selected')
                                  : t('مستبعد', 'Excluded')}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 text-[9px] text-gray-300">
                          <span className="px-1.5 py-0.5 rounded bg-[#00B4D8]/15 text-[#90E0EF]">
                            {roleBadgeLabel(diag.detectedRole)}
                          </span>
                          {diag.brandName && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                              {diag.brandName}
                            </span>
                          )}
                          {diag.selectedInSceneNames.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-white/10 text-white truncate max-w-full">
                              🎬 {diag.selectedInSceneNames.join('، ')}
                            </span>
                          )}
                        </div>

                        <p className="text-[10px] text-gray-400 leading-snug line-clamp-2" title={diag.reason}>
                          {diag.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Scene-by-Scene Overview with SceneAssetSelection Manifest */}
              <div className="space-y-3">
                {generatedPlan.scenes.map((scene, idx) => {
                  const narration = scene.audioIntent?.narration;
                  const manifest = scene.assetManifest;
                  const selectedAssets = manifest?.selectedAssets || [];

                  return (
                    <div
                      key={scene.sceneId}
                      className="p-3 rounded-xl bg-[#181c26]/90 border border-white/10 space-y-2.5"
                    >
                      {/* Scene Header */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-md bg-[#00B4D8]/20 text-[#00B4D8] font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="text-xs font-bold text-white truncate">{scene.name}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                          {narration?.status === 'generated' && narration.targetDuration ? (
                            <span
                              className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                              title={t('مدة التعليق الصوتي الفعلية', 'Actual speech duration')}
                            >
                              🎙️ {Number(narration.targetDuration).toFixed(1)}s
                            </span>
                          ) : null}
                          <span
                            className="px-1.5 py-0.5 rounded bg-white/5 text-gray-300 border border-white/10"
                            title={t('مدة المشهد الكلية', 'Total scene duration')}
                          >
                            ⏱️ {Number(scene.duration).toFixed(1)}s
                          </span>
                        </div>
                      </div>

                      {/* Headline & Script Segment */}
                      {scene.headlineText && (
                        <div className="text-[11px] font-semibold text-[#90E0EF] bg-[#0b0e14] px-2.5 py-1.5 rounded-lg border border-white/5">
                          {scene.headlineText}
                        </div>
                      )}
                      {scene.scriptSegment && (
                        <p className="text-[11px] text-gray-300 leading-relaxed">{scene.scriptSegment}</p>
                      )}

                      {/* Scene Asset Manifest (Matched Project Assets & Confidence) */}
                      {selectedAssets.length > 0 ? (
                        <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                          <span className="text-[10px] font-semibold text-emerald-300 block">
                            {t('الأصول المختارة تلقائياً من مشروعك:', 'Matched Project Assets:')}
                          </span>
                          {selectedAssets.map((sa) => (
                            <div
                              key={`${scene.sceneId}_${sa.assetId}_${sa.role}`}
                              className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2.5"
                            >
                              {sa.assetUrl && (
                                <img
                                  src={
                                    sa.assetUrl.startsWith('http')
                                      ? `/api/asset-proxy?url=${encodeURIComponent(sa.assetUrl)}`
                                      : sa.assetUrl
                                  }
                                  alt={sa.assetName || sa.assetId}
                                  className="w-9 h-9 rounded object-contain bg-black/40 border border-white/10 shrink-0"
                                />
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-bold text-white truncate">
                                    {sa.assetName || sa.assetId}
                                  </span>
                                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-200 font-mono">
                                    {Math.round(sa.confidence * 100)}%
                                  </span>
                                </div>
                                <p className="text-[10px] text-emerald-200/80 truncate" title={sa.reason}>
                                  {sa.reason}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-[10px] text-gray-400 pt-1 border-t border-white/[0.06]">
                          <span>
                            {scene.visualAssetType === 'motion'
                              ? t('✨ رسوم متحركة وموشن جرافيك مخصص للمشهد', '✨ Custom Motion Graphics Scene')
                              : scene.assetSlot?.sourceType === 'stock'
                                ? t('🎞️ لقطة مرئية من مكتبة الوسائط المساندة', '🎞️ Stock Media Visual')
                                : t('🎨 صورة مولدة بالذكاء الاصطناعي للمشهد', '🎨 AI-Generated Scene Visual')}
                          </span>
                          {scene.visualAssetType === 'motion' && scene.motionGraphics && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewingMotionSceneId(
                                  previewingMotionSceneId === scene.sceneId ? null : scene.sceneId
                                )
                              }
                              className="text-[#00B4D8] hover:underline flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" />
                              <span>{t('معاينة', 'Preview')}</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Optional Motion Graphics Inline Preview */}
                      {previewingMotionSceneId === scene.sceneId && scene.motionGraphics && (
                        <div className="pt-2">
                          <MotionGraphicsPreviewFrame
                            document={scene.motionGraphics}
                            isPlaying={true}
                            className="w-full h-44 rounded-lg overflow-hidden border border-white/10"
                          />
                        </div>
                      )}

                      {/* Scene Quick Actions (Voiceover play/generate & Visual regenerate) */}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5">
                          {narration?.audioUrl ? (
                            <button
                              type="button"
                              onClick={() => toggleAudioPreview(narration.audioUrl)}
                              className="px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[10px] flex items-center gap-1"
                            >
                              {playingAudioUrl === narration.audioUrl ? (
                                <Pause className="w-3 h-3" />
                              ) : (
                                <Play className="w-3 h-3" />
                              )}
                              <span>{t('استماع للصوت', 'Play Voice')}</span>
                            </button>
                          ) : scene.scriptSegment ? (
                            <button
                              type="button"
                              disabled={generatingVoiceSceneId === scene.sceneId}
                              onClick={() => handleGenerateVoiceoverForScene(scene.sceneId)}
                              className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-gray-300 text-[10px] flex items-center gap-1"
                            >
                              {generatingVoiceSceneId === scene.sceneId ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Mic className="w-3 h-3 text-[#00B4D8]" />
                              )}
                              <span>{t('توليد الصوت', 'Generate Voice')}</span>
                            </button>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {scene.visualAssetType === 'motion' ? (
                            <button
                              type="button"
                              disabled={regeneratingMotionSceneId === scene.sceneId}
                              onClick={() => handleRegenerateMotionForScene(scene)}
                              className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-gray-300 text-[10px] flex items-center gap-1"
                            >
                              {regeneratingMotionSceneId === scene.sceneId ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              <span>{t('تحديث التصميم', 'Refresh Motion')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={generatingImageSceneId === scene.sceneId}
                              onClick={() => handleGenerateSceneImage(scene)}
                              className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-gray-300 text-[10px] flex items-center gap-1"
                            >
                              {generatingImageSceneId === scene.sceneId ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Sparkles className="w-3 h-3 text-[#00B4D8]" />
                              )}
                              <span>{t('توليد صورة بديلة', 'Generate AI Image')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Replace / Append Mode & Primary "Create My Video" CTA */}
              <div className="p-3.5 rounded-2xl bg-[#181c26] border border-[#00B4D8]/30 space-y-3 sticky bottom-0 shadow-xl">
                {studio.videoTrackItems.length > 0 && (
                  <div className="grid grid-cols-2 gap-1.5 bg-[#0b0e14] p-1 rounded-lg border border-white/10">
                    <button
                      type="button"
                      onClick={() => setApplyMode('replace')}
                      className={`py-1 rounded text-[10px] font-bold transition-colors ${applyMode === 'replace' ? 'bg-[#00B4D8] text-[#0b0e14]' : 'text-gray-400 hover:text-white'
                        }`}
                    >
                      {t('استبدال التايم لاين الحالي', 'Replace Current Timeline')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setApplyMode('append')}
                      className={`py-1 rounded text-[10px] font-bold transition-colors ${applyMode === 'append' ? 'bg-[#00B4D8] text-[#0b0e14]' : 'text-gray-400 hover:text-white'
                        }`}
                    >
                      {t('إضافة في نهاية التايم لاين', 'Append to Timeline')}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleApplyPlan}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#00B4D8] to-[#0096C7] hover:from-[#0096C7] hover:to-[#0077B6] text-[#06101B] font-extrabold text-xs shadow-lg shadow-[#00B4D8]/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Wand2 className="w-4 h-4" />
                  <span>{t('أنشئ الفيديو (تطبيق على التايم لاين)', 'Create My Video (Assemble on Timeline)')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <EgyptianVoiceLibraryModal
        isOpen={isVoiceLibraryOpen}
        onClose={() => setIsVoiceLibraryOpen(false)}
        projectId={studio.projectId}
        uiLocale={uiLang}
        authToken={studio.token}
        initialVoiceSettings={voiceSettings}
        selectedVoiceId={selectedVoiceId}
        onVoiceSelected={(voice, nextSettings) => {
          setVoiceSettings(nextSettings);
          setSelectedVoiceId(voice.voiceId);
          setSelectedVoiceName(voice.displayNameAr || voice.displayNameEn);
          setSelectedVoicePublicOwnerId(voice.publicOwnerId);
          setVoices((prev) =>
            prev.some((v) => v.voiceId === voice.voiceId)
              ? prev
              : [
                {
                  voiceId: voice.voiceId,
                  name: voice.displayNameAr || voice.displayNameEn,
                  previewUrl: voice.auditionAudioUrl || voice.previewUrl,
                  publicOwnerId: voice.publicOwnerId,
                },
                ...prev,
              ]
          );
          studio.setAiMetadata((prev) => ({
            ...(prev || {}),
            voiceSettings: nextSettings,
          }));
        }}
        onVoiceSettingsSaved={(nextSettings) => {
          setVoiceSettings(nextSettings);
          studio.setAiMetadata((prev) => ({
            ...(prev || {}),
            voiceSettings: nextSettings,
          }));
        }}
      />
    </div>
  );
}

export default AIDirectorPanel;
