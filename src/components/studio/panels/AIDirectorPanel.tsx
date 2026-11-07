'use client';

import React, { useState, useEffect, useRef } from 'react';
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
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { StudioController } from '../studio-page/hooks/useStudioController';
import { ASPECT_RATIO_PRESETS } from '@/lib/types';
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

interface AIDirectorPanelProps {
  studio: StudioController;
}

const SAMPLE_PROMPTS = [
  'إعلان تسويقي سريع لتطبيق ذكاء اصطناعي يبرز السرعة والإنتاجية',
  'قصة وثائقية قصيرة ملهمة عن ريادة الأعمال والتحول الرقمي',
  'فيديو تعليمي مبسط يقدم 3 نصائح لتحسين الصوت في البودكاست',
  'مقطع ترويجي جذاب لمنتج مع خصم حصري ودعوة للتحرك',
];

const DURATION_PRESETS = [15, 30, 45, 60, 90];

const ASPECT_RATIOS = [
  { id: '16:9', label: '16:9 عريض', desc: 'YouTube / ويب' },
  { id: '9:16', label: '9:16 طولي', desc: 'Reels / TikTok' },
  { id: '1:1', label: '1:1 مربع', desc: 'Instagram' },
] as const;

const STYLE_PRESETS = [
  { id: 'cinematic', label: 'سينمائي (Cinematic)', desc: 'ألوان داكنة وعميقة وإيقاع سلس' },
  { id: 'modern', label: 'عصري (Modern Tech)', desc: 'ألوان تقنية ونصوص حيوية' },
  { id: 'bold', label: 'جريء (Bold Social)', desc: 'عناوين بارزة وألوان قوية لوسائل التواصل' },
  { id: 'minimal', label: 'بسيط (Minimal)', desc: 'أناقة وهدوء مع تركيز على المحتوى' },
] as const;

export function AIDirectorPanel({ studio }: AIDirectorPanelProps) {
  // 5-Step Wizard Stage: 'brief' | 'assets' | 'review'
  const [stage, setStage] = useState<'brief' | 'assets' | 'review'>('brief');

  // Input Controls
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

  // Brand Assets & Shot Requirements (Phase 1)
  const [brandAssets, setBrandAssets] = useState<PreGenBrandAsset[]>([]);
  const [logoUrl, setLogoUrl] = useState<string>('');
  const [logoPlacement, setLogoPlacement] = useState<PreGenLogoPlacement['position']>('top-right');
  const [logoSizePercent, setLogoSizePercent] = useState<number>(14);
  const [logoMarginPercent, setLogoMarginPercent] = useState<number>(4);

  // New item upload form
  const [newAssetUrl, setNewAssetUrl] = useState('');
  const [newAssetName, setNewAssetName] = useState('');
  const [newAssetRole, setNewAssetRole] = useState<PreGenAssetRole>('product_image');
  const [newAssetType, setNewAssetType] = useState<'image' | 'video'>('image');
  const [newAssetRequired, setNewAssetRequired] = useState(true);
  const [newAssetReusable, setNewAssetReusable] = useState(false);

  // Inline slot replace scene ID in Review
  const [replacingSceneId, setReplacingSceneId] = useState<string | null>(null);
  const [replacingUrl, setReplacingUrl] = useState<string>('');

  // Audio Configuration State (Milestone 2)
  const [voices, setVoices] = useState<Array<{ voiceId: string; name: string; previewUrl?: string }>>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('21m00Tcm4TlvDq8ikWAM');
  const [selectedVoiceName, setSelectedVoiceName] = useState<string>('Rachel');
  const [generateNarrationAuto, setGenerateNarrationAuto] = useState(true);

  // Background Music Bed State
  const [backgroundMusicUrl, setBackgroundMusicUrl] = useState<string>('');
  const [backgroundMusicName, setBackgroundMusicName] = useState<string>('');
  const [isUploadingMusic, setIsUploadingMusic] = useState(false);

  // Generation & Review State
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [generatedPlan, setGeneratedPlan] = useState<GeneratedDirectorPlan | null>(null);
  const [applyMode, setApplyMode] = useState<'replace' | 'append'>('replace');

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

  // Motion Graphics Preview & Regeneration State (Phase 7)
  const [previewingMotionSceneId, setPreviewingMotionSceneId] = useState<string | null>(null);
  const [regeneratingMotionSceneId, setRegeneratingMotionSceneId] = useState<string | null>(null);

  // Reference Video Style State (Phase 1 & Phase 8)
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

  useEffect(() => {
    return () => {
      if (referenceVideoUrl && referenceVideoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(referenceVideoUrl);
      }
    };
  }, [referenceVideoUrl]);

  const handleReferenceVideoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      toast.error('يرجى اختيار ملف فيديو صالح كمرجع بصري');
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

    // Read metadata via temporary video element
    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    tempVideo.src = localUrl;
    tempVideo.onloadedmetadata = () => {
      const dur = Number(tempVideo.duration.toFixed(1));
      const w = tempVideo.videoWidth || 1920;
      const h = tempVideo.videoHeight || 1080;
      const ratio = w >= h * 1.5 ? '16:9' : (h >= w * 1.5 ? '9:16' : '1:1');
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
      toast.error('يرجى اختيار ملف فيديو مرجعي أولاً');
      return;
    }

    setIsAnalyzingReference(true);
    setReferenceAnalysisError(null);
    setReferenceAnalysisProgress('جارٍ استخراج اللقطات التمثيلية من الفيديو المرجعي...');

    const toastId = toast.loading('جارٍ قراءة اللقطات البصرية من الفيديو...');

    try {
      const extraction = await extractReferenceVideoFrames(referenceVideoFile, {
        sampleCount: 8,
        frameWidth: 640,
      });

      setReferenceContactSheetPreview(extraction.contactSheetDataUri);
      setReferenceAnalysisProgress('جارٍ تحليل الأسلوب البصري والتكوين عبر Gemma Vision...');
      toast.loading('جارٍ تحليل الأسلوب البصري وقواعد الحركة...', { id: toastId });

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
        throw new Error(data.error || 'فشل في تحليل الأسلوب البصري للفيديو المرجعي');
      }

      setReferenceStyleProfile(data.profile);
      setEnableReferenceStyling(true);
      toast.success(data.cached ? 'تم استرجاع نمط الفيديو المرجعي من الذاكرة المؤقتة ⚡' : 'تم استخلاص نمط الفيديو المرجعي بنجاح! 🎨', { id: toastId });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Reference video analysis error:', err);
      const errMsg = err.message || 'حدث خطأ أثناء استخراج أو تحليل لقطات الفيديو المرجعي';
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
      toast.error('تحليل الرؤية الذكي متاح حالياً للصور فقط');
      return;
    }

    setAnalyzingAssetId(asset.id);
    setBrandAssets(prev => prev.map(a => a.id === asset.id ? { ...a, visionStatus: 'analyzing', visionError: undefined } : a));

    const toastId = toast.loading(`جارٍ تحليل "${asset.name}" عبر Gemma Vision...`);

    try {
      let clientImageData: string | undefined = undefined;

      // 1. If the asset URL is a local blob: URL, convert it to Base64 in the browser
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
        throw new Error(data.error || 'فشل تحليل الصورة');
      }

      setBrandAssets(prev => prev.map(a => {
        if (a.id !== asset.id) return a;
        return {
          ...a,
          visionAnalysis: data.analysis,
          visionStatus: 'completed',
          visionError: undefined,
        };
      }));

      // Automatically open expanded details for the newly analyzed asset
      setExpandedVisionAssetId(asset.id);
      toast.success(`اكتمل تحليل "${asset.name}" بنجاح!`, { id: toastId });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Vision analysis error:', err);
      const errorMsg = err?.message || 'خطأ في الاتصال';
      setBrandAssets(prev => prev.map(a => a.id === asset.id ? { ...a, visionStatus: 'failed', visionError: errorMsg } : a));
      toast.error(`تعذر تحليل الصورة: ${errorMsg}`, { id: toastId });
    } finally {
      setAnalyzingAssetId(null);
    }
  };

  /**
   * Generates a contextual AI still image for a scene using DeepInfra FLUX.2 Klein 4B
   */
  const handleGenerateSceneImage = async (scene: GeneratedDirectorScene) => {
    setGeneratingImageSceneId(scene.sceneId);
    const toastId = toast.loading(`جارٍ توليد صورة ذكية للمشهد "${scene.name}" عبر DeepInfra (FLUX.2)...`);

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
        throw new Error(data.error || 'فشل في توليد صورة المشهد');
      }

      setGeneratedPlan(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          scenes: prev.scenes.map(s => {
            if (s.sceneId !== scene.sceneId) return s;
            return {
              ...s,
              visualAssetUrl: data.url,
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

      toast.success('تم توليد الصورة واعتمادها للمشهد بنجاح!', { id: toastId });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Generate scene image error:', err);
      toast.error(`تعذر توليد الصورة: ${err?.message || 'خطأ في الاتصال'}`, { id: toastId });
    } finally {
      setGeneratingImageSceneId(null);
    }
  };

  /**
   * Regenerates a single motion graphics scene using server-side motion generator (Phase 7)
   */
  const handleRegenerateMotionForScene = async (scene: GeneratedDirectorScene) => {
    setRegeneratingMotionSceneId(scene.sceneId);
    const toastId = toast.loading(`جارٍ إعادة توليد مشهد الموشن جرافيك "${scene.name}"...`);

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
        throw new Error(data.error || 'فشل توليد مشهد الموشن');
      }

      setGeneratedPlan(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          scenes: prev.scenes.map(s => {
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
      toast.success('تمت إعادة توليد مشهد الموشن جرافيك بنجاح!', { id: toastId });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Regenerate motion error:', err);
      toast.error(err?.message || 'تعذر إعادة توليد الموشن', { id: toastId });
    } finally {
      setRegeneratingMotionSceneId(null);
    }
  };

  const handleAddBrandAsset = () => {
    if (!newAssetUrl.trim()) {
      toast.error('يرجى إدخال رابط أو رفع ملف أولاً');
      return;
    }
    if (isUploadingAsset) {
      toast.error('يرجى الانتظار حتى يكتمل رفع الملف إلى السحابة');
      return;
    }
    const asset: PreGenBrandAsset = {
      id: `asset_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: newAssetName.trim() || `أصل ${newAssetRole === 'product_image' ? 'منتج' : newAssetRole === 'ui_screenshot' ? 'واجهة' : 'مرئي'}`,
      role: newAssetRole,
      mediaType: newAssetType,
      url: newAssetUrl.trim(),
      required: newAssetRequired,
      reusable: newAssetReusable,
      visionStatus: newAssetType === 'image' ? 'idle' : 'skipped',
    };
    setBrandAssets(prev => [...prev, asset]);
    setNewAssetUrl('');
    setNewAssetName('');
    toast.success('تمت إضافة الأصل بنجاح');

    // Auto-trigger Gemma vision analysis for uploaded images
    if (asset.mediaType === 'image') {
      handleAnalyzeAsset(asset);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, isLogo: boolean = false) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Fast local preview while uploading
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

    const toastId = toast.loading(isLogo ? 'جارٍ حفظ الشعار في السحابة...' : `جارٍ رفع "${file.name}"...`);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const projectId = studio.projectId || (typeof window !== 'undefined' ? window.location.pathname.split('/').pop()?.split('?')[0] : '');
      if (projectId) {
        formData.append('project_id', projectId);
      }

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || `Upload failed with status ${res.status}`);
      }

      const resData = await res.json();
      if (!resData.url) {
        throw new Error('No URL returned from upload');
      }

      // Durable permanent Wasabi S3 URL persisted
      if (isLogo) {
        setLogoUrl(resData.url);
        toast.success('تم رفع وحفظ الشعار بنجاح في السحابة', { id: toastId });
      } else {
        setNewAssetUrl(resData.url);
        toast.success('تم حفظ الأصل بنجاح وجاهز للاستخدام الدائم', { id: toastId });
      }

      // Cleanup local temp URL
      try { URL.revokeObjectURL(tempUrl); } catch { }
    } catch (err: any) {
      console.error('[AIDirectorPanel] Upload error:', err);
      toast.error(`فشل رفع الملف إلى السحابة: ${err?.message || 'خطأ في الشبكة'}. يرجى إعادة المحاولة`, { id: toastId });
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

    const toastId = toast.loading(`جارٍ رفع المقطع الموسيقي "${file.name}" إلى السحابة...`);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const projectId = studio.projectId || (typeof window !== 'undefined' ? window.location.pathname.split('/').pop()?.split('?')[0] : '');
      if (projectId) {
        formData.append('project_id', projectId);
      }

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || `Upload failed with status ${res.status}`);
      }

      const resData = await res.json();
      if (!resData.url) {
        throw new Error('No URL returned from upload');
      }

      setBackgroundMusicUrl(resData.url);
      toast.success('تم حفظ الخلفية الموسيقية بنجاح ومستعدة للدمج طوال مدة الإعلان', { id: toastId });
      try { URL.revokeObjectURL(tempUrl); } catch { }
    } catch (err: any) {
      console.error('[AIDirectorPanel] Music upload error:', err);
      toast.error(`فشل رفع ملف الموسيقى: ${err?.message || 'خطأ في الشبكة'}`, { id: toastId });
    } finally {
      setIsUploadingMusic(false);
      e.target.value = '';
    }
  };

  // Load Voices on Mount from official library route
  useEffect(() => {
    let isMounted = true;
    async function loadVoices() {
      try {
        const res = await fetch('/api/voice/library');
        if (!res.ok) return;
        const data = await res.json();
        if (isMounted && Array.isArray(data.voices) && data.voices.length > 0) {
          setVoices(data.voices);
          setSelectedVoiceId(data.voices[0].voiceId);
          setSelectedVoiceName(data.voices[0].name);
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
  }, []);

  // Audio preview playback toggle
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

    const targetSrc = rawUrl.startsWith('http')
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

  // Human-readable current project aspect ratio badge
  const currentProjectRatioLabel = React.useMemo(() => {
    const preset = ASPECT_RATIO_PRESETS.find(p => p.id === studio.activePresetId);
    return preset ? `${preset.name} (${preset.width}×${preset.height})` : (studio.activePresetId || '16:9');
  }, [studio.activePresetId]);

  // 1. Submit Request to AI Director
  const handleGeneratePlan = async () => {
    if (!prompt.trim()) {
      toast.error('يرجى كتابة نص أو وصف للمشروع أولاً');
      return;
    }

    setIsGenerating(true);
    setGenerationError(null);

    // Compile logo into brandAssets
    const compiledBrandAssets: PreGenBrandAsset[] = [...brandAssets];
    if (logoUrl.trim()) {
      const existingLogoIdx = compiledBrandAssets.findIndex(a => a.role === 'logo');
      const logoItem: PreGenBrandAsset = {
        id: `logo_${Date.now()}`,
        name: 'شعار العلامة التجارية (Brand Logo)',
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
      };
      if (existingLogoIdx >= 0) {
        compiledBrandAssets[existingLogoIdx] = logoItem;
      } else {
        compiledBrandAssets.unshift(logoItem);
      }
    }

    if (backgroundMusicUrl.trim()) {
      const existingMusicIdx = compiledBrandAssets.findIndex(a => a.role === 'background_music' || a.mediaType === 'audio');
      const musicItem: PreGenBrandAsset = {
        id: `music_${Date.now()}`,
        name: backgroundMusicName.trim() || 'الموسيقى التصويرية (Music Bed)',
        role: 'background_music',
        mediaType: 'audio',
        url: backgroundMusicUrl.trim(),
        required: true,
        reusable: true,
      };
      if (existingMusicIdx >= 0) {
        compiledBrandAssets[existingMusicIdx] = musicItem;
      } else {
        compiledBrandAssets.push(musicItem);
      }
    }

    try {
      const response = await fetch('/api/ai/director/generate-plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          prompt: prompt.trim(),
          targetDuration: duration,
          aspectRatio,
          stylePreset,
          language: /[\u0600-\u06FF]/.test(prompt.trim()) ? 'ar' : 'ar',
          includeStockMedia: includeStock,
          voiceId: selectedVoiceId,
          voiceName: selectedVoiceName,
          generateNarrationAudio: generateNarrationAuto,
          projectId: studio.projectId,
          brandAssets: compiledBrandAssets,
          generateVisualFallbacks: true,
          backgroundMusicUrl: backgroundMusicUrl.trim() || undefined,
          backgroundMusicName: backgroundMusicName.trim() || undefined,
          referenceStyleProfile: enableReferenceStyling && referenceStyleProfile ? referenceStyleProfile : undefined,
          referenceStyleStrength,
          enableReferenceStyling: Boolean(enableReferenceStyling && referenceStyleProfile),
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || 'فشل في توليد الخطة الإخراجية');
      }

      setGeneratedPlan(data.plan);
      setStage('review');
      toast.success('تم إعداد خطة المشاهد والصوت بنجاح! راجع الخطة ثم طبقها.', { icon: '✨' });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Error:', err);
      setGenerationError(err.message || 'حدث خطأ غير متوقع أثناء المعالجة');
    } finally {
      setIsGenerating(false);
    }
  };

  // 2. On-demand Voiceover generation for single scene in review
  const handleGenerateVoiceoverForScene = async (sceneId: string) => {
    if (!generatedPlan) return;
    const targetScene = generatedPlan.scenes.find(s => s.sceneId === sceneId);
    if (!targetScene || !targetScene.scriptSegment) return;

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
          voiceId: selectedVoiceId,
          voiceName: selectedVoiceName,
          projectId: studio.projectId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'فشل توليد التعليق الصوتي');
      }

      setGeneratedPlan(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          scenes: prev.scenes.map(s => {
            if (s.sceneId !== sceneId) return s;
            return {
              ...s,
              audioIntent: {
                ...s.audioIntent,
                narration: {
                  ...s.audioIntent.narration,
                  audioUrl: data.audioUrl,
                  assetId: data.assetId,
                  generationId: data.generationId,
                  status: 'generated',
                  errorMessage: undefined,
                },
              },
            };
          }),
        };
      });

      toast.success('تم توليد التعليق الصوتي بنجاح!', { icon: '🎙️' });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Voiceover error:', err);
      toast.error(err?.message || 'فشل توليد التعليق الصوتي');
    } finally {
      setGeneratingVoiceSceneId(null);
    }
  };

  // 3. Batch Voiceover generation for all scenes
  const handleGenerateAllVoiceovers = async () => {
    if (!generatedPlan) return;
    const scenesToGenerate = generatedPlan.scenes.filter(
      s => s.scriptSegment && s.audioIntent?.narration?.status !== 'generated'
    );
    if (scenesToGenerate.length === 0) {
      toast('جميع المشاهد تحتوي بالفعل على تعليق صوتي جاهز.', { icon: 'ℹ️' });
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
          scenes: scenesToGenerate.map(s => ({
            sceneId: s.sceneId,
            text: s.scriptSegment,
            voiceId: selectedVoiceId,
            voiceName: selectedVoiceName,
          })),
          projectId: studio.projectId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'فشل توليد التعليقات الصوتية');
      }

      const resultMap = new Map<string, any>();
      (data.results || []).forEach((r: any) => {
        resultMap.set(r.sceneId, r);
      });

      setGeneratedPlan(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          scenes: prev.scenes.map(s => {
            const r = resultMap.get(s.sceneId);
            if (!r || !r.success) return s;
            return {
              ...s,
              audioIntent: {
                ...s.audioIntent,
                narration: {
                  ...s.audioIntent.narration,
                  audioUrl: r.audioUrl,
                  assetId: r.assetId,
                  generationId: r.generationId,
                  status: 'generated',
                  errorMessage: undefined,
                },
              },
            };
          }),
        };
      });

      toast.success('تم توليد جميع المقاطع الصوتية بنجاح!', { icon: '🎙️' });
    } catch (err: any) {
      console.error('[AIDirectorPanel] Batch voice error:', err);
      toast.error(err?.message || 'فشل توليد المقاطع الصوتية');
    } finally {
      setIsGeneratingAllVoice(false);
    }
  };

  // 4. Apply Approved Plan to Native Studio Project
  const handleApplyPlan = () => {
    if (!generatedPlan) return;

    try {
      const result = DirectorProjectBuilder.buildProject({
        plan: generatedPlan,
        projectId: studio.projectId,
        activePresetId: studio.activePresetId,
        mode: applyMode,
        existingItems: studio.videoTrackItems,
        existingLayers: studio.layersState,
        existingCards: studio.cards,
        existingScenes: studio.scenes,
        existingSlots: studio.assetSlots,
      });

      // Transactional State Update
      studio.setVideoTrackItems(result.timelineItems);
      studio.setLayersState(result.layers);
      studio.setManualLayerCount(result.manualLayerCount);
      studio.setCards(result.cards);
      studio.setScenes(result.scenes);
      studio.setAssetSlots(result.assetSlots);
      studio.setStyleTokens(result.styleTokens);
      studio.setAiMetadata(result.aiMetadata);

      // Only update preset ratio if user explicitly chose Replace mode
      if (applyMode === 'replace' && result.activePresetId) {
        studio.setActivePresetId(result.activePresetId);
      }

      // Record History Snapshot for Single-Action Undo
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
          ? 'تم إنشاء المشروع وتطبيقه مع المؤثرات الصوتية على المسار الزمني!'
          : 'تمت إضافة المشاهد والصوتيات الجديدة إلى المسار الزمني بنجاح!',
        { icon: '🎬' }
      );

      const missingVoiceScenes = generatedPlan.scenes.filter(
        s => s.scriptSegment && s.audioIntent?.narration?.status !== 'generated'
      );
      if (missingVoiceScenes.length > 0) {
        toast((t) => (
          <div className="text-xs text-amber-200">
            <span className="font-bold block text-amber-400">تنبيه: تعليق صوتي غير مكتمل ({missingVoiceScenes.length} مشاهد)</span>
            <span>لم يتم توليد التعليق الصوتي لبعض المشاهد. يمكنك دوماً توليدها من الخطة أو تسجيلها يدوياً.</span>
          </div>
        ), { duration: 4000 });
      }

      studio.setActiveLeftTool('properties');
    } catch (applyErr: any) {
      console.error('[AIDirectorPanel] Apply error:', applyErr);
      toast.error(`فشل تطبيق الخطة: ${applyErr.message}`);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#0A121D] text-white overflow-hidden select-none" dir="rtl">
      {/* Top Banner Header */}
      <div className="p-4 border-b border-white/10 bg-[#0E1726]/80 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-gradient-to-br from-[#00B4D8]/20 to-[#90E0EF]/10 border border-[#00B4D8]/30 text-[#00B4D8]">
            <Wand2 className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h3 className="font-bold text-sm tracking-wide text-white flex items-center gap-1.5">
              مخرج الفيديو الذكي
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#00B4D8]/20 text-[#00B4D8] font-mono">
                Phase 4
              </span>
            </h3>
            <p className="text-[11px] text-gray-400">
              {stage === 'brief'
                ? 'الخطوة 1: إعداد السيناريو والتوجيه الإبداعي والأبعاد'
                : stage === 'assets'
                ? 'الخطوة 2: إعداد أصول وشعار العلامة التجارية واشتراطات المشاهد'
                : 'الخطوة 4: مراجعة اللوحة القصصية والأصول المرئية والصوتية'}
            </p>
          </div>
        </div>

        {stage === 'review' && (
          <button
            onClick={() => setStage('assets')}
            className="flex items-center gap-1 text-xs text-gray-400 hover:text-white px-2.5 py-1 rounded-lg hover:bg-white/5 transition-all"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            تعديل الأصول
          </button>
        )}
      </div>

      {/* 5-Step Visual Wizard Progress Bar */}
      <div className="px-4 py-2 border-b border-white/5 bg-[#09111c] flex items-center justify-between text-[11px] shrink-0">
        <button
          type="button"
          onClick={() => setStage('brief')}
          className={`flex items-center gap-1.5 transition-colors ${stage === 'brief' ? 'text-[#00B4D8] font-bold' : 'text-gray-400 hover:text-gray-200'}`}
        >
          <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${stage === 'brief' ? 'bg-[#00B4D8] text-white font-bold' : 'bg-white/10'}`}>1</span>
          <span>السيناريو</span>
        </button>
        <ChevronLeft className="w-3.5 h-3.5 text-gray-600" />
        <button
          type="button"
          onClick={() => {
            if (prompt.trim()) setStage('assets');
          }}
          className={`flex items-center gap-1.5 transition-colors ${stage === 'assets' ? 'text-[#00B4D8] font-bold' : 'text-gray-400 hover:text-gray-200'}`}
        >
          <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${stage === 'assets' ? 'bg-[#00B4D8] text-white font-bold' : 'bg-white/10'}`}>2</span>
          <span>أصول العلامة</span>
        </button>
        <ChevronLeft className="w-3.5 h-3.5 text-gray-600" />
        <div className={`flex items-center gap-1.5 ${stage === 'review' ? 'text-[#00B4D8] font-bold' : 'text-gray-500'}`}>
          <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${stage === 'review' ? 'bg-[#00B4D8] text-white font-bold' : 'bg-white/10'}`}>3</span>
          <span>اللوحة القصصية</span>
        </div>
        <ChevronLeft className="w-3.5 h-3.5 text-gray-600" />
        <div className="flex items-center gap-1.5 text-gray-500">
          <span className="w-4 h-4 rounded-full bg-white/10 text-gray-400 flex items-center justify-center text-[10px]">4</span>
          <span>التطبيق</span>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 space-y-5">
        {/* ============================================================ */}
        {/* STAGE 1: SCRIPT & CREATIVE BRIEF                             */}
        {/* ============================================================ */}
        {stage === 'brief' && (
          <>
            {/* Script / Prompt Textarea */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[#00B4D8]" />
                  النص أو الفكرة الأساسية للفيديو
                </label>
                <span className="text-[10px] text-gray-500 font-mono">
                  {prompt.length} حرف
                </span>
              </div>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="اكتب هنا النص الكامل للفيديو، أو ملخصاً للموضوع الذي ترغب في صناعة فيديو عنه بالتفصيل..."
                rows={4}
                disabled={isGenerating}
                className="w-full bg-[#121E2E] border border-white/10 rounded-xl p-3 text-xs text-gray-100 placeholder-gray-500 focus:outline-none focus:border-[#00B4D8] focus:ring-1 focus:ring-[#00B4D8] transition-all resize-none leading-relaxed"
              />

              {/* Sample Prompt Chips */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SAMPLE_PROMPTS.map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setPrompt(sample)}
                    disabled={isGenerating}
                    className="text-[10px] bg-white/5 hover:bg-white/10 text-gray-400 hover:text-gray-200 border border-white/5 px-2 py-1 rounded-md transition-all text-right truncate max-w-full"
                  >
                    💡 {sample}
                  </button>
                ))}
              </div>
            </div>

            {/* Target Duration */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#00B4D8]" />
                  المدة المستهدفة للفيديو
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={10}
                    max={180}
                    value={duration}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!isNaN(val)) setDuration(Math.max(10, Math.min(180, val)));
                    }}
                    disabled={isGenerating}
                    className="w-16 bg-[#0A121D] border border-white/10 rounded-md px-2 py-0.5 text-xs font-mono font-bold text-[#00B4D8] text-center focus:outline-none focus:border-[#00B4D8]"
                  />
                  <span className="text-xs text-gray-400 font-mono">ثانية</span>
                </div>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {DURATION_PRESETS.map((dur) => (
                  <button
                    key={dur}
                    type="button"
                    onClick={() => setDuration(dur)}
                    disabled={isGenerating}
                    className={`py-1.5 text-xs rounded-lg font-medium transition-all ${
                      duration === dur
                        ? 'bg-[#00B4D8] text-white shadow-md shadow-[#00B4D8]/20 font-bold'
                        : 'bg-[#121E2E] text-gray-400 hover:bg-[#1A283B] hover:text-white border border-white/5'
                    }`}
                  >
                    {dur}ث
                  </button>
                ))}
              </div>
            </div>

            {/* Aspect Ratio */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                  <Layout className="w-3.5 h-3.5 text-[#00B4D8]" />
                  أبعاد الفيديو
                </label>
                <span className="text-[10px] text-gray-400 bg-white/5 px-2 py-0.5 rounded border border-white/5">
                  المشروع الحالي: {currentProjectRatioLabel}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {ASPECT_RATIOS.map((ratio) => (
                  <button
                    key={ratio.id}
                    type="button"
                    onClick={() => setAspectRatio(ratio.id)}
                    disabled={isGenerating}
                    className={`p-2 rounded-xl border text-right transition-all flex flex-col gap-0.5 ${
                      aspectRatio === ratio.id
                        ? 'bg-[#00B4D8]/15 border-[#00B4D8] text-white'
                        : 'bg-[#121E2E] border-white/5 text-gray-400 hover:bg-[#1A283B] hover:border-white/10'
                    }`}
                  >
                    <span className="text-xs font-bold">{ratio.label}</span>
                    <span className="text-[10px] text-gray-400">{ratio.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Style Preset */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-[#00B4D8]" />
                النمط الإخراجي والبصري
              </label>
              <div className="grid grid-cols-2 gap-2">
                {STYLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setStylePreset(preset.id)}
                    disabled={isGenerating}
                    className={`p-2 rounded-xl border text-right transition-all flex flex-col gap-0.5 ${
                      stylePreset === preset.id
                        ? 'bg-[#00B4D8]/15 border-[#00B4D8] text-white'
                        : 'bg-[#121E2E] border-white/5 text-gray-400 hover:bg-[#1A283B] hover:border-white/10'
                    }`}
                  >
                    <span className="text-xs font-bold">{preset.label}</span>
                    <span className="text-[10px] text-gray-400 leading-tight">{preset.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* ============================================================ */}
            {/* REFERENCE VIDEO STYLE GUIDANCE (Phases 1, 8, 10)             */}
            {/* ============================================================ */}
            <div className="space-y-3 p-3.5 rounded-xl bg-gradient-to-br from-[#10192A] to-[#121E2E] border border-blue-500/20 shadow-lg shadow-blue-950/20">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-200 flex items-center gap-2">
                  <div className="w-5 h-5 rounded-md bg-[#1645FF]/20 border border-[#1645FF]/40 flex items-center justify-center text-[#3C78FF]">
                    <Sparkles className="w-3 h-3" />
                  </div>
                  <span>استلهم أسلوب فيديو مرجعي — Reference Video Style</span>
                </label>
                <span className="text-[10px] text-[#3C78FF] bg-[#1645FF]/10 border border-[#1645FF]/20 px-2 py-0.5 rounded font-mono">
                  Gemma 4 Vision
                </span>
              </div>

              <p className="text-[11px] text-gray-400 leading-relaxed">
                ارفع فيديو ملهم لاستخلاص هويته البصرية (الألوان، التكوين، العناوين الحركية، وقواعد الحركة) وتطبيقها بذكاء على نصك الحالي مع الاحتفاظ التام بمحتواك وعلامتك التجارية.
              </p>

              {/* Upload or Preview Box */}
              {!referenceVideoUrl ? (
                <label className="border-2 border-dashed border-white/10 hover:border-[#1645FF]/50 rounded-xl p-4 flex flex-col items-center justify-center gap-2 bg-black/20 hover:bg-black/30 transition-all cursor-pointer group">
                  <div className="w-10 h-10 rounded-full bg-white/5 group-hover:bg-[#1645FF]/20 flex items-center justify-center text-gray-400 group-hover:text-[#3C78FF] transition-all">
                    <UploadCloud className="w-5 h-5" />
                  </div>
                  <div className="text-center">
                    <span className="text-xs font-semibold text-gray-200 block group-hover:text-white transition-colors">
                      انقر لاختيار فيديو مرجعي (MP4, WebM, MOV)
                    </span>
                    <span className="text-[10px] text-gray-400 block mt-0.5">
                      يُفضل فيديو ترويجي قصير (مثال: 15–30 ثانية) بألوان وتصميم مميز
                    </span>
                  </div>
                  <input
                    type="file"
                    accept="video/*,.mp4,.webm,.mov"
                    className="hidden"
                    onChange={handleReferenceVideoSelected}
                    disabled={isGenerating || isAnalyzingReference}
                  />
                </label>
              ) : (
                <div className="space-y-3">
                  {/* Video Preview & Metadata Card */}
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex flex-col gap-2">
                    <div className="flex items-start gap-3">
                      <div className="w-28 h-20 rounded-lg overflow-hidden bg-black/60 shrink-0 border border-white/10 relative">
                        <video
                          src={referenceVideoUrl}
                          className="w-full h-full object-cover"
                          muted
                          playsInline
                          loop
                          autoPlay
                        />
                        <div className="absolute top-1 right-1 px-1.5 py-0.2 rounded bg-black/70 text-[9px] font-mono text-white">
                          مرجع
                        </div>
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-gray-100 truncate block">
                            {referenceVideoMetadata?.filename || referenceVideoFile?.name || 'فيديو مرجعي'}
                          </span>
                          <button
                            type="button"
                            onClick={handleRemoveReferenceVideo}
                            disabled={isAnalyzingReference || isGenerating}
                            className="p-1 rounded text-gray-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="إزالة الفيديو المرجعي"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-gray-300">
                          {referenceVideoMetadata?.durationSeconds && (
                            <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/5">
                              ⏱️ {referenceVideoMetadata.durationSeconds}ث
                            </span>
                          )}
                          {referenceVideoMetadata?.aspectRatio && (
                            <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/5">
                              📐 {referenceVideoMetadata.aspectRatio}
                            </span>
                          )}
                          {referenceVideoMetadata?.width && referenceVideoMetadata?.height && (
                            <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/5">
                              {referenceVideoMetadata.width}×{referenceVideoMetadata.height}
                            </span>
                          )}
                        </div>

                        <div className="text-[10px] text-gray-400 pt-0.5">
                          * لن يتم دمج هذا الفيديو كمشهد كامل، بل تُستخلص منه قواعد التصميم والألوان.
                        </div>
                      </div>
                    </div>

                    {/* Action Bar */}
                    {!referenceStyleProfile && (
                      <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={handleAnalyzeReferenceVideo}
                          disabled={isAnalyzingReference || isGenerating}
                          className="flex-1 py-2 px-3 rounded-lg text-xs font-bold bg-gradient-to-r from-[#1645FF] to-[#3C78FF] hover:from-[#1645FF]/90 hover:to-[#3C78FF]/90 text-white shadow-md shadow-[#1645FF]/25 flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                        >
                          {isAnalyzingReference ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{referenceAnalysisProgress || 'جارٍ التحليل...'}</span>
                            </>
                          ) : (
                            <>
                              <Wand2 className="w-3.5 h-3.5 text-amber-300" />
                              <span>تحليل الأسلوب البصري (Extract Style)</span>
                            </>
                          )}
                        </button>

                        <label className="px-2.5 py-2 rounded-lg text-xs bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 cursor-pointer transition-colors flex items-center gap-1">
                          <RefreshCw className="w-3 h-3" />
                          <span>استبدال</span>
                          <input
                            type="file"
                            accept="video/*,.mp4,.webm,.mov"
                            className="hidden"
                            onChange={handleReferenceVideoSelected}
                            disabled={isAnalyzingReference || isGenerating}
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Error Box */}
                  {referenceAnalysisError && (
                    <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <div className="flex-1 space-y-1">
                        <div className="font-semibold text-rose-300">تعذر تحليل الفيديو المرجعي</div>
                        <div className="text-[10px] text-rose-200/90 leading-relaxed">{referenceAnalysisError}</div>
                        <button
                          type="button"
                          onClick={handleAnalyzeReferenceVideo}
                          className="text-[10px] text-rose-300 underline font-semibold hover:text-white"
                        >
                          إعادة المحاولة
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Style Profile Result Preview (Phase 3 & 8) */}
                  {referenceStyleProfile && (
                    <div className="p-3 rounded-xl bg-gradient-to-br from-[#122347]/60 to-[#0C1628]/80 border border-[#3C78FF]/30 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span className="text-xs font-bold text-white">
                            نمط مرجعي مستخلص: {referenceStyleProfile.visualStyle.styleFamily}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleAnalyzeReferenceVideo}
                          disabled={isAnalyzingReference || isGenerating}
                          className="text-[10px] text-gray-400 hover:text-white flex items-center gap-1 transition-colors"
                          title="إعادة استخلاص النمط"
                        >
                          <RefreshCw className="w-2.5 h-2.5" />
                          <span>تحديث</span>
                        </button>
                      </div>

                      {/* Palette Swatches */}
                      <div className="space-y-1">
                        <span className="text-[10px] font-semibold text-gray-300 block">لوحة الألوان المستوحاة:</span>
                        <div className="grid grid-cols-4 gap-1.5">
                          <div className="p-1.5 rounded-lg bg-black/40 border border-white/5 flex flex-col items-center gap-1 text-center">
                            <span
                              className="w-5 h-5 rounded-full border border-white/20 shadow-sm"
                              style={{ backgroundColor: referenceStyleProfile.visualStyle.palette.primary }}
                            />
                            <span className="text-[9px] text-gray-300 font-mono">{referenceStyleProfile.visualStyle.palette.primary}</span>
                            <span className="text-[8px] text-gray-500">أساسي</span>
                          </div>

                          <div className="p-1.5 rounded-lg bg-black/40 border border-white/5 flex flex-col items-center gap-1 text-center">
                            <span
                              className="w-5 h-5 rounded-full border border-white/20 shadow-sm"
                              style={{ backgroundColor: referenceStyleProfile.visualStyle.palette.secondary }}
                            />
                            <span className="text-[9px] text-gray-300 font-mono">{referenceStyleProfile.visualStyle.palette.secondary}</span>
                            <span className="text-[8px] text-gray-500">ثانوي</span>
                          </div>

                          <div className="p-1.5 rounded-lg bg-black/40 border border-white/5 flex flex-col items-center gap-1 text-center">
                            <span
                              className="w-5 h-5 rounded-full border border-white/20 shadow-sm"
                              style={{ backgroundColor: referenceStyleProfile.visualStyle.palette.background }}
                            />
                            <span className="text-[9px] text-gray-300 font-mono">{referenceStyleProfile.visualStyle.palette.background}</span>
                            <span className="text-[8px] text-gray-500">خلفية</span>
                          </div>

                          <div className="p-1.5 rounded-lg bg-black/40 border border-white/5 flex flex-col items-center gap-1 text-center">
                            <span
                              className="w-5 h-5 rounded-full border border-white/20 shadow-sm"
                              style={{ backgroundColor: referenceStyleProfile.visualStyle.palette.accent }}
                            />
                            <span className="text-[9px] text-gray-300 font-mono">{referenceStyleProfile.visualStyle.palette.accent}</span>
                            <span className="text-[8px] text-gray-500">تمييز</span>
                          </div>
                        </div>
                      </div>

                      {/* Design Language Badges */}
                      <div className="flex flex-wrap gap-1 text-[10px]">
                        <span className="px-2 py-0.5 rounded-md bg-white/5 text-gray-300 border border-white/5">
                          ✨ حركة: {referenceStyleProfile.visualStyle.motionLanguage.character}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white/5 text-gray-300 border border-white/5">
                          🃏 بطاقات: {referenceStyleProfile.visualStyle.composition.cardStyle}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white/5 text-gray-300 border border-white/5">
                          🔤 خطوط: {referenceStyleProfile.visualStyle.typography.highlightTreatment}
                        </span>
                      </div>

                      {/* Style Strength Controls (Phase 8) */}
                      <div className="pt-2 border-t border-white/10 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-gray-300 text-[11px]">قوة تطبيق الأسلوب:</span>
                          <span className="text-[10px] text-[#3C78FF] font-medium font-mono">
                            {referenceStyleStrength === 'subtle' ? 'خفيف' : referenceStyleStrength === 'strong' ? 'قوي' : 'متوسط'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['subtle', 'balanced', 'strong'] as const).map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setReferenceStyleStrength(lvl)}
                              className={`py-1 px-2 rounded-lg text-[10px] font-medium border transition-all ${
                                referenceStyleStrength === lvl
                                  ? 'bg-[#1645FF] border-[#3C78FF] text-white font-bold shadow'
                                  : 'bg-black/30 border-white/5 text-gray-400 hover:text-white'
                              }`}
                            >
                              {lvl === 'subtle' ? 'خفيف (Subtle)' : lvl === 'balanced' ? 'متوسط (Balanced)' : 'قوي (Strong)'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Enable / Disable Toggle */}
                      <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                        <div className="space-y-0.5">
                          <span className="text-xs font-semibold text-white block">
                            تطبيق الأسلوب المرجعي على التوليد الحالي
                          </span>
                          <span className="text-[10px] text-gray-400 block">
                            توجيه المشاهد وحركات الموشن بالهوية المستخلصة
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={enableReferenceStyling}
                          onChange={(e) => setEnableReferenceStyling(e.target.checked)}
                          className="w-4 h-4 rounded accent-[#1645FF] cursor-pointer"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Audio & Voice Direction Controls (Milestone 2) */}
            <div className="space-y-2.5 p-3.5 rounded-xl bg-[#121E2E] border border-white/5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-200 flex items-center gap-1.5">
                  <Mic className="w-4 h-4 text-emerald-400" />
                  إعدادات الصوت والتعليق (Audio Direction)
                </label>
                <span className="text-[10px] text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded font-mono">
                  ElevenLabs + SFXMint
                </span>
              </div>

              {/* Voice Selector */}
              <div className="space-y-1">
                <label className="text-[11px] text-gray-400">الصوت المعتمد للتعليق:</label>
                <select
                  value={selectedVoiceId}
                  onChange={(e) => {
                    setSelectedVoiceId(e.target.value);
                    const v = voices.find(voice => voice.voiceId === e.target.value);
                    if (v) setSelectedVoiceName(v.name);
                  }}
                  disabled={isGenerating}
                  className="w-full bg-[#0A121D] border border-white/10 rounded-lg p-2 text-xs text-gray-200 focus:outline-none focus:border-[#00B4D8]"
                >
                  {voices.length > 0 ? (
                    voices.map((v) => (
                      <option key={v.voiceId} value={v.voiceId}>
                        {v.name} ({v.voiceId.slice(0, 8)}...)
                      </option>
                    ))
                  ) : (
                    <option value="21m00Tcm4TlvDq8ikWAM">Rachel (ElevenLabs افتراضي)</option>
                  )}
                </select>
              </div>

              {/* Voiceover Generation Toggle */}
              <div className="flex items-center justify-between pt-1 border-t border-white/5">
                <div className="space-y-0.5">
                  <div className="text-xs text-gray-200 font-semibold flex items-center gap-1.5">
                    توليد التعليق الصوتي فورياً (ElevenLabs Voiceover)
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-mono">موصى به</span>
                  </div>
                  <div className="text-[10px] text-gray-400">
                    ينشئ تعليقاً صوتياً عربياً احترافياً متوافقاً مع كل مشهد ويضعه فورياً على مسار الصوت
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={generateNarrationAuto}
                  onChange={(e) => setGenerateNarrationAuto(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-500 cursor-pointer"
                />
              </div>

              {/* Background Music Bed (Continuous Soundtrack) */}
              <div className="pt-2 border-t border-white/5 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-gray-200 flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5 text-[#00B4D8]" />
                    الخلفية الموسيقية المتصلة (Continuous Music Bed)
                  </label>
                  <span className="text-[9px] text-[#00B4D8] bg-[#00B4D8]/10 px-1.5 py-0.5 rounded font-mono">
                    30s Bed + Ducking
                  </span>
                </div>

                {backgroundMusicUrl ? (
                  <div className="p-2 rounded-lg bg-black/30 border border-emerald-500/30 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <Music className="w-4 h-4 text-emerald-400 shrink-0" />
                      <div className="truncate">
                        <span className="text-gray-200 font-medium block truncate text-[11px]">
                          {backgroundMusicName || 'ملف موسيقى مخصص'}
                        </span>
                        <span className="text-[9px] text-emerald-400 block">
                          جاهز للدمج طوال مدة الفيديو (30 ثانية)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleAudioPreview(backgroundMusicUrl)}
                        className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-gray-200 cursor-pointer"
                        title="معاينة المقطع"
                      >
                        {playingAudioUrl === backgroundMusicUrl ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBackgroundMusicUrl('');
                          setBackgroundMusicName('');
                        }}
                        className="p-1.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                        title="إزالة المقطع"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-black/20 border border-white/5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-gray-400 leading-tight">
                        رفع ملف موسيقي مرخص ليعمل كخلفية متصلة طوال مدة الإعلان مع خفض الصوت أثناء الكلام:
                      </span>
                      <label className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#00B4D8]/15 hover:bg-[#00B4D8]/25 text-[#00B4D8] border border-[#00B4D8]/30 cursor-pointer transition-all flex items-center gap-1">
                        <Upload className="w-3 h-3" />
                        <span>{isUploadingMusic ? 'جارٍ الرفع...' : 'رفع موسيقى'}</span>
                        <input
                          type="file"
                          accept="audio/*,.mp3,.wav,.m4a,.aac"
                          className="hidden"
                          onChange={handleMusicUpload}
                          disabled={isUploadingMusic || isGenerating}
                        />
                      </label>
                    </div>
                    <p className="text-[9px] text-gray-500 leading-relaxed">
                      * التوليد الآلي للموسيقى بالذكاء الاصطناعي غير متوفر بمستودع المشروع لعدم وجود مزود مثل Suno/Udio. رفع ملفك هنا يضمن موسيقى مستمرة 100%.
                    </p>
                  </div>
                )}
              </div>

              {/* Providers Status Indicators */}
              <div className="grid grid-cols-3 gap-1.5 pt-2 text-[10px]">
                <div className="p-1.5 rounded bg-black/20 border border-white/5 flex flex-col items-center text-center">
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <Mic className="w-3 h-3" /> تعليق
                  </span>
                  <span className="text-gray-400">ElevenLabs (نشط)</span>
                </div>
                <div className="p-1.5 rounded bg-black/20 border border-white/5 flex flex-col items-center text-center">
                  <span className="text-blue-400 font-bold flex items-center gap-1">
                    <Volume2 className="w-3 h-3" /> مؤثرات
                  </span>
                  <span className="text-gray-400">SFXMint CC0</span>
                </div>
                <div className="p-1.5 rounded bg-black/20 border border-white/5 flex flex-col items-center text-center">
                  <span className="text-[#00B4D8] font-bold flex items-center gap-1">
                    <Music className="w-3 h-3" /> موسيقى
                  </span>
                  <span className={backgroundMusicUrl ? 'text-emerald-400 font-semibold' : 'text-gray-400'}>
                    {backgroundMusicUrl ? 'مرفوع جاهز' : 'رفع يدوي'}
                  </span>
                </div>
              </div>
            </div>

            {/* Stock Media Toggle */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#121E2E] border border-white/5">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-[#00B4D8]" />
                <div>
                  <div className="text-xs font-medium text-gray-200">
                    البحث عن وسائط مرئية تلقائياً
                  </div>
                  <div className="text-[10px] text-gray-400">
                    مطابقة لقطات مجانية لكل مشهد من Pixabay
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={includeStock}
                onChange={(e) => setIncludeStock(e.target.checked)}
                className="w-4 h-4 rounded accent-[#00B4D8] cursor-pointer"
              />
            </div>

            {/* Error Banner */}
            {generationError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-red-300">تعذر إكمال التوليد</div>
                  <div className="text-[11px] leading-relaxed text-red-200/90">{generationError}</div>
                </div>
              </div>
            )}

            {/* Actions for Step 1 */}
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={handleGeneratePlan}
                disabled={isGenerating || !prompt.trim()}
                className="w-full py-4 rounded-xl font-bold text-sm bg-gradient-to-r from-[#00B4D8] via-[#0096C7] to-[#0077B6] hover:from-[#00B4D8]/90 hover:to-[#0077B6]/90 text-white shadow-xl shadow-[#00B4D8]/25 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-50"
              >
                <div className="flex items-center gap-2">
                  {isGenerating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-amber-300" />
                  )}
                  <span>توليد فيديو متكامل بالذكاء الاصطناعي ({duration} ثانية)</span>
                </div>
                <span className="text-[10px] text-sky-100 font-normal">
                  تخطيط كامل، لقطات حقيقية، موشن جرافيك، تعليق صوتي عربي وموسيقى
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!prompt.trim()) {
                    toast.error('يرجى كتابة نص أو فكرة الفيديو أولاً');
                    return;
                  }
                  setStage('assets');
                }}
                disabled={isGenerating}
                className="w-full py-2.5 rounded-xl text-xs text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all text-center flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5 text-[#00B4D8]" />
                <span>تخصيص أصول وشعار العلامة التجارية واشتراطات المشاهد (اختياري)</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>

              {/* Multi-Stage Generation Progress Feedback */}
              {isGenerating && (
                <div className="p-3.5 rounded-xl bg-gradient-to-b from-[#0F1E33] to-[#0A121D] border border-[#00B4D8]/40 shadow-xl space-y-2.5 mt-2 animate-in fade-in duration-200">
                  <div className="flex items-center gap-2.5">
                    <Loader2 className="w-4 h-4 text-[#00B4D8] animate-spin shrink-0" />
                    <span className="text-xs font-bold text-white">
                      جارٍ بناء الفيديو الكامل ({duration} ثانية)...
                    </span>
                  </div>
                  <div className="space-y-1.5 text-[10px] text-gray-300 pr-1">
                    <div className="flex items-center gap-2 text-emerald-400">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span>1. تحليل البريف والتوجه الإبداعي ({aspectRatio})</span>
                    </div>
                    <div className="flex items-center gap-2 text-[#00B4D8] animate-pulse">
                      <Loader2 className="w-3 h-3 shrink-0 animate-spin" />
                      <span>2. تخطيط المشاهد وتوزيع التوقيتات بدقة ({duration}.0 ثانية)</span>
                    </div>
                    <div className="flex items-center gap-2 text-gray-400">
                      <span className="w-3 h-3 rounded-full bg-white/10 flex items-center justify-center text-[8px] font-mono">3</span>
                      <span>3. اختيار الوسائط والموشن جرافيك والصور الذكية</span>
                    </div>
                    <div className="flex items-center gap-2 text-gray-400">
                      <span className="w-3 h-3 rounded-full bg-white/10 flex items-center justify-center text-[8px] font-mono">4</span>
                      <span>4. توليد التعليق الصوتي والمؤثرات المتزامنة</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* ============================================================ */}
        {/* STAGE 2: BRAND ASSETS & SHOT REQUIREMENTS (PHASE 1)          */}
        {/* ============================================================ */}
        {stage === 'assets' && (
          <div className="space-y-5 animate-in fade-in duration-200">
            {/* Header info */}
            <div className="p-3 rounded-xl bg-[#121E2E] border border-white/5 space-y-1">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#00B4D8]" />
                <span>إعداد الأصول الخاصة وشعار العلامة (Brand Assets Setup)</span>
              </div>
              <p className="text-[11px] text-gray-400 leading-relaxed">
                حدد الشعار وأصول منتجاتك أو لقطات الشاشة هنا قبل التوليد. سيقوم المخرج الذكي بدمجها وترتيب ظهورها في المشاهد المناسبة بالاشتراك مع مكتبة الوسائط الخارجية.
              </p>
            </div>

            {/* 1. Brand Logo Setup & Placement */}
            <div className="space-y-3 p-3.5 rounded-xl bg-[#121E2E] border border-white/5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-200 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  شعار العلامة التجارية (Brand Logo)
                </label>
                <span className="text-[10px] text-amber-400/90 bg-amber-400/10 px-2 py-0.5 rounded font-medium">
                  طبقة مستقلة طوال الفيديو
                </span>
              </div>

              {/* Logo URL / File upload */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="رابط الشعار (PNG شفاف) أو ارفع ملف من جهازك..."
                  className="flex-1 bg-[#0A121D] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-[#00B4D8]"
                />
                <label className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-gray-300 hover:text-white cursor-pointer flex items-center gap-1 shrink-0 transition-colors">
                  {isUploadingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00B4D8]" /> : <UploadCloud className="w-3.5 h-3.5 text-[#00B4D8]" />}
                  {isUploadingLogo ? 'جارٍ الرفع...' : 'رفع'}
                  <input type="file" accept="image/*" disabled={isUploadingLogo} onChange={(e) => handleFileUpload(e, true)} className="hidden" />
                </label>
              </div>

              {/* Placement & Interactive Live Preview Box */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                {/* Placement Controls */}
                <div className="space-y-2">
                  <label className="text-[11px] text-gray-400 font-medium">موضع الشعار في الإطار:</label>
                  <div className="grid grid-cols-2 gap-1 text-[10px]">
                    {(['top-right', 'top-left', 'bottom-right', 'bottom-left'] as const).map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setLogoPlacement(p)}
                        className={`p-1.5 rounded border text-center transition-all cursor-pointer ${
                          logoPlacement === p
                            ? 'bg-[#00B4D8]/20 border-[#00B4D8] text-white font-bold'
                            : 'bg-black/20 border-white/5 text-gray-400 hover:bg-white/5'
                        }`}
                      >
                        {p === 'top-right' ? 'أعلى اليمين' : p === 'top-left' ? 'أعلى اليسار' : p === 'bottom-right' ? 'أسفل اليمين' : 'أسفل اليسار'}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-[10px] text-gray-400">
                      <span>حجم الشعار:</span>
                      <span className="font-mono text-white font-bold">{logoSizePercent}%</span>
                    </div>
                    <input
                      type="range"
                      min="8"
                      max="24"
                      value={logoSizePercent}
                      onChange={(e) => setLogoSizePercent(Number(e.target.value))}
                      className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-[#00B4D8]"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-gray-400">
                      <span>الهامش عن الحافة:</span>
                      <span className="font-mono text-white font-bold">{logoMarginPercent}%</span>
                    </div>
                    <input
                      type="range"
                      min="2"
                      max="8"
                      value={logoMarginPercent}
                      onChange={(e) => setLogoMarginPercent(Number(e.target.value))}
                      className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-[#00B4D8]"
                    />
                  </div>
                </div>

                {/* Simulated Live Preview Box */}
                <div className="flex flex-col items-center justify-center p-2 rounded-lg bg-black/40 border border-white/10">
                  <div className="text-[10px] text-gray-400 mb-1.5 font-medium">معاينة موضع وحجم الشعار:</div>
                  <div
                    className={`w-32 bg-[#0B1522] border border-dashed border-[#00B4D8]/40 rounded relative overflow-hidden flex items-center justify-center shadow-inner transition-all ${
                      aspectRatio === '9:16' ? 'h-44' : aspectRatio === '1:1' ? 'h-32' : 'h-20'
                    }`}
                  >
                    <span className="text-[9px] text-gray-600 select-none">فيديو المشهد</span>
                    {/* Render logo positioned in simulated canvas */}
                    <div
                      className="absolute z-10 flex items-center justify-center transition-all pointer-events-none"
                      style={{
                        top: logoPlacement.startsWith('top') ? `${logoMarginPercent * 1.8}%` : 'auto',
                        bottom: logoPlacement.startsWith('bottom') ? `${logoMarginPercent * 1.8}%` : 'auto',
                        right: logoPlacement.endsWith('right') ? `${logoMarginPercent * 1.8}%` : 'auto',
                        left: logoPlacement.endsWith('left') ? `${logoMarginPercent * 1.8}%` : 'auto',
                        maxWidth: `${logoSizePercent * 2.2}%`,
                      }}
                    >
                      {logoUrl ? (
                        <img src={logoUrl} alt="Logo preview" className="max-w-full max-h-7 object-contain drop-shadow" />
                      ) : (
                        <span className="px-1 py-0.5 rounded bg-[#00B4D8]/30 border border-[#00B4D8] text-[8px] font-bold text-white shadow-sm">
                          LOGO
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Additional Brand Assets & Shot Requirements */}
            <div className="space-y-3 p-3.5 rounded-xl bg-[#121E2E] border border-white/5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-200 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-purple-400" />
                  أصول ولقطات المشاهد الخاصة (Shot Media)
                </label>
                <span className="text-[10px] text-purple-400/90 bg-purple-400/10 px-2 py-0.5 rounded font-mono">
                  {brandAssets.filter(a => a.role !== 'logo').length} أصول مجهزة
                </span>
              </div>

              <p className="text-[11px] text-gray-400 leading-relaxed">
                أضف صور منتجاتك، أو لقطات شاشة لتطبيقك، أو مقاطع فيديو خاصة. سيفضل المخرج الذكي إسنادها للمشاهد المناسبة بدقة قبل البحث عن لقطات تكميلية.
              </p>

              {/* Form to add an asset */}
              <div className="space-y-2 p-2.5 rounded-lg bg-black/20 border border-white/5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-gray-400">الدور الدلالي للأصل:</label>
                    <select
                      value={newAssetRole}
                      onChange={(e) => {
                        const role = e.target.value as PreGenAssetRole;
                        setNewAssetRole(role);
                        if (role === 'main_footage') setNewAssetType('video');
                      }}
                      className="w-full bg-[#0A121D] border border-white/10 rounded p-1.5 text-xs text-gray-200 mt-1"
                    >
                      <option value="product_image">صورة منتج (Product Image)</option>
                      <option value="ui_screenshot">لقطة شاشة للتطبيق (UI Screenshot)</option>
                      <option value="main_footage">فيديو رئيسي (Main Footage)</option>
                      <option value="supporting_visual">لقطة داعمة (Supporting Visual)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-400">اسم أو وصف مختصر للأصل:</label>
                    <input
                      type="text"
                      value={newAssetName}
                      onChange={(e) => setNewAssetName(e.target.value)}
                      placeholder="مثال: واجهة لوحة تحكم التطبيق"
                      className="w-full bg-[#0A121D] border border-white/10 rounded p-1.5 text-xs text-gray-200 mt-1"
                    />
                  </div>
                </div>

                <div className="flex gap-2 items-center">
                  <input
                    type="text"
                    value={newAssetUrl}
                    onChange={(e) => setNewAssetUrl(e.target.value)}
                    placeholder="رابط الصورة أو الفيديو أو ارفع ملف من جهازك..."
                    className="flex-1 bg-[#0A121D] border border-white/10 rounded p-1.5 text-xs text-gray-200"
                  />
                  <label className="px-2.5 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-gray-300 hover:text-white cursor-pointer flex items-center gap-1 shrink-0 transition-colors">
                    {isUploadingAsset ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00B4D8]" /> : <UploadCloud className="w-3.5 h-3.5 text-[#00B4D8]" />}
                    {isUploadingAsset ? 'جارٍ الرفع...' : 'رفع'}
                    <input type="file" accept="image/*,video/*" disabled={isUploadingAsset} onChange={(e) => handleFileUpload(e, false)} className="hidden" />
                  </label>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-4 text-[11px] text-gray-300">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newAssetRequired}
                        onChange={(e) => setNewAssetRequired(e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-[#00B4D8]"
                      />
                      <span>أصل إلزامي (Required)</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newAssetReusable}
                        onChange={(e) => setNewAssetReusable(e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-[#00B4D8]"
                      />
                      <span>قابل للتكرار في أكثر من مشهد</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddBrandAsset}
                    disabled={!newAssetUrl.trim()}
                    className="px-3 py-1 rounded-lg bg-[#00B4D8] hover:bg-[#00B4D8]/90 text-white font-bold text-xs flex items-center gap-1 disabled:opacity-40 cursor-pointer transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة الأصل
                  </button>
                </div>
              </div>

              {/* Added Assets List with Vision Intelligence */}
              {brandAssets.filter(a => a.role !== 'logo').length > 0 && (
                <div className="space-y-2 pt-1">
                  {brandAssets.filter(a => a.role !== 'logo').map((asset) => (
                    <div
                      key={asset.id}
                      className="p-2.5 rounded-xl bg-black/30 border border-white/5 space-y-2 text-[11px] transition-all hover:border-white/10"
                    >
                      {/* Asset Header Row */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 truncate max-w-[65%]">
                          <span className="w-7 h-7 rounded-lg bg-black/40 border border-white/10 flex items-center justify-center shrink-0 overflow-hidden shadow-inner">
                            {asset.mediaType === 'image' ? (
                              <img src={asset.url} alt={asset.name} className="w-full h-full object-cover" />
                            ) : (
                              <Video className="w-3.5 h-3.5 text-blue-400" />
                            )}
                          </span>
                          <span className="font-semibold text-white truncate">{asset.name}</span>
                          <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 text-[9px] shrink-0">
                            {asset.role === 'product_image' ? 'منتج' : asset.role === 'ui_screenshot' ? 'واجهة' : asset.role === 'main_footage' ? 'مشهد رئيسي' : 'مرئي داعم'}
                          </span>
                          {asset.required && (
                            <span className="px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9px] shrink-0">
                              إلزامي
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {/* Vision Intelligence Trigger / Status */}
                          {asset.mediaType === 'image' && (
                            <>
                              {asset.visionStatus === 'analyzing' || analyzingAssetId === asset.id ? (
                                <span className="flex items-center gap-1 text-[9px] text-[#00B4D8] bg-[#00B4D8]/10 px-2 py-0.5 rounded border border-[#00B4D8]/20 animate-pulse font-mono">
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  Gemma Vision...
                                </span>
                              ) : asset.visionAnalysis ? (
                                <button
                                  type="button"
                                  onClick={() => setExpandedVisionAssetId(prev => prev === asset.id ? null : asset.id)}
                                  className="flex items-center gap-1 text-[9px] text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 px-2 py-0.5 rounded border border-emerald-500/20 transition-all font-medium cursor-pointer"
                                  title="عرض تفاصيل تحليل الذكاء الاصطناعي للصورة"
                                >
                                  <Eye className="w-2.5 h-2.5" />
                                  <span>رؤية ذكية</span>
                                  {expandedVisionAssetId === asset.id ? (
                                    <ChevronUp className="w-2.5 h-2.5" />
                                  ) : (
                                    <ChevronDown className="w-2.5 h-2.5" />
                                  )}
                                </button>
                              ) : asset.visionStatus === 'failed' ? (
                                <button
                                  type="button"
                                  onClick={() => handleAnalyzeAsset(asset)}
                                  className="flex items-center gap-1 text-[9px] text-red-400 bg-red-500/10 hover:bg-red-500/20 px-2 py-0.5 rounded border border-red-500/20 transition-all cursor-pointer"
                                  title={asset.visionError || 'تعذر التحليل، انقر لإعادة المحاولة'}
                                >
                                  <AlertCircle className="w-2.5 h-2.5" />
                                  <span>إعادة التحليل</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleAnalyzeAsset(asset)}
                                  className="flex items-center gap-1 text-[9px] text-gray-300 bg-white/5 hover:bg-white/10 px-2 py-0.5 rounded border border-white/10 transition-all cursor-pointer hover:text-white"
                                  title="تحليل الصورة وتحديد محتواها ودورها الذكي"
                                >
                                  <Eye className="w-2.5 h-2.5 text-[#00B4D8]" />
                                  <span>تحليل الرؤية</span>
                                </button>
                              )}
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => setBrandAssets(prev => prev.filter(x => x.id !== asset.id))}
                            className="p-1 rounded hover:bg-red-500/20 text-gray-400 hover:text-red-400 transition-colors cursor-pointer"
                            title="حذف الأصل"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Vision Analysis Failure Alert Banner */}
                      {asset.visionStatus === 'failed' && asset.visionError && (
                        <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/25 flex items-start justify-between gap-2 text-[11px] text-red-300">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <span className="font-semibold block text-red-200">تعذر تحليل الصورة:</span>
                              <p className="text-[10px] text-red-300/90 leading-relaxed">{asset.visionError}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAnalyzeAsset(asset)}
                            disabled={analyzingAssetId === asset.id}
                            className="shrink-0 px-2 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 font-bold text-[10px] flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <RefreshCw className="w-2.5 h-2.5" />
                            <span>إعادة الفحص</span>
                          </button>
                        </div>
                      )}

                      {/* Vision Intelligence Expanded Card */}
                      {expandedVisionAssetId === asset.id && asset.visionAnalysis && (
                        <div className="p-3 rounded-lg bg-gradient-to-b from-[#0C1726] to-[#070D18] border border-[#00B4D8]/30 space-y-2.5 text-[11px] animate-in fade-in duration-150">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 font-bold text-white text-xs">
                                <Sparkles className="w-3 h-3 text-[#00B4D8]" />
                                <span>تقرير الرؤية الذكية (Gemma 4 31B)</span>
                              </div>
                              <p className="text-gray-300 text-[11px] leading-relaxed">
                                {asset.visionAnalysis.description}
                              </p>
                              <div className="text-[10px] text-[#00B4D8] bg-[#00B4D8]/10 px-2 py-0.5 rounded border border-[#00B4D8]/20 flex items-center gap-1.5 mt-1">
                                <Info className="w-3 h-3 shrink-0" />
                                <span>معزول كعنصر مرئي للمنتج (لن يستبدل نص أو سيناريو الإعلان)</span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleAnalyzeAsset(asset)}
                              disabled={analyzingAssetId === asset.id}
                              className="text-[10px] text-gray-400 hover:text-white flex items-center gap-1 shrink-0 p-1 rounded hover:bg-white/5 cursor-pointer disabled:opacity-50"
                              title="إعادة فحص الصورة بالنموذج"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>إعادة فحص</span>
                            </button>
                          </div>

                          {/* Suggested Role & Stage */}
                          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/5">
                            <div className="p-2 rounded bg-black/30 border border-white/5 space-y-1">
                              <span className="text-[10px] text-gray-400">الدور المكتشف:</span>
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-semibold text-white capitalize">
                                  {asset.visionAnalysis.detectedRole}
                                </span>
                                {asset.visionAnalysis.detectedRole !== asset.role && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!asset.visionAnalysis) return;
                                      const detectedRole = asset.visionAnalysis.detectedRole;
                                      setBrandAssets(prev => prev.map(a => a.id === asset.id ? { ...a, role: detectedRole } : a));
                                      toast.success(`تم تغيير دور الأصل إلى "${detectedRole}"`);
                                    }}
                                    className="text-[9px] px-1.5 py-0.5 rounded bg-[#00B4D8]/20 hover:bg-[#00B4D8]/30 text-[#00B4D8] font-bold cursor-pointer"
                                  >
                                    تطبيق
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="p-2 rounded bg-black/30 border border-white/5 space-y-1">
                              <span className="text-[10px] text-gray-400">المشهد المقترح:</span>
                              <div className="font-semibold text-emerald-300 truncate">
                                {asset.visionAnalysis.suggestedStage || 'core_explanation'}
                              </div>
                            </div>
                          </div>

                          {/* Objects & Brand detection */}
                          {asset.visionAnalysis.objects && asset.visionAnalysis.objects.length > 0 && (
                            <div className="flex flex-wrap gap-1 items-center pt-0.5">
                              <span className="text-[10px] text-gray-400 mr-1">العناصر المرئية:</span>
                              {asset.visionAnalysis.objects.map((obj, i) => (
                                <span key={i} className="px-1.5 py-0.5 rounded bg-white/5 text-gray-300 text-[10px] border border-white/5">
                                  {obj}
                                </span>
                              ))}
                              {asset.visionAnalysis.brandName && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] border border-amber-500/20 font-bold">
                                  العلامة: {asset.visionAnalysis.brandName}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Suggested Rationale */}
                          {asset.visionAnalysis.suggestedUsageRationale && (
                            <div className="text-[10px] text-gray-400 italic bg-black/20 p-1.5 rounded border border-white/5">
                              💡 {asset.visionAnalysis.suggestedUsageRationale}
                            </div>
                          )}

                          {/* Legibility / Quality Issues Warning */}
                          {asset.visionAnalysis.qualityIssues && asset.visionAnalysis.qualityIssues.length > 0 && (
                            <div className="flex flex-col gap-1 p-2 rounded bg-amber-500/10 border border-amber-500/25">
                              <span className="text-[10px] text-amber-400 font-bold flex items-center gap-1">
                                ⚠️ تنبيه جودة لقطة الشاشة:
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {asset.visionAnalysis.qualityIssues.map((issue, idx) => (
                                  <span key={idx} className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                                    {issue}
                                  </span>
                                ))}
                              </div>
                              <span className="text-[9px] text-gray-400">
                                إذا كانت الشاشة تحتوي على نافذة مظلمة أو عناصر محجوبة، يُنصح برفع لقطة شاشة واضحة بديلة.
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Error Banner */}
            {generationError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-red-300">تعذر إكمال التوليد</div>
                  <div className="text-[11px] leading-relaxed text-red-200/90">{generationError}</div>
                </div>
              </div>
            )}

            {/* Step 2 Actions */}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handleGeneratePlan}
                disabled={isGenerating}
                className="w-full py-3.5 rounded-xl font-bold text-xs bg-gradient-to-r from-[#00B4D8] to-[#0077B6] hover:from-[#00B4D8]/90 hover:to-[#0077B6]/90 text-white shadow-lg shadow-[#00B4D8]/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ تحليل النص وتوزيع الأصول والمؤثرات الصوتية...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>توليد فيديو متكامل بالذكاء الاصطناعي ({duration} ثانية)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setStage('brief')}
                disabled={isGenerating}
                className="w-full py-2.5 rounded-xl text-xs text-gray-400 hover:text-white hover:bg-white/5 transition-all text-center flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>الرجوع لتعديل السيناريو والأبعاد</span>
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STAGE 3: REVIEW SCENE PLAN WITH AUDIO & VISUAL BREAKDOWN     */}
        {/* ============================================================ */}
        {stage === 'review' && generatedPlan && (
          <div className="space-y-4 animate-in fade-in duration-200">
            {/* Plan Summary Card */}
            <div className="p-3.5 rounded-xl bg-[#121E2E] border border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  {generatedPlan.title}
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#00B4D8]/20 text-[#00B4D8] font-mono">
                  {generatedPlan.totalDuration} ثانية
                </span>
              </div>
              <div className="flex flex-wrap gap-2 text-[10px] text-gray-400">
                <span className="bg-white/5 px-2 py-0.5 rounded">
                  المشاهد: {generatedPlan.scenes.length}
                </span>
                <span className="bg-white/5 px-2 py-0.5 rounded">
                  الأبعاد: {generatedPlan.aspectRatio}
                </span>
                <span className="bg-white/5 px-2 py-0.5 rounded capitalize">
                  النمط: {generatedPlan.stylePreset}
                </span>
                <span className="bg-emerald-500/10 text-emerald-300 px-2 py-0.5 rounded">
                  المؤثرات الصوتية: {generatedPlan.audioSummary?.resolvedSoundEffectsCount || 0} جاهزة
                </span>
              </div>
            </div>

            {/* Reference Style Guidance Banner */}
            {generatedPlan.referenceStyleProfile && (
              <div className="p-3 rounded-xl bg-gradient-to-r from-[#1645FF]/15 to-[#3C78FF]/10 border border-[#1645FF]/30 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-[#1645FF]/30 border border-[#3C78FF]/40 flex items-center justify-center text-[#3C78FF] shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-white flex items-center gap-1.5">
                      <span>أسلوب بصري مستلهم: {generatedPlan.referenceStyleProfile.visualStyle.styleFamily}</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#1645FF]/30 text-blue-200 font-mono">
                        {generatedPlan.referenceStyleStrength === 'strong' ? 'قوة: قوية' : (generatedPlan.referenceStyleStrength === 'subtle' ? 'قوة: خفيفة' : 'قوة: متوازنة')}
                      </span>
                    </div>
                    <span className="text-[10px] text-gray-300 block">
                      تم توجيه لوحة الألوان والحركات والعناوين الحركية بنمط الفيديو المرجعي مع المحافظة على نصك الأصلي.
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 pr-2">
                  <span
                    className="w-4 h-4 rounded-full border border-white/20 shadow-sm"
                    style={{ backgroundColor: generatedPlan.referenceStyleProfile.visualStyle.palette.primary }}
                    title={`اللون الأساسي: ${generatedPlan.referenceStyleProfile.visualStyle.palette.primary}`}
                  />
                  <span
                    className="w-4 h-4 rounded-full border border-white/20 shadow-sm"
                    style={{ backgroundColor: generatedPlan.referenceStyleProfile.visualStyle.palette.secondary }}
                    title={`اللون الثانوي: ${generatedPlan.referenceStyleProfile.visualStyle.palette.secondary}`}
                  />
                  <span
                    className="w-4 h-4 rounded-full border border-white/20 shadow-sm"
                    style={{ backgroundColor: generatedPlan.referenceStyleProfile.visualStyle.palette.background }}
                    title={`لون الخلفية: ${generatedPlan.referenceStyleProfile.visualStyle.palette.background}`}
                  />
                  <span
                    className="w-4 h-4 rounded-full border border-white/20 shadow-sm"
                    style={{ backgroundColor: generatedPlan.referenceStyleProfile.visualStyle.palette.accent }}
                    title={`لون التمييز: ${generatedPlan.referenceStyleProfile.visualStyle.palette.accent}`}
                  />
                </div>
              </div>
            )}

            {/* Storyboard Integrity Banner */}
            {generatedPlan.integrityReport && (
              <div className={`p-3 rounded-xl border flex items-start justify-between gap-2.5 text-xs ${
                generatedPlan.integrityReport.detectedDiagnosticLeaks.length > 0
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              }`}>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${
                    generatedPlan.integrityReport.detectedDiagnosticLeaks.length > 0 ? 'text-amber-400' : 'text-emerald-400'
                  }`} />
                  <div className="space-y-0.5">
                    <div className="font-bold flex items-center gap-1.5">
                      <span>فحص سلامة المحتوى (Storyboard Integrity)</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${
                        generatedPlan.integrityReport.detectedDiagnosticLeaks.length > 0 ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                      }`}>
                        {generatedPlan.integrityReport.language === 'ar' ? 'عربي (Arabic)' : 'English'}
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90 leading-relaxed">
                      {generatedPlan.integrityReport.detectedDiagnosticLeaks.length > 0
                        ? `تم رصد وتطهير ${generatedPlan.integrityReport.sanitizedScenesCount} مشاهد من نصوص تشخيصية داخلية لتتوافق حصرياً مع البريف التسويقي المعتمد.`
                        : 'تم التحقق من سلامة اللوحة القصصية: المشاهد والعناوين متوافقة 100% مع بريفك التسويقي وخالية من أي نصوص أو أخطاء برمجية.'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Global Audio Actions in Review */}
            <div className="p-3 rounded-xl bg-[#101B2B] border border-emerald-500/20 flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-gray-200 flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  التعليق الصوتي الإجمالي
                </div>
                <div className="text-[10px] text-gray-400">
                  {generatedPlan.scenes.filter(s => s.audioIntent?.narration?.status === 'generated').length} من أصل {generatedPlan.scenes.length} مشاهد مولّدة صوتياً
                </div>
              </div>

              <button
                onClick={handleGenerateAllVoiceovers}
                disabled={isGeneratingAllVoice}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
              >
                {isGeneratingAllVoice ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>جارٍ التوليد...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3" />
                    <span>توليد كل الأصوات (ElevenLabs)</span>
                  </>
                )}
              </button>
            </div>

            {/* Music Bed Status Notice */}
            {generatedPlan.musicPlan?.audioUrl ? (
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-[11px] text-emerald-200">
                <div className="flex items-center gap-2">
                  <Music className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div>
                    <span className="font-semibold text-emerald-300 block">الموسيقى الخلفية جاهزة ومدمجة:</span>
                    <span>تم اعتماد مسار موسيقي متصل يمتد طوال مدة الفيديو مع خفض الصوت أثناء التعليق.</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleAudioPreview(generatedPlan.musicPlan?.audioUrl)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer transition-all shrink-0"
                >
                  {playingAudioUrl === generatedPlan.musicPlan?.audioUrl ? (
                    <>
                      <Pause className="w-3.5 h-3.5" /> <span>إيقاف</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" /> <span>استماع</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-amber-500/5 border border-amber-500/20 flex items-start gap-2 text-[11px] text-amber-200/90">
                <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-amber-300 block">الموسيقى الخلفية (Music Bed):</span>
                  <span>
                    محددة بالخطة ({generatedPlan.musicPlan?.genre || 'سينمائية'} مع خفض تلقائي). مزود التوليد الآلي غير مثبت بالمستودع؛ يمكنك رفع ملف موسيقي مرخص في خطوة الإعدادات لدمجه مباشرة.
                  </span>
                </div>
              </div>
            )}

            {/* Scenes Timeline Breakdown */}
            <div className="space-y-3">
              <label className="text-xs font-semibold text-gray-300 flex items-center justify-between">
                <span>توزيع المشاهد والأصول الصوتية ({generatedPlan.scenes.length})</span>
                <span className="text-[10px] text-gray-500 font-normal">
                  مرئيات + نصوص + تعليق + مؤثرات
                </span>
              </label>

              {generatedPlan.scenes.map((scene, idx) => {
                const narration = scene.audioIntent?.narration;
                const hasVoiceAudio = Boolean(narration?.audioUrl);
                const sfxList = scene.audioIntent?.soundEffects || [];

                return (
                  <div
                    key={scene.sceneId || idx}
                    className="p-3 rounded-xl bg-[#121E2E] border border-white/10 hover:border-white/20 transition-all space-y-2.5"
                  >
                    {/* Scene Header */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-[#00B4D8]/20 text-[#00B4D8] text-[10px] font-bold flex items-center justify-center font-mono">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold text-gray-100">
                          {scene.name}
                        </span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-gray-400 capitalize">
                          {scene.narrativeStage}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-gray-400 bg-black/30 px-2 py-0.5 rounded">
                        {scene.duration}ث
                      </span>
                    </div>

                    {/* Headline Title */}
                    {scene.headlineText && (
                      <div className="flex items-center gap-1.5 text-[11px] text-[#00B4D8] bg-[#00B4D8]/10 px-2.5 py-1 rounded-md">
                        <Type className="w-3 h-3 shrink-0" />
                        <span className="font-semibold">{scene.headlineText}</span>
                      </div>
                    )}

                    {/* Narration Script & Audio Controls */}
                    {scene.scriptSegment && (
                      <div className="text-[11px] text-gray-300 bg-black/25 p-2.5 rounded-lg space-y-2 border-r-2 border-emerald-400">
                        <div className="flex items-center justify-between">
                          <span className="text-emerald-400 text-[10px] font-bold flex items-center gap-1">
                            <Mic className="w-3 h-3" /> التعليق الصوتي:
                          </span>

                          <div className="flex items-center gap-1.5">
                            {hasVoiceAudio ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => toggleAudioPreview(narration?.audioUrl)}
                                  className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 transition-all cursor-pointer"
                                >
                                  {playingAudioUrl === narration?.audioUrl ? (
                                    <>
                                      <Pause className="w-3 h-3" /> إيقاف
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-3 h-3" /> استماع
                                    </>
                                  )}
                                </button>
                                <span className="text-[9px] bg-emerald-500/10 text-emerald-400 px-1.5 py-0.5 rounded">
                                  جاهز
                                </span>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleGenerateVoiceoverForScene(scene.sceneId)}
                                disabled={generatingVoiceSceneId === scene.sceneId}
                                className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-all cursor-pointer disabled:opacity-50"
                              >
                                {generatingVoiceSceneId === scene.sceneId ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin" /> جارٍ التوليد...
                                  </>
                                ) : (
                                  <>
                                    <Sparkles className="w-3 h-3" /> توليد الصوت
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="leading-relaxed text-gray-200">"{scene.scriptSegment}"</p>
                      </div>
                    )}

                    {/* Sound Effects Section (Milestone 2) */}
                    {sfxList.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[10px] text-gray-400 font-semibold flex items-center gap-1">
                          <Volume2 className="w-3 h-3 text-blue-400" />
                          المؤثرات الصوتية المرتبطة بالمشهد:
                        </span>

                        <div className="space-y-1">
                          {sfxList.map((sfx, sfxIdx) => (
                            <div
                              key={sfx.id || sfxIdx}
                              className="flex items-center justify-between p-2 rounded-lg bg-black/20 border border-white/5 text-[10px]"
                            >
                              <div className="flex items-center gap-2 truncate max-w-[70%]">
                                <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 font-mono text-[9px]">
                                  +{sfx.startOffsetSec.toFixed(1)}ث
                                </span>
                                <span className="text-gray-200 truncate font-medium">
                                  {sfx.title || sfx.description}
                                </span>
                                <span className="text-gray-500 text-[9px] font-mono">
                                  ({sfx.durationSec.toFixed(1)}ث)
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                <span className="text-[9px] px-1 py-0.5 rounded bg-white/5 text-gray-400">
                                  CC0
                                </span>

                                {sfx.audioUrl && (
                                  <button
                                    type="button"
                                    onClick={() => toggleAudioPreview(sfx.audioUrl)}
                                    className="p-1 rounded bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                                    title="معاينة المؤثر الصوتي"
                                  >
                                    {playingAudioUrl === sfx.audioUrl ? (
                                      <Pause className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Play className="w-3 h-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Visual Asset Requirement & Status (Phase 1 & 4) */}
                    <div className="space-y-1.5 pt-1.5 border-t border-white/5">
                      <div className="flex items-center justify-between text-[10px]">
                        <div className="flex items-center gap-1.5 truncate max-w-[60%]">
                          {scene.visualAssetType === 'motion' || (scene as any).motionGraphics ? (
                            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : scene.visualAssetType === 'image' ? (
                            <ImageIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                          ) : (
                            <Video className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          )}
                          <span className="truncate text-gray-300">{scene.visualPrompt}</span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {scene.visualAssetType === 'motion' || (scene as any).motionGraphics ? (
                            <span className="text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded flex items-center gap-1 font-semibold border border-amber-500/30">
                              ⚡ موشن جرافيك ({
                                scene.motionKind === 'kinetic_title' ? 'عنوان حركي' :
                                scene.motionKind === 'saas_features' ? 'مزايا SaaS' :
                                scene.motionKind === 'stats_counter' ? 'عدّاد أرقام' :
                                scene.motionKind === 'logo_reveal' ? 'كشف الشعار' :
                                scene.motionKind === 'cta_outro' ? 'كارت الختام CTA' : 'موشن ديناميكي'
                              })
                            </span>
                          ) : scene.assetSlot.sourceType === 'user_provided' || (scene.assetSlot.sourceType as any) === 'user' ? (
                            <span className="text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded flex items-center gap-1 font-medium border border-emerald-500/20">
                              <CheckCircle2 className="w-3 h-3" />
                              أصل خاص ({scene.assetSlot.userAssetRole || 'مرفوع'})
                            </span>
                          ) : scene.assetSlot.sourceType === 'generated' ? (
                            <span className="text-purple-300 bg-purple-500/15 px-1.5 py-0.5 rounded flex items-center gap-1 font-medium border border-purple-500/30">
                              <Sparkles className="w-3 h-3 text-purple-400" />
                              توليد ذكي (FLUX.2)
                            </span>
                          ) : scene.assetSlot.status === 'unresolved' ? (
                            <span className="text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded flex items-center gap-1 border border-amber-500/20 font-medium">
                              <AlertCircle className="w-3 h-3" />
                              غير متوفر (يحتاج إسناد)
                            </span>
                          ) : scene.assetSlot.defaultAssetUrl ? (
                            <span className="text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded flex items-center gap-1 font-medium border border-sky-500/20">
                              <CheckCircle2 className="w-3 h-3" />
                              بيكساباي (Stock)
                            </span>
                          ) : (
                            <span className="text-gray-400 bg-white/5 px-1.5 py-0.5 rounded">
                              خانة للاستبدال
                            </span>
                          )}

                          {/* Motion Graphics Preview Toggle */}
                          {(scene.visualAssetType === 'motion' || (scene as any).motionGraphics) && (scene as any).motionGraphics && (
                            <button
                              type="button"
                              onClick={() => setPreviewingMotionSceneId(prev => prev === scene.sceneId ? null : scene.sceneId)}
                              className="text-[9px] px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 font-medium transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-2.5 h-2.5" />
                              <span>{previewingMotionSceneId === scene.sceneId ? 'إخفاء' : 'معاينة'}</span>
                            </button>
                          )}

                          {/* Regenerate Motion button */}
                          {(scene.visualAssetType === 'motion' || (scene as any).motionGraphics) && (
                            <button
                              type="button"
                              onClick={() => handleRegenerateMotionForScene(scene)}
                              disabled={regeneratingMotionSceneId === scene.sceneId}
                              className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="إعادة توليد مشهد الموشن جرافيك لهذا المشهد"
                            >
                              {regeneratingMotionSceneId === scene.sceneId ? (
                                <>
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  <span>توليد...</span>
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="w-2.5 h-2.5 text-amber-400" />
                                  <span>إعادة</span>
                                </>
                              )}
                            </button>
                          )}

                          {/* Direct AI Image Generation Button for Scene (if not motion) */}
                          {scene.visualAssetType !== 'motion' && !(scene as any).motionGraphics && (
                            <button
                              type="button"
                              onClick={() => handleGenerateSceneImage(scene)}
                              disabled={generatingImageSceneId === scene.sceneId}
                              className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 border border-purple-500/30 hover:text-white transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              title="توليد صورة مخصصة بالذكاء الاصطناعي لهذا المشهد عبر DeepInfra (FLUX.2)"
                            >
                              {generatingImageSceneId === scene.sceneId ? (
                                <>
                                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  <span>توليد...</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-2.5 h-2.5 text-purple-300" />
                                  <span>توليد صورة</span>
                                </>
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              if (replacingSceneId === scene.sceneId) {
                                setReplacingSceneId(null);
                              } else {
                                setReplacingSceneId(scene.sceneId);
                                setReplacingUrl(scene.assetSlot.defaultAssetUrl || '');
                              }
                            }}
                            className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white transition-colors"
                          >
                            {replacingSceneId === scene.sceneId ? 'إلغاء' : 'استبدال'}
                          </button>
                        </div>
                      </div>

                      {/* Live Motion Graphics Preview Frame in Review Card */}
                      {previewingMotionSceneId === scene.sceneId && (scene as any).motionGraphics && (
                        <div className="mt-2 rounded-xl overflow-hidden border border-amber-500/30 bg-[#070D18] p-2 space-y-1.5 animate-in fade-in duration-150">
                          <div className="flex items-center justify-between text-[10px] text-gray-400 px-1">
                            <span className="text-amber-300 font-semibold flex items-center gap-1">
                              <Sparkles className="w-3 h-3" />
                              معاينة تفاعلية حية للموشن جرافيك:
                            </span>
                            <span className="font-mono text-[9px] text-gray-500">
                              {scene.duration} ثانية @ 30fps
                            </span>
                          </div>
                          <div
                            className="w-full rounded-lg overflow-hidden border border-white/10 bg-black flex items-center justify-center mx-auto"
                            style={{
                              height: generatedPlan.aspectRatio === '9:16' ? '280px' : (generatedPlan.aspectRatio === '1:1' ? '220px' : '180px'),
                              maxWidth: generatedPlan.aspectRatio === '9:16' ? '160px' : (generatedPlan.aspectRatio === '1:1' ? '220px' : '320px')
                            }}
                          >
                            <MotionGraphicsPreviewFrame
                              document={(scene as any).motionGraphics}
                              isPlaying={true}
                              width={generatedPlan.aspectRatio === '9:16' ? 1080 : 1920}
                              height={generatedPlan.aspectRatio === '9:16' ? 1920 : 1080}
                            />
                          </div>
                        </div>
                      )}

                      {/* Inline Slot Replacement Tool */}
                      {replacingSceneId === scene.sceneId && (
                        <div className="flex gap-1.5 items-center p-2 rounded-lg bg-black/40 border border-[#00B4D8]/30">
                          <input
                            type="text"
                            value={replacingUrl}
                            onChange={(e) => setReplacingUrl(e.target.value)}
                            placeholder="رابط الصورة أو الفيديو البديل..."
                            className="flex-1 bg-[#0A121D] border border-white/10 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-[#00B4D8]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!replacingUrl.trim()) return;
                              setGeneratedPlan(prev => {
                                if (!prev) return prev;
                                return {
                                  ...prev,
                                  scenes: prev.scenes.map(s => {
                                    if (s.sceneId !== scene.sceneId) return s;
                                    return {
                                      ...s,
                                      visualAssetUrl: replacingUrl.trim(),
                                      assetSlot: {
                                        ...s.assetSlot,
                                        defaultAssetUrl: replacingUrl.trim(),
                                        sourceType: 'user_provided',
                                        status: 'resolved',
                                      },
                                    };
                                  }),
                                };
                              });
                              setReplacingSceneId(null);
                              toast.success('تم استبدال أصل المشهد بنجاح');
                            }}
                            className="px-2.5 py-1 rounded bg-[#00B4D8] hover:bg-[#00B4D8]/90 text-white text-xs font-bold shrink-0 cursor-pointer"
                          >
                            حفظ البديل
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Target Application Mode */}
            <div className="space-y-1.5 pt-2">
              <label className="text-xs font-semibold text-gray-300">
                طريقة التطبيق على المشروع
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setApplyMode('replace')}
                  className={`p-2.5 rounded-xl border text-right transition-all flex flex-col gap-0.5 ${
                    applyMode === 'replace'
                      ? 'bg-[#00B4D8]/20 border-[#00B4D8] text-white'
                      : 'bg-[#121E2E] border-white/5 text-gray-400 hover:bg-[#1A283B]'
                  }`}
                >
                  <span className="text-xs font-bold">استبدال المشروع بالكامل</span>
                  <span className="text-[10px] text-gray-400">تطبيق المسارات المرئية والصوتية</span>
                </button>
                <button
                  type="button"
                  onClick={() => setApplyMode('append')}
                  className={`p-2.5 rounded-xl border text-right transition-all flex flex-col gap-0.5 ${
                    applyMode === 'append'
                      ? 'bg-[#00B4D8]/20 border-[#00B4D8] text-white'
                      : 'bg-[#121E2E] border-white/5 text-gray-400 hover:bg-[#1A283B]'
                  }`}
                >
                  <span className="text-xs font-bold">إضافة إلى المخطط الحالي</span>
                  <span className="text-[10px] text-gray-400">إلحاق المشاهد بنهاية المسار</span>
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-2">
              <button
                onClick={handleApplyPlan}
                className="w-full py-4 rounded-xl font-bold text-sm bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-xl shadow-emerald-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>اعتماد وتطبيق الفيديو على المسار الزمني ({generatedPlan.totalDuration} ثانية)</span>
              </button>

              <button
                onClick={() => setStage('brief')}
                className="w-full py-2.5 rounded-xl text-xs text-gray-400 hover:text-white hover:bg-white/5 transition-all"
              >
                الرجوع لتعديل الطلب
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default AIDirectorPanel;
