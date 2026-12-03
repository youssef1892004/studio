import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  Film, Sparkles, Volume2, ArrowRightLeft, Scissors, Type, 
  Check, X, Loader2, Play, Pause, Music, Sliders, ShieldCheck, Clock, 
  Layers, AlertCircle, Info, RefreshCw, Search, ChevronDown, 
  ChevronUp, ExternalLink, CheckCircle2, Shield, Eye,
  Maximize2, Columns, Layout, Undo2, Image as ImageIcon, Video,
  Move, ZoomIn, ZoomOut, RotateCcw, Shuffle
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useLanguage } from '@/contexts/LanguageContext';
import { resolveTranscript } from '@/lib/project-state';
import { EditPlan, EditSuggestion, VisualPlacementMode } from '@/server/ai/editing/editing-intelligence.types';
import { RankedStockCandidate } from '@/server/ai/editing/search/stock-candidate.types';
import { SfxCandidate } from '@/server/providers/sfx/ISfxProvider';
import { SfxSearchEngine } from '@/server/ai/editing/search/SfxSearchEngine';
import { resolvePlayableMediaUrl } from '@/components/studio/preview/VideoLayerRenderer';
import { isActualMediaUrl } from '@/lib/media-streaming';

export function formatAspectRatio(ratio: number, width?: number, height?: number): string {
  if (width && height && width > 0 && height > 0) {
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    const d = gcd(width, height);
    const w = Math.round(width / d);
    const h = Math.round(height / d);
    if (w <= 16 && h <= 16) return `${w}:${h}`;
  }
  if (Math.abs(ratio - 1.778) < 0.05) return '16:9';
  if (Math.abs(ratio - 0.563) < 0.05) return '9:16';
  if (Math.abs(ratio - 1.5) < 0.05) return '3:2';
  if (Math.abs(ratio - 1.333) < 0.05) return '4:3';
  if (Math.abs(ratio - 1.0) < 0.05) return '1:1';
  return ratio.toFixed(2);
}

/**
 * Resolves the primary background video/image from videoTrackItems or project
 */
export function getMainVideoSource(videoTrackItems: any[] = [], project?: any): { url: string; isVideo: boolean } | null {
  if (videoTrackItems && videoTrackItems.length > 0) {
    const videoItem = videoTrackItems.find((i: any) => {
      if (i.motionGraphics || i.remotionScene) return false;
      const cand = i.url || i.source || i.src || i.file;
      return isActualMediaUrl(cand) || isActualMediaUrl(i.content);
    });

    if (videoItem) {
      const cand = videoItem.url || videoItem.source || videoItem.src || videoItem.file;
      const rawUrl = isActualMediaUrl(cand)
        ? cand
        : isActualMediaUrl(videoItem.content)
        ? videoItem.content
        : null;
      if (rawUrl) {
        const playable = resolvePlayableMediaUrl(rawUrl);
        if (playable) {
          return { url: playable, isVideo: videoItem.type !== 'image' };
        }
      }
    }
  }

  const projUrl = project?.video_url || project?.preview_url || project?.media_url || project?.source_url || project?.metadata?.videoUrl;
  if (projUrl && typeof projUrl === 'string' && isActualMediaUrl(projUrl)) {
    const playable = resolvePlayableMediaUrl(projUrl);
    if (playable) return { url: playable, isVideo: true };
  }

  if (project?.blocks_json?.layers && Array.isArray(project.blocks_json.layers)) {
    const layerItem = project.blocks_json.layers.find((l: any) => {
      const cand = l.url || l.content;
      return isActualMediaUrl(cand);
    });
    if (layerItem) {
      const url = layerItem.url || layerItem.content;
      if (isActualMediaUrl(url)) {
        const playable = resolvePlayableMediaUrl(url);
        if (playable) return { url: playable, isVideo: layerItem.type !== 'image' };
      }
    }
  }

  return null;
}

/**
 * Normalizes suggestion to guarantee valid evidence and placement fields
 */
export function normalizeSuggestion(sug: any, segments: any[] = []): EditSuggestion {
  const start = typeof sug.start === 'number' && !isNaN(sug.start) ? Number(sug.start) : 0;
  const duration = typeof sug.duration === 'number' && !isNaN(sug.duration) ? Number(sug.duration) : 4;
  const end = typeof sug.end === 'number' && !isNaN(sug.end) ? Number(sug.end) : Number((start + duration).toFixed(2));

  let evidence = sug.evidence;
  const hasValidEvidence = evidence && 
    typeof evidence.start === 'number' && !isNaN(evidence.start) &&
    typeof evidence.end === 'number' && !isNaN(evidence.end) &&
    typeof evidence.text === 'string' && evidence.text.trim().length > 0;

  if (!hasValidEvidence) {
    let matchedText = sug.reason || sug.intent || sug.description || '';
    if (segments && segments.length > 0) {
      const seg = segments.find((s: any) => 
        (s.start <= (start + 1.0) && s.end >= (start - 0.5)) ||
        (s.start >= start && s.start <= end)
      );
      if (seg?.text) matchedText = seg.text;
    }
    evidence = {
      start: typeof evidence?.start === 'number' && !isNaN(evidence.start) ? Number(evidence.start) : start,
      end: typeof evidence?.end === 'number' && !isNaN(evidence.end) ? Number(evidence.end) : end,
      text: (evidence?.text && evidence.text.trim().length > 0) 
        ? evidence.text 
        : (matchedText || (sug.search?.queries?.[0] ? `اقتراح متعلق بسياق: ${sug.search.queries[0]}` : 'مقطع نصي مطابق للسياق الإخراجي')),
      matchedConcept: evidence?.matchedConcept || sug.conceptId || (sug.search?.queries?.[0]) || 'مفهوم بصري',
    };
  }

  let placement = sug.placement;
  const hasValidPlacement = placement && 
    typeof placement.start === 'number' && !isNaN(placement.start) &&
    typeof placement.duration === 'number' && !isNaN(placement.duration) &&
    !!placement.mode;

  if (!hasValidPlacement) {
    placement = {
      start: typeof placement?.start === 'number' && !isNaN(placement.start) ? Number(placement.start) : start,
      duration: typeof placement?.duration === 'number' && !isNaN(placement.duration) ? Number(placement.duration) : duration,
      mode: (sug.treatmentType === 'infrastructure' ? 'full_screen' :
             sug.treatmentType === 'dashboard' ? 'picture_in_picture' :
             sug.treatmentType === 'diagram' ? 'split_screen' : 'overlay') as VisualPlacementMode,
    };
  }

  return {
    ...sug,
    start,
    duration,
    evidence,
    placement,
  };
}

interface AIDirectorPlanPanelProps {
  project?: any;
  videoTrackItems?: any[];
  onInsertAIStockClip?: (clip: any) => string | null;
  onRemoveAIClip?: (itemId: string) => void;
  onAssetsUpdated?: (newAssets: any[]) => void;
}

export default function AIDirectorPlanPanel({
  project,
  videoTrackItems = [],
  onInsertAIStockClip,
  onRemoveAIClip,
  onAssetsUpdated,
}: AIDirectorPlanPanelProps) {
  const { locale } = useLanguage();
  const isRtl = locale === 'ar';

  const [isLoading, setIsLoading] = useState(false);
  const [density, setDensity] = useState<'minimal' | 'balanced' | 'dynamic'>('balanced');
  const [plan, setPlan] = useState<EditPlan | null>(null);
  const [localStatuses, setLocalStatuses] = useState<Record<string, 'suggested' | 'accepted' | 'rejected' | 'applied'>>({});

  // Phase 2B & Phase 3 State
  const [candidatesMap, setCandidatesMap] = useState<Record<string, RankedStockCandidate[]>>({});
  const [loadingCandidates, setLoadingCandidates] = useState<Record<string, boolean>>({});
  const [expandedCandidates, setExpandedCandidates] = useState<Record<string, boolean>>({});
  const [selectedCandidateMap, setSelectedCandidateMap] = useState<Record<string, string>>({});
  const [brandNotices, setBrandNotices] = useState<Record<string, string>>({});
  
  // Phase 3: Media Type Filter ('video' | 'image')
  const [mediaTypeFilter, setMediaTypeFilter] = useState<Record<string, 'video' | 'image'>>({});

  // Audio SFX Integration State (SFXMint)
  const [sfxCandidatesMap, setSfxCandidatesMap] = useState<Record<string, SfxCandidate[]>>({});
  const [loadingSfxCandidates, setLoadingSfxCandidates] = useState<Record<string, boolean>>({});
  const [expandedSfxCandidates, setExpandedSfxCandidates] = useState<Record<string, boolean>>({});
  const [selectedSfxCandidateMap, setSelectedSfxCandidateMap] = useState<Record<string, string>>({});
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [generatingAiImageSugId, setGeneratingAiImageSugId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // Audio preview cleanup on unmount
  useEffect(() => {
    return () => {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
    };
  }, []);

  // Phase 3: Visual Placement Preview & Timeline Apply
  const [placementPreview, setPlacementPreview] = useState<{
    candidate: RankedStockCandidate;
    suggestion: EditSuggestion;
    mode: VisualPlacementMode;
  } | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [applyingSuggestionId, setApplyingSuggestionId] = useState<string | null>(null);
  const [appliedCandidateMap, setAppliedCandidateMap] = useState<Record<string, string>>({});
  const [appliedTimelineItemMap, setAppliedTimelineItemMap] = useState<Record<string, string>>({});
  const [undoSnapshots, setUndoSnapshots] = useState<Record<string, any>>({});
  const [analysisStageText, setAnalysisStageText] = useState<string>('');
  const [trimConfirmSug, setTrimConfirmSug] = useState<EditSuggestion | null>(null);

  // Phase 3: Custom Placement State (Move & Scale)
  const [customPos, setCustomPos] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [customScale, setCustomScale] = useState<number>(75);
  const [isDragging, setIsDragging] = useState(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ clientX: number; clientY: number; startX: number; startY: number } | null>(null);

  const mainVideoRef = useRef<HTMLVideoElement | null>(null);

  const handleSeekToSection = (time: number) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studio-seek-time', { detail: { time } }));
    }
  };

  // Synchronize background video to relevant scene window & prevent unbounded full-file downloads
  useEffect(() => {
    if (!placementPreview) return;
    const video = mainVideoRef.current;
    if (!video) return;

    const targetStart = typeof placementPreview.suggestion.placement?.start === 'number'
      ? placementPreview.suggestion.placement.start
      : (placementPreview.suggestion.start ?? 0);
    const targetDuration = typeof placementPreview.suggestion.placement?.duration === 'number'
      ? placementPreview.suggestion.placement.duration
      : 4.5;
    const targetEnd = targetStart + targetDuration;

    const handleLoadedMetadata = () => {
      try {
        video.currentTime = targetStart;
      } catch {}
    };

    if (video.readyState >= 1) {
      try {
        video.currentTime = targetStart;
      } catch {}
    } else {
      video.addEventListener('loadedmetadata', handleLoadedMetadata, { once: true });
    }

    // Loop exclusively within the relevant scene window
    const handleTimeUpdate = () => {
      if (video.currentTime >= targetEnd || video.currentTime < targetStart - 0.2) {
        video.currentTime = targetStart;
      }
    };

    video.addEventListener('timeupdate', handleTimeUpdate);
    return () => {
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
    };
  }, [placementPreview]);

  // Escape key listener for closing preview modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && placementPreview) {
        setPlacementPreview(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [placementPreview]);

  // Restore stored plan from localStorage if available with automatic normalization
  useEffect(() => {
    if (typeof window !== 'undefined' && project?.id) {
      try {
        const stored = localStorage.getItem(`muejam_edit_plan_${project.id}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          const resolved = resolveTranscript(project);
          if (parsed && Array.isArray(parsed.suggestions)) {
            parsed.suggestions = parsed.suggestions.map((s: any) => normalizeSuggestion(s, resolved.segments || []));
          }
          setPlan(parsed);
        }
      } catch (e) {
        console.warn('Failed to parse cached edit plan from localStorage', e);
      }
    }
  }, [project?.id]);

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (placementPreview?.mode !== 'custom') return;
    setIsDragging(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: customPos.x,
      startY: customPos.y,
    };
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const deltaX = ((e.clientX - dragStartRef.current.clientX) / rect.width) * 100;
    const deltaY = ((e.clientY - dragStartRef.current.clientY) / rect.height) * 100;
    const newX = Math.max(10, Math.min(90, dragStartRef.current.startX + deltaX));
    const newY = Math.max(10, Math.min(90, dragStartRef.current.startY + deltaY));
    setCustomPos({ x: Number(newX.toFixed(1)), y: Number(newY.toFixed(1)) });
  };

  const handleCanvasMouseUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleAnalyze = async () => {
    if (!project?.id) {
      toast.error(isRtl ? 'لم يتم العثور على المشروع' : 'Project not found');
      return;
    }

    setIsLoading(true);
    setAnalysisStageText(isRtl ? 'تحميل كامل التفريغ الصوتي وفحص الطوابع الزمنية...' : 'Loading complete transcript & validating timestamps...');
    try {
      const resolved = resolveTranscript(project, videoTrackItems);
      const transcriptText = resolved.segments && resolved.segments.length > 0
        ? resolved.segments.map((s: any) => s.text).join(' ')
        : (project.script_text || '');

      setAnalysisStageText(isRtl ? 'تحليل النوافذ السردية والمشاهد عبر كامل مدة الفيديو...' : 'Analyzing narrative scenes across full video duration...');

      const res = await fetch('/api/ai/editing/analyze-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          mode: 'suggest',
          density,
          transcriptText,
          transcriptSegments: resolved.segments,
          includeVisualEvidence: true,
          videoTrackItems,
          project,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to analyze project editing plan');
      }

      setAnalysisStageText(isRtl ? 'بناء خريطة المفاهيم الزمنية وتثبيت الأدلة...' : 'Constructing temporal concept map & grounding evidence...');

      const normalizedPlan = {
        ...data.plan,
        suggestions: data.plan.suggestions.map((s: any) => normalizeSuggestion(s, resolved.segments || []))
      };

      setPlan(normalizedPlan);
      setCandidatesMap({});
      setExpandedCandidates({});
      setSelectedCandidateMap({});
      setSfxCandidatesMap({});
      setExpandedSfxCandidates({});
      setSelectedSfxCandidateMap({});
      setBrandNotices({});
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
      setPlayingAudioId(null);

      if (typeof window !== 'undefined') {
        localStorage.setItem(`muejam_edit_plan_${project.id}`, JSON.stringify(normalizedPlan));
      }

      if (normalizedPlan.visualAnalysis?.status === 'transcript_only' || normalizedPlan.visualAnalysis?.reason?.startsWith('partial_visual_analysis:')) {
        toast(
          isRtl
            ? `تم التحليل من التفريغ فقط؛ تعذر تحليل الإطارات المرئية (${normalizedPlan.visualAnalysis.reason || 'غير متاح'})`
            : `Transcript-only analysis; visual frames were unavailable (${normalizedPlan.visualAnalysis.reason || 'unavailable'})`,
          { icon: 'ℹ️', duration: 5000 }
        );
      } else {
        toast.success(
          isRtl
            ? `تم توليد ${normalizedPlan.suggestions.length} اقتراح إخراجي بدقة`
            : `Generated ${normalizedPlan.suggestions.length} editorial suggestions`
        );
      }
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error generating plan:', err);
      toast.error(err.message || 'Error running AI Director');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAccept = (suggestionId: string) => {
    setLocalStatuses(prev => ({ ...prev, [suggestionId]: 'accepted' }));
    toast.success(
      isRtl 
        ? 'تم قبول الاقتراح (المرحلة 1: ذكاء إخراجي — التطبيق التلقائي في المرحلة 2)' 
        : 'Suggestion accepted (Phase 1 Intelligence — Auto-apply arrives in Phase 2)',
      { duration: 3000 }
    );
  };

  const handleReject = (suggestionId: string) => {
    setLocalStatuses(prev => ({ ...prev, [suggestionId]: 'rejected' }));
    toast(
      isRtl ? 'تم رفض الاقتراح وتحديث تفضيلات التحرير' : 'Suggestion dismissed',
      { icon: '✕' }
    );
  };

  const handleFetchCandidates = async (sug: EditSuggestion, forcedMediaType?: 'video' | 'image') => {
    const targetMediaType = forcedMediaType || mediaTypeFilter[sug.id] || (sug.search?.mediaType === 'image' ? 'image' : 'video');
    if (forcedMediaType) {
      setMediaTypeFilter(prev => ({ ...prev, [sug.id]: forcedMediaType }));
    }

    setLoadingCandidates(prev => ({ ...prev, [sug.id]: true }));
    try {
      const orientation = project?.metadata?.aspectRatio === '9:16' ? 'vertical' : 'horizontal';
      const targetAspectRatio = project?.metadata?.aspectRatio || '16:9';

      const res = await fetch('/api/ai/editing/search-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suggestionId: sug.id,
          query: {
            queries: sug.search?.queries || [sug.intent],
            mediaType: targetMediaType,
            orientation,
          },
          targetDuration: sug.suggestedDuration || sug.duration || 4.5,
          intent: sug.intent,
          visualTreatment: sug.visualTreatment,
          targetAspectRatio,
          previouslyUsedAssetIds: Object.values(selectedCandidateMap),
          maxCandidates: 6,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to search stock media candidates');
      }

      if (data.isBrandAsset) {
        setBrandNotices(prev => ({ ...prev, [sug.id]: data.brandAssetNotice }));
      } else {
        const candidates = data.rankedAssets || data.candidates || [];
        setCandidatesMap(prev => ({ ...prev, [sug.id]: candidates }));
        if (candidates.length > 0) {
          setSelectedCandidateMap(prev => ({ ...prev, [sug.id]: candidates[0].item.id }));
        }
      }
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error finding stock candidates:', err);
      toast.error(err.message || 'Error finding stock candidates');
    } finally {
      setLoadingCandidates(prev => ({ ...prev, [sug.id]: false }));
    }
  };

  const handleToggleCandidates = async (sug: EditSuggestion) => {
    const isCurrentlyExpanded = expandedCandidates[sug.id];
    if (isCurrentlyExpanded) {
      setExpandedCandidates(prev => ({ ...prev, [sug.id]: false }));
      return;
    }

    setExpandedCandidates(prev => ({ ...prev, [sug.id]: true }));

    // If already fetched for current filter, don't re-fetch
    if (candidatesMap[sug.id] || brandNotices[sug.id]) {
      return;
    }

    await handleFetchCandidates(sug);
  };

  /**
   * Sound Effects (SFXMint) Handlers
   */
  const handleFetchSfxCandidates = async (sug: EditSuggestion) => {
    setLoadingSfxCandidates(prev => ({ ...prev, [sug.id]: true }));
    try {
      const res = await fetch('/api/ai/editing/search-sfx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suggestion: sug,
          previouslyUsedAssetIds: Object.values(selectedSfxCandidateMap),
          maxCandidates: 6,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to search SFX candidates');
      }

      if (data.isBrandAsset) {
        setBrandNotices(prev => ({ ...prev, [sug.id]: data.brandAssetNotice }));
      } else {
        const candidates = data.candidates || [];
        setSfxCandidatesMap(prev => ({ ...prev, [sug.id]: candidates }));
        if (candidates.length > 0) {
          setSelectedSfxCandidateMap(prev => ({ ...prev, [sug.id]: candidates[0].id }));
        }
      }
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error finding SFX candidates:', err);
      toast.error(err.message || 'Error finding SFX candidates');
    } finally {
      setLoadingSfxCandidates(prev => ({ ...prev, [sug.id]: false }));
    }
  };

  const handleToggleSfxCandidates = async (sug: EditSuggestion) => {
    const isCurrentlyExpanded = expandedSfxCandidates[sug.id];
    if (isCurrentlyExpanded) {
      setExpandedSfxCandidates(prev => ({ ...prev, [sug.id]: false }));
      if (playingAudioId) {
        if (audioPlayerRef.current) {
          audioPlayerRef.current.pause();
        }
        setPlayingAudioId(null);
      }
      return;
    }

    setExpandedSfxCandidates(prev => ({ ...prev, [sug.id]: true }));

    if (sfxCandidatesMap[sug.id] || brandNotices[sug.id]) {
      return;
    }

    await handleFetchSfxCandidates(sug);
  };

  const handleGenerateAiImageForSuggestion = async (sug: EditSuggestion) => {
    if (!project?.id) {
      toast.error(isRtl ? 'مشروع غير محدد' : 'No active project');
      return;
    }

    const promptText = sug.search?.queries?.[0] || sug.reason || sug.intent || 'Cinematic visual scene';
    setGeneratingAiImageSugId(sug.id);
    const toastId = toast.loading(isRtl ? 'جاري توليد صورة عبر DeepInfra (FLUX.2 Klein 4B)...' : 'Generating image via DeepInfra (FLUX.2)...');

    try {
      const res = await fetch('/api/ai/editing/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          prompt: promptText,
          aspectRatio: '16:9',
          style: 'photorealistic',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to generate image');
      }

      toast.success(isRtl ? 'تم توليد الصورة وحفظها بنجاح!' : 'AI Image generated and saved successfully!', { id: toastId });

      const aiCandidate: RankedStockCandidate = {
        item: {
          id: data.assetId || `ai_img_${Date.now()}`,
          provider: 'deepinfra' as any,
          providerAssetId: data.key || `flux2_${Date.now()}`,
          mediaType: 'image',
          title: `AI Generated: ${promptText.slice(0, 35)}...`,
          previewUrl: data.url,
          downloadUrl: data.url,
          thumbnailUrl: data.url,
          sourcePageUrl: 'https://deepinfra.com/models/black-forest-labs/FLUX-2-klein-4b',
          width: data.width || 1344,
          height: data.height || 768,
          duration: 0,
          aspectRatio: (data.width && data.height) ? data.width / data.height : 1.778,
          tags: ['ai_generated', 'flux2', 'deepinfra'],
        },
        score: 99,
        compositeRatio: 0.99,
        rank: 1,
        matchReasons: ['AI Generated via FLUX.2 Klein 4B ($0.014)', 'Directly aligned with script intent'],
        aspectRatioMatch: true,
        durationFitScore: 100,
        semanticScore: 99,
        treatmentScore: 95,
        qualityScore: 99,
        noveltyScore: 100,
      };

      setCandidatesMap(prev => ({
        ...prev,
        [sug.id]: [aiCandidate, ...(prev[sug.id] || [])],
      }));
      setExpandedCandidates(prev => ({ ...prev, [sug.id]: true }));

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('project-assets-updated', {
          detail: { projectId: project.id, assetId: data.assetId, url: data.url }
        }));
      }
      if (onAssetsUpdated && data.url) {
        onAssetsUpdated([data.url]);
      }
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Generate AI image error:', err);
      toast.error(err.message || 'Failed to generate AI image', { id: toastId });
    } finally {
      setGeneratingAiImageSugId(null);
    }
  };

  const handleToggleAudioPlay = (candidate: SfxCandidate) => {
    if (playingAudioId === candidate.id) {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
      setPlayingAudioId(null);
    } else {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
      const rawUrl = candidate.previewUrl || candidate.downloadUrl;
      const audioUrl = rawUrl.startsWith('http') && typeof window !== 'undefined' && !rawUrl.startsWith(window.location.origin)
        ? `/api/ai/editing/preview-sfx?url=${encodeURIComponent(rawUrl)}`
        : rawUrl;
      const audio = new Audio(audioUrl);
      audio.crossOrigin = 'anonymous';
      audio.volume = 0.5;
      audioPlayerRef.current = audio;
      setPlayingAudioId(candidate.id);
      audio.play().catch((e) => {
        console.warn('Audio preview playback blocked or failed', e);
        setPlayingAudioId(null);
      });
      audio.onended = () => {
        setPlayingAudioId(null);
      };
      audio.onerror = () => {
        toast.error(isRtl ? 'تعذر تشغيل المعاينة الصوتية' : 'Could not play audio preview');
        setPlayingAudioId(null);
      };
    }
  };

  const handleApplySfxSuggestion = async (sug: EditSuggestion, candidate: SfxCandidate) => {
    if (!project?.id) {
      toast.error(isRtl ? 'مشروع غير محدد' : 'No active project');
      return;
    }

    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      setPlayingAudioId(null);
    }

    const resolvedSug = normalizeSuggestion(sug);
    setIsApplying(true);
    setApplyingSuggestionId(resolvedSug.id);

    try {
      // 1. Download from SFXMint, validate, upload to Wasabi & register in Voice_Studio_Asset
      const importRes = await fetch('/api/ai/editing/import-sfx-asset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          candidate,
        }),
      });

      const importData = await importRes.json();
      if (!importRes.ok || !importData.success) {
        throw new Error(importData.error || 'Failed to save sound effect to assets');
      }

      const finalAssetUrl = importData.url;
      const dbAssetId = importData.assetId || null;

      // 2. Refresh UI Assets panel
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('project-assets-updated', {
          detail: { projectId: project.id, assetId: dbAssetId, url: finalAssetUrl }
        }));
      }
      if (onAssetsUpdated && finalAssetUrl) {
        onAssetsUpdated([finalAssetUrl]);
      }

      // 3. Insert into Frontend Timeline
      const start = typeof resolvedSug.placement?.start === 'number'
        ? resolvedSug.placement.start
        : (resolvedSug.start || 0);
      const duration = candidate.duration || resolvedSug.placement?.duration || resolvedSug.duration || 2.5;

      let insertedTimelineItemId: string | null = null;
      if (onInsertAIStockClip) {
        insertedTimelineItemId = onInsertAIStockClip({
          url: finalAssetUrl,
          mediaType: 'audio',
          start,
          duration,
          name: candidate.title,
          assetId: dbAssetId,
          volume: 0.25,
          meta: {
            suggestionId: resolvedSug.id,
            provider: candidate.provider,
            providerAssetId: candidate.providerAssetId,
            license: candidate.license,
            format: candidate.format,
          },
        });
      }

      if (insertedTimelineItemId) {
        setAppliedTimelineItemMap(prev => ({ ...prev, [resolvedSug.id]: insertedTimelineItemId! }));
      }

      // 4. Record Transactional Execution in project blocks via apply-suggestion
      const updatedCandidate: SfxCandidate = {
        ...candidate,
        downloadUrl: finalAssetUrl,
        previewUrl: finalAssetUrl,
      };

      const payload: any = {
        projectId: project.id,
        suggestion: resolvedSug,
        candidate: updatedCandidate,
        project,
        existingItems: videoTrackItems,
      };

      const res = await fetch('/api/ai/editing/apply-suggestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to apply SFX to timeline');
      }

      if (data.snapshot) {
        setUndoSnapshots(prev => ({ ...prev, [resolvedSug.id]: data.snapshot }));
      }

      setAppliedCandidateMap(prev => ({ ...prev, [resolvedSug.id]: candidate.id }));
      setLocalStatuses(prev => ({ ...prev, [resolvedSug.id]: 'applied' }));

      if (data.updatedProject?.blocks_json && project) {
        project.blocks_json = data.updatedProject.blocks_json;
      }

      toast.success(
        (t) => (
          <div className="flex items-center justify-between gap-3 min-w-[260px]">
            <span>{isRtl ? 'تم حفظ المؤثر الصوتي وإضافته للتايم لاين بنجاح!' : 'SFX saved to Assets & added to Timeline!'}</span>
            <button
              onClick={() => {
                toast.dismiss(t.id);
                handleUndoSuggestion(resolvedSug.id);
              }}
              className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white font-bold text-[10px] flex items-center gap-1 transition-colors"
            >
              <Undo2 className="w-3 h-3" />
              {isRtl ? 'تراجع' : 'Undo'}
            </button>
          </div>
        ),
        { duration: 6000 }
      );
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error applying SFX suggestion:', err);
      toast.error(err.message || 'Error applying SFX suggestion');
    } finally {
      setIsApplying(false);
      setApplyingSuggestionId(null);
    }
  };

  /**
   * Phase 3: Open Placement Preview Modal
   */
  const handleOpenPlacementPreview = (sug: EditSuggestion, candidate: RankedStockCandidate) => {
    const resolved = resolveTranscript(project);
    const normalized = normalizeSuggestion(sug, resolved.segments || []);
    const defaultMode: VisualPlacementMode = normalized.placement?.mode || 'full_screen';
    setPlacementPreview({
      candidate,
      suggestion: normalized,
      mode: defaultMode,
    });
    if (defaultMode === 'picture_in_picture') {
      setCustomPos({ x: 75, y: 70 });
      setCustomScale(35);
    } else {
      setCustomPos({ x: 50, y: 50 });
      setCustomScale(75);
    }
  };

  const handleApplyTransitionSuggestion = async (sug: EditSuggestion) => {
    if (!project?.id) {
      toast.error(isRtl ? 'مشروع غير محدد' : 'No active project');
      return;
    }

    try {
      const res = await fetch('/api/ai/editing/apply-suggestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          suggestion: sug,
          project,
          existingItems: videoTrackItems,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to apply transition');
      }

      setLocalStatuses(prev => ({ ...prev, [sug.id]: 'applied' }));
      toast.success(
        isRtl
          ? `تم تطبيق الانتقال (${sug.transitionPreset?.name || 'Cross Dissolve'}) بنجاح`
          : `Transition (${sug.transitionPreset?.name || 'Cross Dissolve'}) applied successfully!`
      );
    } catch (err: any) {
      toast.error(err.message || 'Failed to apply transition');
    }
  };

  /**
   * Phase 3: Transactional Timeline Apply Handler
   * Flow:
   * 1. Downloads Pixabay asset, uploads to Wasabi S3 & registers in Hasura Voice_Studio_Asset
   * 2. Triggers instant UI Assets panel refresh (CustomEvent 'project-assets-updated' + onAssetsUpdated)
   * 3. Inserts into frontend Timeline at the exact AI suggested time & non-colliding layer
   * 4. Persists into project.blocks_json with full transactional undo snapshot support
   */
  const handleApplySuggestion = async (
    sug: EditSuggestion, 
    candidate: RankedStockCandidate, 
    mode: VisualPlacementMode,
    customOptions?: { pos?: { x: number; y: number }; scale?: number }
  ) => {
    if (!project?.id) {
      toast.error(isRtl ? 'مشروع غير محدد' : 'No active project');
      return;
    }

    const resolvedSug = normalizeSuggestion(sug);
    setIsApplying(true);
    setApplyingSuggestionId(resolvedSug.id);

    try {
      let finalAssetUrl = candidate.item.downloadUrl || candidate.item.previewUrl || '';
      let dbAssetId: string | null = null;

      // 1. Step 1: Save stock media to Wasabi S3 and register in Hasura Voice_Studio_Asset
      const isStockSource = finalAssetUrl && !finalAssetUrl.includes('wasabisys.com');
      if (isStockSource) {
        const importRes = await fetch('/api/ai/editing/import-stock-asset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: project.id,
            candidate,
          }),
        });

        const importData = await importRes.json();
        if (!importRes.ok || !importData.success) {
          throw new Error(importData.error || 'Failed to save stock media to Hasura');
        }

        finalAssetUrl = importData.url;
        dbAssetId = importData.assetId || null;

        // 2. Step 2: Refresh UI Assets panel immediately
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('project-assets-updated', {
            detail: { projectId: project.id, assetId: dbAssetId, url: finalAssetUrl }
          }));
        }
        if (onAssetsUpdated && finalAssetUrl) {
          onAssetsUpdated([finalAssetUrl]);
        }
      }

      // 3. Step 3: Insert into the Frontend Timeline with exact AI suggested timing & layer
      const start = typeof resolvedSug.placement?.start === 'number' ? resolvedSug.placement.start : (resolvedSug.start || 0);
      const duration = typeof resolvedSug.placement?.duration === 'number' ? resolvedSug.placement.duration : (resolvedSug.duration || 4.5);
      const finalMode: VisualPlacementMode = mode || resolvedSug.placement?.mode || 'full_screen';

      let transform: any = { x: 50, y: 50, scale: 1, rotation: 0, width: candidate.item.width || 1920, height: candidate.item.height || 1080 };
      if (finalMode === 'picture_in_picture') {
        const px = customOptions?.pos?.x ?? (resolvedSug.placement?.position?.x !== undefined ? resolvedSug.placement.position.x * 100 : 75);
        const py = customOptions?.pos?.y ?? (resolvedSug.placement?.position?.y !== undefined ? resolvedSug.placement.position.y * 100 : 70);
        const s = (customOptions?.scale ?? 35) / 100;
        transform = { x: px, y: py, scale: s, rotation: 0, width: candidate.item.width || 1920, height: candidate.item.height || 1080 };
      } else if (finalMode === 'split_screen') {
        transform = { x: 75, y: 50, scale: 0.5, rotation: 0, width: (candidate.item.width || 1920) / 2, height: candidate.item.height || 1080 };
      } else if (finalMode === 'overlay') {
        transform = { x: 50, y: 50, scale: 0.8, rotation: 0, width: candidate.item.width || 1920, height: candidate.item.height || 1080 };
      } else if (finalMode === 'custom') {
        const cx = customOptions?.pos?.x ?? 50;
        const cy = customOptions?.pos?.y ?? 50;
        const cs = (customOptions?.scale ?? 75) / 100;
        transform = { x: cx, y: cy, scale: cs, rotation: 0, width: candidate.item.width || 1920, height: candidate.item.height || 1080 };
      }

      const fit = (finalMode === 'picture_in_picture' || finalMode === 'overlay') ? 'contain' : 'cover';

      let insertedTimelineItemId: string | null = null;
      if (onInsertAIStockClip) {
        insertedTimelineItemId = onInsertAIStockClip({
          url: finalAssetUrl,
          mediaType: candidate.item.mediaType === 'image' ? 'image' : 'video',
          start,
          duration,
          name: candidate.item.title,
          transform,
          fit,
          sourceDuration: candidate.item.duration,
          assetId: dbAssetId,
          meta: {
            suggestionId: resolvedSug.id,
            provider: candidate.item.provider,
            providerAssetId: candidate.item.providerAssetId,
            placementMode: finalMode,
          },
        });
      }

      if (insertedTimelineItemId) {
        setAppliedTimelineItemMap(prev => ({ ...prev, [resolvedSug.id]: insertedTimelineItemId! }));
      }

      // 4. Step 4: Record Transactional Execution & Undo Snapshot in Project Blocks
      const updatedCandidate: RankedStockCandidate = {
        ...candidate,
        item: {
          ...candidate.item,
          downloadUrl: finalAssetUrl,
          previewUrl: finalAssetUrl,
        },
      };

      const payload: any = {
        projectId: project.id,
        suggestion: resolvedSug,
        candidate: updatedCandidate,
        placementMode: finalMode,
        project,
        existingItems: videoTrackItems,
      };

      if (finalMode === 'custom' && customOptions?.pos) {
        payload.customTransform = {
          x: customOptions.pos.x,
          y: customOptions.pos.y,
          scale: (customOptions.scale || 75) / 100,
          rotation: 0,
        };
        payload.position = {
          x: customOptions.pos.x / 100,
          y: customOptions.pos.y / 100,
        };
        payload.size = {
          scale: (customOptions.scale || 75) / 100,
        };
      }

      const res = await fetch('/api/ai/editing/apply-suggestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to apply suggestion to timeline');
      }

      // Record snapshot for undo
      if (data.snapshot) {
        setUndoSnapshots(prev => ({ ...prev, [resolvedSug.id]: data.snapshot }));
      }

      // Mark applied
      setAppliedCandidateMap(prev => ({ ...prev, [resolvedSug.id]: candidate.item.id }));
      setLocalStatuses(prev => ({ ...prev, [resolvedSug.id]: 'applied' }));

      // Update project blocks state in memory
      if (data.updatedProject?.blocks_json && project) {
        project.blocks_json = data.updatedProject.blocks_json;
      }

      setPlacementPreview(null);

      toast.success(
        (t) => (
          <div className="flex items-center justify-between gap-3 min-w-[260px]">
            <span>{isRtl ? 'تم حفظ الأصل وإضافته للتايم لاين بنجاح!' : 'Saved to Assets & added to Timeline!'}</span>
            <button
              onClick={() => {
                toast.dismiss(t.id);
                handleUndoSuggestion(resolvedSug.id);
              }}
              className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white font-bold text-[10px] flex items-center gap-1 transition-colors"
            >
              <Undo2 className="w-3 h-3" />
              {isRtl ? 'تراجع' : 'Undo'}
            </button>
          </div>
        ),
        { duration: 6000 }
      );
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error applying suggestion:', err);
      toast.error(err.message || 'Error applying suggestion');
    } finally {
      setIsApplying(false);
      setApplyingSuggestionId(null);
    }
  };

  /**
   * Phase 3: Rollback / Undo Handler
   */
  const handleUndoSuggestion = async (sugId: string) => {
    // 1. Remove from frontend timeline if present
    const timelineItemId = appliedTimelineItemMap[sugId];
    if (timelineItemId && onRemoveAIClip) {
      onRemoveAIClip(timelineItemId);
    }

    const snapshot = undoSnapshots[sugId];
    if (!snapshot || !project) {
      setAppliedCandidateMap(prev => {
        const next = { ...prev };
        delete next[sugId];
        return next;
      });
      setLocalStatuses(prev => ({ ...prev, [sugId]: 'suggested' }));
      toast.success(isRtl ? 'تمت إزالة اللقطة من التايم لاين' : 'Removed from timeline', { icon: '↩️' });
      return;
    }

    try {
      const res = await fetch('/api/ai/editing/undo-suggestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project,
          snapshot,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to roll back suggestion');
      }

      if (data.updatedProject?.blocks_json) {
        project.blocks_json = data.updatedProject.blocks_json;
      }

      setAppliedCandidateMap(prev => {
        const next = { ...prev };
        delete next[sugId];
        return next;
      });
      setAppliedTimelineItemMap(prev => {
        const next = { ...prev };
        delete next[sugId];
        return next;
      });

      setLocalStatuses(prev => ({ ...prev, [sugId]: 'suggested' }));
      toast.success(isRtl ? 'تم التراجع عن التعديل واستعادة حالة التايم لاين' : 'Rollback successful: timeline restored', { icon: '↩️' });
    } catch (err: any) {
      console.error('[AIDirectorPlanPanel] Error rolling back:', err);
      toast.error(err.message || 'Error rolling back');
    }
  };

  const getSuggestionBadge = (type: EditSuggestion['type']) => {
    switch (type) {
      case 'visual_broll':
        return {
          icon: Film,
          label: isRtl ? 'لقطة B-Roll' : 'B-Roll',
          color: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
        };
      case 'sound_effect':
        return {
          icon: Volume2,
          label: isRtl ? 'مؤثر صوتي' : 'SFX',
          color: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
        };
      case 'transition':
        return {
          icon: ArrowRightLeft,
          label: isRtl ? 'انتقال مشهد' : 'Transition',
          color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        };
      case 'pacing_cut':
        return {
          icon: Scissors,
          label: isRtl ? 'قص صمت' : 'Pacing Cut',
          color: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        };
      case 'text_emphasis':
        return {
          icon: Type,
          label: isRtl ? 'نص بارز' : 'Text Hook',
          color: 'bg-pink-500/15 text-pink-400 border-pink-500/30',
        };
      default:
        return {
          icon: Sparkles,
          label: isRtl ? 'تحسين' : 'Edit',
          color: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
        };
    }
  };

  return (
    <div className="h-full flex flex-col bg-studio-bg overflow-y-auto custom-scrollbar p-3 gap-3 text-studio-text select-none">
      {/* Top Banner & Control Bar */}
      <div className="bg-studio-panel border border-studio-border rounded-xl p-3 flex flex-col gap-2.5 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#00A6FB]/15 border border-[#00A6FB]/30 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-[#00A6FB]" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-studio-text flex items-center gap-1.5">
                {isRtl ? 'المخرج الذكي (Phase 1 & 2)' : 'AI Director (Phase 1 & 2)'}
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium">
                  {isRtl ? 'ستوك ذكي' : 'Stock Intelligence'}
                </span>
              </h3>
            </div>
          </div>

          {/* Density Selector */}
          <div className="flex items-center gap-1 bg-studio-bg p-0.5 rounded-lg border border-studio-border text-[10px]">
            {(['minimal', 'balanced', 'dynamic'] as const).map(d => (
              <button
                key={d}
                onClick={() => setDensity(d)}
                className={`px-2 py-1 rounded transition-colors capitalize ${
                  density === d
                    ? 'bg-[#00A6FB] text-white font-bold shadow-xs'
                    : 'text-studio-text-muted hover:text-studio-text'
                }`}
              >
                {d === 'minimal' ? (isRtl ? 'متحفظ' : 'Minimal') :
                 d === 'balanced' ? (isRtl ? 'متوازن' : 'Balanced') :
                 (isRtl ? 'نشط' : 'Dynamic')}
              </button>
            ))}
          </div>
        </div>

        {/* Action Button */}
        <button
          onClick={handleAnalyze}
          disabled={isLoading}
          className="w-full py-2 bg-[#00A6FB] hover:bg-[#0090DA] text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-2 shadow-xs disabled:opacity-50"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{analysisStageText || (isRtl ? 'جاري فحص السرد واللقطات عبر كامل الفيديو...' : 'Analyzing full-video narrative & footage...')}</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isRtl ? 'توليد خطة إخراجية ذكية (كامل الفيديو)' : 'Generate AI Editing Plan (Full Video)'}</span>
            </>
          )}
        </button>
      </div>

      {/* Plan Output Content */}
      {plan ? (
        <div className="flex flex-col gap-2.5">
          {/* Summary Metric Ribbon */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-studio-panel border border-studio-border rounded-lg p-2 flex flex-col items-center">
              <span className="text-[10px] text-studio-text-muted">{isRtl ? 'إجمالي الاقتراحات' : 'Total Edits'}</span>
              <span className="text-base font-extrabold text-studio-text mt-0.5">{plan.summary.totalSuggestions}</span>
            </div>
            <div className="bg-studio-panel border border-studio-border rounded-lg p-2 flex flex-col items-center">
              <span className="text-[10px] text-cyan-400">{isRtl ? 'لقطات B-Roll' : 'B-Roll Shots'}</span>
              <span className="text-base font-extrabold text-cyan-400 mt-0.5">{plan.summary.brollCount}</span>
            </div>
            <div className="bg-studio-panel border border-studio-border rounded-lg p-2 flex flex-col items-center">
              <span className="text-[10px] text-emerald-400">{isRtl ? 'تغطية مرئية' : 'Coverage'}</span>
              <span className="text-base font-extrabold text-emerald-400 mt-0.5">{Math.round((plan.summary.estimatedCoverage ?? 0.65) * 100)}%</span>
            </div>
          </div>

          {/* Full-Video Coverage Diagnostics Banner */}
          {plan.coverageReport && (
            <div className="bg-studio-panel border border-studio-border rounded-xl p-3 flex flex-col gap-2 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-studio-text flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  {isRtl ? 'تقرير شمولية التحرير (Full-Video Coverage)' : 'Full-Video Analysis Coverage'}
                </span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  plan.coverageReport.completenessStatus === 'complete'
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                }`}>
                  {plan.coverageReport.completenessStatus === 'complete' 
                    ? (isRtl ? '✓ مكتمل 100%' : '100% Complete') 
                    : (isRtl ? 'تحليل جزئي' : 'Partial Analysis')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-studio-text-muted pt-1 border-t border-studio-border/50">
                <div>
                  <span className="text-studio-text font-semibold">{isRtl ? 'نطاق الفيديو:' : 'Video Range:'}</span>{' '}
                  0.0s → {plan.coverageReport.videoDuration}s
                </div>
                <div>
                  <span className="text-studio-text font-semibold">{isRtl ? 'مقاطع التفريغ:' : 'Segments:'}</span>{' '}
                  {plan.coverageReport.segmentsProcessed} / {plan.coverageReport.transcriptSegmentCount}
                </div>
                <div>
                  <span className="text-studio-text font-semibold">{isRtl ? 'نوافذ التحليل:' : 'Windows:'}</span>{' '}
                  {plan.coverageReport.analysisWindowsProcessed} / {plan.coverageReport.analysisWindowsCount}
                </div>
                <div>
                  <span className="text-studio-text font-semibold">{isRtl ? 'مدة الكلام:' : 'Speech Duration:'}</span>{' '}
                  {plan.coverageReport.speechDuration}s ({Math.round((plan.coverageReport.speechDuration / Math.max(1, plan.coverageReport.videoDuration)) * 100)}%)
                </div>
              </div>

              {(plan.summary.unverifiedGapsCount ?? 0) > 0 && (
                <div className="mt-1 p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-300 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    {isRtl 
                      ? `تم رصد ${plan.summary.unverifiedGapsCount} فواصل زمنية غير مؤكدة بدون كلمات منطوقة تتطلب مراجعة المستخدم قبل أي إجراء قص للحفاظ على عروض الشاشة التوضيحية.`
                      : `Detected ${plan.summary.unverifiedGapsCount} unverified speech gaps requiring review before trimming to protect screen demos.`}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* List of Suggestions */}
          {plan.suggestions.length === 0 ? (
            <div className="bg-studio-panel border border-studio-border rounded-xl p-4 text-center text-xs text-studio-text-muted">
              {isRtl ? 'المشروع الحالي في حالة إخراجية مثالية.' : 'Current project already exhibits balanced editing pacing.'}
            </div>
          ) : (
            plan.suggestions.map((sug) => {
              const badge = getSuggestionBadge(sug.type);
              const BadgeIcon = badge.icon;
              const currentStatus = localStatuses[sug.id] || sug.status;

              return (
                <div
                  key={sug.id}
                  className={`bg-studio-panel border rounded-xl p-3 flex flex-col gap-2.5 transition-all ${
                    currentStatus === 'rejected' 
                      ? 'opacity-40 border-studio-border' 
                      : currentStatus === 'accepted'
                      ? 'border-emerald-500/40 bg-emerald-500/[0.03]'
                      : 'border-studio-border hover:border-studio-border-hover'
                  }`}
                >
                  {/* Card Header: Type Badge, Timing Pill, Priority */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.color}`}>
                        <BadgeIcon className="w-3 h-3" />
                        {badge.label}
                      </span>
                      <span className="text-[10px] font-mono text-studio-text-muted bg-studio-bg px-1.5 py-0.5 rounded border border-studio-border flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" />
                        {sug.start.toFixed(1)}s (+{sug.duration.toFixed(1)}s)
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-medium text-studio-text-muted">
                        {Math.round(sug.confidence * 100)}%
                      </span>
                      {sug.priority === 'critical' && (
                        <span className="text-[9px] px-1 py-0.2 rounded bg-red-500/15 text-red-400 font-bold border border-red-500/30">
                          {isRtl ? 'حرج' : 'P0'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Intent & Reason Presentation */}
                  <div>
                    {sug.type === 'visual_broll' ? (
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] font-bold text-[#00A6FB] uppercase tracking-wider">
                          {isRtl ? 'لقطة B-roll:' : 'B-roll:'}
                        </span>
                        <h4 className="text-xs font-bold text-studio-text leading-snug">
                          {sug.intent}
                        </h4>
                      </div>
                    ) : (
                      <h4 className="text-xs font-bold text-studio-text leading-snug">
                        {sug.intent}
                      </h4>
                    )}
                    <p className="text-[11px] text-studio-text-muted leading-relaxed mt-1">
                      {sug.reason}
                    </p>
                  </div>

                  {/* Special Safe Gap Review Action Card */}
                  {sug.type === 'pacing_cut' && (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-col gap-2 mt-0.5">
                      <div className="flex items-center justify-between text-[11px] text-amber-300">
                        <span className="font-semibold flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                          {isRtl ? 'إجراءات مراجعة الفاصل الزمني بأمان' : 'Safe Gap Review Actions'}
                        </span>
                        <span className="text-[10px] font-mono text-amber-400/80">
                          {sug.start.toFixed(1)}s → {(sug.start + sug.duration).toFixed(1)}s ({sug.duration.toFixed(1)}s)
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-500/20">
                        <button
                          type="button"
                          onClick={() => handleSeekToSection(sug.start)}
                          className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 flex items-center gap-1 transition-all"
                        >
                          <Play className="w-3 h-3 text-amber-400" />
                          {isRtl ? 'معاينة المقطع' : 'Preview Section'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLocalStatuses(prev => ({ ...prev, [sug.id]: 'accepted' }));
                            toast.success(isRtl ? 'تم اعتماد المقطع كعرض توضيحي مقصود وإبقاؤه' : 'Marked as intentional demo and kept');
                          }}
                          className="px-2.5 py-1 text-[10px] font-medium rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 flex items-center gap-1 transition-all"
                        >
                          <Check className="w-3 h-3 text-emerald-400" />
                          {isRtl ? 'إبقاء كعرض توضيحي' : 'Keep Section'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setTrimConfirmSug(sug)}
                          className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/40 flex items-center gap-1 transition-all ml-auto"
                        >
                          <Scissors className="w-3 h-3 text-red-400" />
                          {isRtl ? 'قص بعد المراجعة...' : 'Trim After Review...'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Search Concepts Tags */}
                  {sug.search?.queries && sug.search.queries.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {sug.search.queries.map((q, qIdx) => (
                        <span
                          key={qIdx}
                          className="text-[9px] px-1.5 py-0.5 rounded bg-studio-bg border border-studio-border text-studio-text-muted"
                        >
                          #{q}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Phase 3: Evidence Grounding & Safe Placement Window Card */}
                  {(() => {
                    const evStart = typeof sug.evidence?.start === 'number' && !isNaN(sug.evidence.start) ? sug.evidence.start : (sug.start ?? 0);
                    const evEnd = typeof sug.evidence?.end === 'number' && !isNaN(sug.evidence?.end) ? sug.evidence.end : ((sug.start ?? 0) + (sug.duration ?? 4));
                    const evText = sug.evidence?.text || sug.reason || sug.intent || (sug.search?.queries?.[0] ? `اقتراح متعلق بسياق: ${sug.search.queries[0]}` : 'مقطع نصي مطابق للسياق الإخراجي');
                    const evConcept = sug.evidence?.matchedConcept || sug.conceptId || (sug.search?.queries?.[0]) || 'مفهوم بصري';
                    const plStart = typeof sug.placement?.start === 'number' && !isNaN(sug.placement.start) ? sug.placement.start : (sug.start ?? 0);
                    const plDuration = typeof sug.placement?.duration === 'number' && !isNaN(sug.placement.duration) ? sug.placement.duration : (sug.duration ?? 4);
                    const plMode = sug.placement?.mode || 'overlay';

                    return (
                      <div className="p-2.5 rounded-lg bg-studio-bg/95 border border-[#00A6FB]/25 text-[11px] flex flex-col gap-1.5 shadow-sm">
                        <div className="flex items-center justify-between text-studio-text-muted text-[10px] font-mono">
                          <span className="flex items-center gap-1 text-[#00A6FB] font-semibold bg-[#00A6FB]/10 px-2 py-0.5 rounded border border-[#00A6FB]/20">
                            <Sparkles className="w-3 h-3 text-[#00A6FB]" />
                            {isRtl ? 'دليل النص التأسيسي' : 'Transcript Evidence'}: {evStart.toFixed(1)}s - {evEnd.toFixed(1)}s
                          </span>
                          <span className="text-emerald-400 font-semibold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                            {isRtl ? 'نافذة التموضع' : 'Placement Window'}: {plStart.toFixed(1)}s ({plDuration.toFixed(1)}s)
                          </span>
                        </div>
                        <div className="text-studio-text font-medium italic border-r-2 border-[#00A6FB] pr-2 my-0.5 text-[11px] leading-relaxed">
                          "{evText}"
                        </div>
                        <div className="text-[10px] text-studio-text-muted flex items-center justify-between pt-1 border-t border-studio-border/50">
                          <span>{isRtl ? 'المفهوم المطابق' : 'Concept'}: <strong className="text-studio-text font-semibold">{evConcept}</strong></span>
                          <span className="px-1.5 py-0.5 rounded bg-studio-panel border border-studio-border text-[9px] font-mono uppercase text-[#00A6FB]">
                            {plMode.replace('_', ' ')}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Transition Suggestion Card */}
                  {sug.type === 'transition' && (
                    <div className="mt-1 p-3 rounded-xl bg-[#00B4D8]/10 border border-[#00B4D8]/25 flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Shuffle className="w-4 h-4 text-[#00B4D8]" />
                          <span className="font-semibold text-xs text-white">
                            {sug.transitionPreset?.name || 'Cross Dissolve'} ({sug.transitionPreset?.duration || sug.duration || 0.5}s)
                          </span>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#00B4D8]/20 text-[#00B4D8] font-mono">
                          Topic Shift
                        </span>
                      </div>
                      <p className="text-[11px] text-white/70">
                        {sug.reason}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleApplyTransitionSuggestion(sug)}
                          className="px-3 py-1.5 rounded-lg bg-[#00B4D8] hover:bg-[#0096B4] text-black font-semibold text-xs transition-colors flex items-center gap-1.5 shadow"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          <span>{isRtl ? 'تطبيق الانتقال' : 'Apply Transition'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLocalStatuses(prev => ({ ...prev, [sug.id]: 'rejected' }))}
                          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white/60 text-xs transition-colors"
                        >
                          <span>{isRtl ? 'تخطي' : 'Dismiss'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Phase 2B & Phase 3: Candidate Presentation / Sponsor Asset Notice */}
                  {sug.type === 'visual_broll' && (
                    <div className="mt-1 flex flex-col gap-1.5">
                      {sug.assetSource === 'brand_asset' || sug.assetSource === 'existing_project_asset' ? (
                        <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg p-2 flex items-center gap-2 text-[11px] text-amber-300">
                          <Shield className="w-4 h-4 text-amber-400 shrink-0" />
                          <div>
                            <span className="font-semibold block">{isRtl ? 'هوية الراعي / العلامة التجارية' : 'Sponsor / Brand Identity Asset'}</span>
                            <span className="text-[10px] text-amber-300/80 block">
                              {isRtl 
                                ? 'يتم تطبيق الشعار الرسمي للشركة من أصول المشروع (تم تخطي البحث في ستوك فيديو تلقائياً)' 
                                : 'Uses official company logo from project assets (stock media search skipped).'}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleCandidates(sug)}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-studio-bg hover:bg-studio-panel-header border border-studio-border text-[11px] text-studio-text-muted hover:text-studio-text transition-colors"
                          >
                            <span className="flex items-center gap-1.5 font-medium">
                              <Search className="w-3 h-3 text-[#00A6FB]" />
                              {isRtl ? 'عرض لقطات ستوك المقترحة (Phase 2B & 3)' : 'Stock Media Candidates (Phase 2B & 3)'}
                              {candidatesMap[sug.id]?.length > 0 && (
                                <span className="px-1.5 py-0.2 rounded-full bg-[#00A6FB]/20 text-[#00A6FB] text-[9px] font-bold">
                                  {candidatesMap[sug.id].length}
                                </span>
                              )}
                            </span>
                            {expandedCandidates[sug.id] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>

                          {expandedCandidates[sug.id] && (
                            <div className="flex flex-col gap-2 p-2 bg-studio-bg/60 rounded-xl border border-studio-border">
                              {/* Media Type Filter Tabs (Video vs Image) */}
                              <div className="flex items-center justify-between gap-1 pb-1 border-b border-studio-border/50 text-[10px]">
                                <span className="text-studio-text-muted">{isRtl ? 'نوع الوسائط:' : 'Media Type:'}</span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleFetchCandidates(sug, 'video')}
                                    className={`px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 transition-colors ${
                                      (mediaTypeFilter[sug.id] || sug.search?.mediaType || 'video') === 'video'
                                        ? 'bg-[#00A6FB] text-white shadow-sm'
                                        : 'bg-studio-panel border border-studio-border text-studio-text-muted hover:text-white'
                                    }`}
                                  >
                                    <Video className="w-3 h-3" />
                                    {isRtl ? 'فيديو' : 'Videos'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleFetchCandidates(sug, 'image')}
                                    className={`px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 transition-colors ${
                                      mediaTypeFilter[sug.id] === 'image'
                                        ? 'bg-[#00A6FB] text-white shadow-sm'
                                        : 'bg-studio-panel border border-studio-border text-studio-text-muted hover:text-white'
                                    }`}
                                  >
                                    <ImageIcon className="w-3 h-3" />
                                    {isRtl ? 'صور' : 'Images'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={generatingAiImageSugId === sug.id}
                                    onClick={() => handleGenerateAiImageForSuggestion(sug)}
                                    className="px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 transition-colors bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 border border-purple-500/30 ml-auto"
                                    title="Generate image using DeepInfra FLUX.2 Klein 4B"
                                  >
                                    {generatingAiImageSugId === sug.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin text-purple-300" />
                                    ) : (
                                      <Sparkles className="w-3 h-3 text-purple-400" />
                                    )}
                                    <span>{isRtl ? 'توليد بالذكاء الاصطناعي (FLUX.2)' : 'AI Generate (FLUX.2)'}</span>
                                  </button>
                                </div>
                              </div>

                              {loadingCandidates[sug.id] ? (
                                <div className="flex items-center justify-center py-4 gap-2 text-xs text-studio-text-muted">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A6FB]" />
                                  <span>{isRtl ? 'جاري جلب وترتيب أفضل اللقطات...' : 'Searching and ranking stock candidates...'}</span>
                                </div>
                              ) : brandNotices[sug.id] ? (
                                <div className="text-[11px] text-amber-300 p-2 bg-amber-500/10 rounded-lg border border-amber-500/20">
                                  {brandNotices[sug.id]}
                                </div>
                              ) : (candidatesMap[sug.id] || []).length === 0 ? (
                                <div className="text-center py-3 text-[11px] text-studio-text-muted">
                                  {isRtl ? 'لم يتم العثور على لقطات مطابقة.' : 'No stock candidates found.'}
                                </div>
                              ) : (
                                <div className="flex flex-col gap-2">
                                  {candidatesMap[sug.id].map((candidate) => {
                                    const isSelected = selectedCandidateMap[sug.id] === candidate.item.id;
                                    const isApplied = appliedCandidateMap[sug.id] === candidate.item.id;
                                    const isImg = candidate.item.mediaType === 'image';
                                    const aspectStr = formatAspectRatio(candidate.item.aspectRatio, candidate.item.width, candidate.item.height);
                                    const dimText = `${candidate.item.width || (isImg ? 4000 : 1920)} × ${candidate.item.height || (isImg ? 2667 : 1080)}`;
                                    const durationText = candidate.item.duration ? `${candidate.item.duration.toFixed(1)}s` : null;

                                    return (
                                      <div
                                        key={candidate.item.id}
                                        className={`rounded-lg border p-2 flex flex-col gap-2 transition-all ${
                                          isApplied
                                            ? 'bg-emerald-500/10 border-emerald-500/50'
                                            : isSelected
                                            ? 'bg-[#00A6FB]/10 border-[#00A6FB] ring-1 ring-[#00A6FB]'
                                            : 'bg-studio-panel border-studio-border hover:border-studio-border-hover'
                                        }`}
                                      >
                                        <div className="flex items-start gap-2.5">
                                          {/* [Thumbnail] */}
                                          <div className="relative w-28 aspect-video rounded-md overflow-hidden bg-black/50 shrink-0">
                                            <img
                                              src={candidate.item.thumbnailUrl}
                                              alt={candidate.item.title}
                                              className="w-full h-full object-cover"
                                            />
                                            <div className="absolute bottom-1 left-1 bg-black/85 px-1 py-0.2 rounded text-[8px] font-mono text-white flex items-center gap-1">
                                              {isImg ? (
                                                <>
                                                  <ImageIcon className="w-2.5 h-2.5 text-[#00A6FB]" />
                                                  <span>{aspectStr}</span>
                                                </>
                                              ) : (
                                                <>
                                                  <Video className="w-2.5 h-2.5 text-emerald-400" />
                                                  <span>{durationText}</span>
                                                </>
                                              )}
                                            </div>
                                            {isApplied ? (
                                              <div className="absolute top-1 right-1 bg-emerald-500 rounded-full p-0.5 shadow">
                                                <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                                              </div>
                                            ) : isSelected && (
                                              <div className="absolute top-1 right-1 bg-[#00A6FB] rounded-full p-0.5 shadow">
                                                <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                                              </div>
                                            )}
                                          </div>

                                          {/* Candidate Details & Scores */}
                                          <div className="flex-1 min-w-0 flex flex-col justify-between">
                                            <div>
                                              <div className="flex items-center justify-between gap-1">
                                                <span className="text-[11px] font-bold text-studio-text truncate">
                                                  {candidate.item.title}
                                                </span>
                                                <span className="text-[10px] font-extrabold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20 shrink-0">
                                                  Score: {candidate.score}
                                                </span>
                                              </div>

                                              {/* Dimensions & Duration (Requirement 6) */}
                                              <div className="flex flex-col gap-0.5 mt-1 text-[10px] text-studio-text-muted font-mono">
                                                {isImg ? (
                                                  <div className="flex items-center gap-1.5">
                                                    <span className="text-[#00A6FB] font-semibold">Image:</span>
                                                    <span>{dimText}</span>
                                                    <span>•</span>
                                                    <span>Aspect: {aspectStr}</span>
                                                  </div>
                                                ) : (
                                                  <div className="flex items-center gap-1.5">
                                                    <span className="text-emerald-400 font-semibold">Video:</span>
                                                    <span>{dimText}</span>
                                                    <span>•</span>
                                                    <span>Duration: {durationText}</span>
                                                  </div>
                                                )}
                                              </div>

                                              {/* Pixabay Source Attribution Requirement */}
                                              <div className="flex items-center gap-1 mt-1 text-[9px] text-studio-text-muted">
                                                <span>Source:</span>
                                                <a
                                                  href={candidate.item.sourcePageUrl}
                                                  target="_blank"
                                                  rel="noreferrer"
                                                  className="text-[#00A6FB] hover:underline flex items-center gap-0.5"
                                                  title="Pixabay Terms: View asset on Pixabay"
                                                >
                                                  Pixabay <ExternalLink className="w-2.5 h-2.5" />
                                                </a>
                                              </div>
                                            </div>

                                            {/* Action Buttons: [معاينة التموضع] [استخدم هذا] */}
                                            <div className="flex items-center gap-2 mt-2 pt-1 border-t border-studio-border/40">
                                              <button
                                                type="button"
                                                onClick={() => handleOpenPlacementPreview(sug, candidate)}
                                                className="px-2 py-0.5 text-[10px] rounded bg-studio-bg hover:bg-studio-panel-header border border-studio-border text-studio-text flex items-center gap-1 transition-colors"
                                              >
                                                <Layout className="w-3 h-3 text-[#00A6FB]" />
                                                {isRtl ? 'معاينة التموضع' : 'Placement Preview'}
                                              </button>

                                              <button
                                                type="button"
                                                disabled={isApplied || applyingSuggestionId === sug.id}
                                                onClick={() => {
                                                  if (isApplied || applyingSuggestionId === sug.id) return;
                                                  const resolved = resolveTranscript(project);
                                                  const normalized = normalizeSuggestion(sug, resolved.segments || []);
                                                  const defaultMode: VisualPlacementMode = normalized.placement?.mode || 'full_screen';
                                                  handleApplySuggestion(normalized, candidate, defaultMode);
                                                }}
                                                className={`px-2.5 py-0.5 text-[10px] font-semibold rounded transition-all flex items-center gap-1 ${
                                                  isApplied
                                                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                                    : applyingSuggestionId === sug.id
                                                    ? 'bg-[#00A6FB]/70 text-white cursor-wait'
                                                    : 'bg-[#00A6FB] hover:bg-[#0090DA] text-white'
                                                }`}
                                              >
                                                {applyingSuggestionId === sug.id ? (
                                                  <>
                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                    {isRtl ? 'جاري الحفظ والتطبيق...' : 'Saving & Applying...'}
                                                  </>
                                                ) : isApplied ? (
                                                  <>
                                                    <Check className="w-3 h-3" />
                                                    {isRtl ? 'تم التطبيق على التايم لاين' : 'Applied to Timeline'}
                                                  </>
                                                ) : (
                                                  <>
                                                    <Check className="w-3 h-3" />
                                                    {isRtl ? 'استخدم هذا' : 'Use This'}
                                                  </>
                                                )}
                                              </button>
                                            </div>
                                          </div>
                                        </div>

                                        {/* Match Reasons */}
                                        {candidate.matchReasons.length > 0 && (
                                          <div className="text-[9px] text-studio-text-muted/80 bg-studio-bg px-2 py-1 rounded border border-studio-border/40 italic">
                                            {candidate.matchReasons.join(' • ')}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Audio SFX Integration (SFXMint): Candidate Presentation & Audio Preview */}
                  {SfxSearchEngine.isAudioSuggestion(sug) && (
                    <div className="mt-1 flex flex-col gap-1.5">
                      {sug.assetSource === 'brand_asset' || sug.assetSource === 'existing_project_asset' ? (
                        <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg p-2 flex items-center gap-2 text-[11px] text-amber-300">
                          <Shield className="w-4 h-4 text-amber-400 shrink-0" />
                          <div>
                            <span className="font-semibold block">{isRtl ? 'أصل صوتي خاص بالعلامة التجارية' : 'Brand Audio Identity'}</span>
                            <span className="text-[10px] text-amber-300/80 block">
                              {isRtl 
                                ? 'يتم استخدام الصوت الرسمي للعلامة التجارية (تم تخطي البحث في ستوك SFX تلقائياً)' 
                                : 'Uses official brand sound from project assets (stock SFX search skipped).'}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleSfxCandidates(sug)}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-studio-bg hover:bg-studio-panel-header border border-amber-500/30 text-[11px] text-amber-400 hover:text-amber-300 transition-colors"
                          >
                            <span className="flex items-center gap-1.5 font-medium">
                              <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                              {isRtl ? 'عرض المؤثرات الصوتية المقترحة (SFXMint)' : 'Sound Effects Candidates (SFXMint)'}
                              {sfxCandidatesMap[sug.id]?.length > 0 && (
                                <span className="px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-400 text-[9px] font-bold">
                                  {sfxCandidatesMap[sug.id].length}
                                </span>
                              )}
                            </span>
                            {expandedSfxCandidates[sug.id] ? <ChevronUp className="w-3.5 h-3.5 text-amber-400" /> : <ChevronDown className="w-3.5 h-3.5 text-amber-400" />}
                          </button>

                          {expandedSfxCandidates[sug.id] && (
                            <div className="flex flex-col gap-2 p-2 bg-studio-bg/60 rounded-xl border border-amber-500/30">
                              {loadingSfxCandidates[sug.id] ? (
                                <div className="flex items-center justify-center py-4 gap-2 text-xs text-studio-text-muted">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                                  <span>{isRtl ? 'جاري جلب وترتيب أفضل المؤثرات الصوتية من SFXMint...' : 'Searching and ranking SFXMint sound effects...'}</span>
                                </div>
                              ) : brandNotices[sug.id] ? (
                                <div className="text-[11px] text-amber-300 p-2 bg-amber-500/10 rounded-lg border border-amber-500/20">
                                  {brandNotices[sug.id]}
                                </div>
                              ) : (sfxCandidatesMap[sug.id] || []).length === 0 ? (
                                <div className="text-center py-3 text-[11px] text-studio-text-muted">
                                  {isRtl ? 'لم يتم العثور على مؤثرات صوتية مطابقة.' : 'No SFX candidates found.'}
                                </div>
                              ) : (
                                <div className="flex flex-col gap-2">
                                  {sfxCandidatesMap[sug.id].map((candidate) => {
                                    const isSelected = selectedSfxCandidateMap[sug.id] === candidate.id;
                                    const isApplied = appliedCandidateMap[sug.id] === candidate.id;
                                    const isPlaying = playingAudioId === candidate.id;

                                    return (
                                      <div
                                        key={candidate.id}
                                        className={`rounded-lg border p-2.5 flex flex-col gap-2 transition-all ${
                                          isApplied
                                            ? 'bg-emerald-500/10 border-emerald-500/50'
                                            : isSelected
                                            ? 'bg-amber-500/10 border-amber-500 ring-1 ring-amber-500/40'
                                            : 'bg-studio-panel border-studio-border hover:border-amber-500/30'
                                        }`}
                                      >
                                        {/* Sound Header: Title, Category, Score */}
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-2 min-w-0">
                                            <div className={`p-1.5 rounded-md ${isPlaying ? 'bg-amber-500 text-black animate-pulse' : 'bg-amber-500/15 text-amber-400'}`}>
                                              <Volume2 className="w-3.5 h-3.5" />
                                            </div>
                                            <div className="min-w-0">
                                              <div className="text-[11px] font-bold text-studio-text truncate">
                                                {candidate.title}
                                              </div>
                                              <div className="flex items-center gap-1.5 text-[9px] text-studio-text-muted">
                                                <span className="font-mono text-amber-400 font-semibold">{candidate.duration}s</span>
                                                <span>•</span>
                                                <span className="uppercase font-mono">{candidate.format}</span>
                                                <span>•</span>
                                                <span className="text-emerald-400/90 font-mono">CC0</span>
                                                {candidate.category && (
                                                  <>
                                                    <span>•</span>
                                                    <span className="capitalize">{candidate.category}</span>
                                                  </>
                                                )}
                                              </div>
                                            </div>
                                          </div>

                                          {/* Score Badge */}
                                          {candidate.score !== undefined && (
                                            <span className="text-[10px] font-extrabold text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 shrink-0">
                                              Score: {candidate.score}
                                            </span>
                                          )}
                                        </div>

                                        {/* Match Reasons */}
                                        {candidate.matchReasons.length > 0 && (
                                          <div className="text-[9px] text-studio-text-muted/90 bg-studio-bg px-2 py-1 rounded border border-studio-border/40 italic">
                                            {candidate.matchReasons.join(' • ')}
                                          </div>
                                        )}

                                        {/* Action Buttons: Preview Audio Player & Apply Button */}
                                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-studio-border/30">
                                          {/* Play / Pause Preview Button */}
                                          <button
                                            type="button"
                                            onClick={() => handleToggleAudioPlay(candidate)}
                                            className={`px-2.5 py-1 rounded text-[10px] font-medium flex items-center gap-1.5 transition-all ${
                                              isPlaying
                                                ? 'bg-amber-500 text-black shadow-sm font-bold'
                                                : 'bg-studio-bg hover:bg-studio-panel-header text-studio-text-muted hover:text-white border border-studio-border'
                                            }`}
                                          >
                                            {isPlaying ? (
                                              <>
                                                <Pause className="w-3 h-3 text-black" />
                                                <span>{isRtl ? 'إيقاف مؤقت' : 'Pause'}</span>
                                              </>
                                            ) : (
                                              <>
                                                <Play className="w-3 h-3 text-amber-400" />
                                                <span>{isRtl ? 'استمع للمؤثر' : 'Preview Audio'}</span>
                                              </>
                                            )}
                                          </button>

                                          {/* Apply SFX to Timeline Button */}
                                          <button
                                            type="button"
                                            disabled={isApplying || isApplied}
                                            onClick={() => {
                                              setSelectedSfxCandidateMap(prev => ({ ...prev, [sug.id]: candidate.id }));
                                              handleApplySfxSuggestion(sug, candidate);
                                            }}
                                            className={`px-3 py-1 rounded text-[10px] font-bold flex items-center gap-1.5 transition-all ${
                                              isApplied
                                                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 cursor-default'
                                                : 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black shadow-sm active:scale-95'
                                            }`}
                                          >
                                            {isApplying && applyingSuggestionId === sug.id && selectedSfxCandidateMap[sug.id] === candidate.id ? (
                                              <>
                                                <Loader2 className="w-3 h-3 animate-spin text-black" />
                                                <span>{isRtl ? 'جاري الحفظ...' : 'Saving...'}</span>
                                              </>
                                            ) : isApplied ? (
                                              <>
                                                <Check className="w-3 h-3 text-emerald-400" />
                                                <span>{isRtl ? 'تم التطبيق' : 'Applied'}</span>
                                              </>
                                            ) : (
                                              <>
                                                <Check className="w-3 h-3 text-black" />
                                                <span>{isRtl ? 'استخدم هذا الصوت' : 'Use This Sound'}</span>
                                              </>
                                            )}
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Card Action Controls */}
                  <div className="flex items-center justify-between pt-1 border-t border-studio-border/50">
                    <div className="flex items-center gap-1.5 text-[10px] text-studio-text-muted">
                      {currentStatus === 'accepted' ? (
                        <span className="text-emerald-400 font-semibold flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          {isRtl ? 'تم القبول (المرحلة 1)' : 'Accepted (Phase 1)'}
                        </span>
                      ) : currentStatus === 'rejected' ? (
                        <span className="text-red-400 font-semibold flex items-center gap-1">
                          <X className="w-3 h-3" />
                          {isRtl ? 'مستبعد' : 'Dismissed'}
                        </span>
                      ) : (
                        <span className="text-studio-text-muted/70 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-[#00A6FB]" />
                          {isRtl ? 'المرحلة 1: اقتراحات' : 'Phase 1: Suggestions'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleReject(sug.id)}
                        disabled={currentStatus === 'rejected'}
                        className="px-2 py-1 text-[10px] text-studio-text-muted hover:text-red-400 hover:bg-red-500/10 rounded transition-colors border border-transparent hover:border-red-500/20"
                        title={isRtl ? 'استبعاد الاقتراح' : 'Dismiss'}
                      >
                        {isRtl ? 'استبعاد' : 'Reject'}
                      </button>

                      <button
                        onClick={() => handleAccept(sug.id)}
                        disabled={currentStatus === 'accepted'}
                        className={`px-2.5 py-1 text-[10px] font-semibold rounded transition-all flex items-center gap-1 ${
                          currentStatus === 'accepted'
                            ? 'bg-emerald-500/20 text-emerald-400 cursor-default'
                            : 'bg-[#00A6FB]/15 hover:bg-[#00A6FB]/25 text-[#00A6FB] border border-[#00A6FB]/30'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                        {isRtl ? 'قبول' : 'Accept'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Initial Onboarding View */
        <div className="bg-studio-panel border border-studio-border rounded-xl p-5 text-center flex flex-col items-center justify-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#00A6FB]/15 border border-[#00A6FB]/30 flex items-center justify-center text-[#00A6FB]">
            <Film className="w-6 h-6" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-studio-text">
              {isRtl ? 'المخرج الذكي للتحرير (Phase 1 & 2)' : 'AI Video Editing Director (Phase 1 & 2)'}
            </h4>
            <p className="text-[11px] text-studio-text-muted leading-relaxed mt-1 max-w-xs">
              {isRtl 
                ? 'تحليل إخراجي شامل مع جلب وترتيب لقطات ستوك ميديا بدقة عبر Phase 2A & 2B دون أي تعديل على التايم لاين.'
                : 'Comprehensive narrative analysis and intelligent stock media retrieval & ranking via Phase 2A & 2B with zero timeline mutation.'}
            </p>
          </div>
          <button
            onClick={handleAnalyze}
            disabled={isLoading}
            className="px-4 py-2 bg-[#00A6FB] hover:bg-[#0090DA] text-white font-bold text-xs rounded-lg transition-colors flex items-center gap-1.5 shadow-sm"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {isRtl ? 'بدء الفحص وتوليد الاقتراحات' : 'Start Director Analysis'}
          </button>
        </div>
      )}

      {/* Phase 3: Visual Placement Preview & Safe Apply Modal */}
      {placementPreview && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[99999] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => !isApplying && setPlacementPreview(null)}
        >
          <div 
            className="bg-studio-panel border border-studio-border rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl flex flex-col relative animate-in zoom-in-95 duration-150 mx-4"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between p-3.5 border-b border-studio-border bg-studio-panel-header/50">
              <div className="flex items-center gap-2 min-w-0">
                <span className="p-1.5 rounded-lg bg-[#00A6FB]/15 border border-[#00A6FB]/30 text-[#00A6FB]">
                  <Layout className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <span className="text-xs font-bold text-studio-text truncate block">
                    {placementPreview.candidate.item.title}
                  </span>
                  <span className="text-[10px] text-studio-text-muted font-mono block">
                    {isRtl ? 'معاينة وضعية التموضع قبل التطبيق على التايم لاين' : 'Visual placement preview before timeline application'}
                  </span>
                </div>
              </div>
              <button 
                onClick={() => !isApplying && setPlacementPreview(null)}
                disabled={isApplying}
                className="text-studio-text-muted hover:text-white p-1 rounded-md transition-colors hover:bg-white/10 disabled:opacity-50"
                title={isRtl ? 'إغلاق المعاينة' : 'Close preview (Esc)'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Layout Mode Switcher Tabs (Requirement 9 & 10) */}
            <div className="flex flex-wrap items-center justify-between px-4 py-2 border-b border-studio-border/60 bg-studio-bg/60 text-xs gap-2">
              <span className="text-studio-text-muted font-medium text-[11px]">
                {isRtl ? 'نمط التموضع البصري:' : 'Visual Placement Mode:'}
              </span>
              <div className="flex flex-wrap items-center gap-1.5 bg-studio-panel p-1 rounded-xl border border-studio-border">
                <button
                  type="button"
                  onClick={() => setPlacementPreview(prev => prev ? { ...prev, mode: 'full_screen' } : null)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                    placementPreview.mode === 'full_screen'
                      ? 'bg-[#00A6FB] text-white shadow-sm'
                      : 'text-studio-text-muted hover:text-studio-text hover:bg-white/5'
                  }`}
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>{isRtl ? 'شاشة كاملة' : 'Full Screen'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPlacementPreview(prev => prev ? { ...prev, mode: 'picture_in_picture' } : null)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                    placementPreview.mode === 'picture_in_picture'
                      ? 'bg-[#00A6FB] text-white shadow-sm'
                      : 'text-studio-text-muted hover:text-studio-text hover:bg-white/5'
                  }`}
                >
                  <Layout className="w-3 h-3" />
                  <span>{isRtl ? 'صورة داخل صورة' : 'Picture in Picture'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPlacementPreview(prev => prev ? { ...prev, mode: 'split_screen' } : null)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                    placementPreview.mode === 'split_screen'
                      ? 'bg-[#00A6FB] text-white shadow-sm'
                      : 'text-studio-text-muted hover:text-studio-text hover:bg-white/5'
                  }`}
                >
                  <Columns className="w-3 h-3" />
                  <span>{isRtl ? 'شاشة منقسمة' : 'Split Screen'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPlacementPreview(prev => prev ? { ...prev, mode: 'overlay' } : null)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                    placementPreview.mode === 'overlay'
                      ? 'bg-[#00A6FB] text-white shadow-sm'
                      : 'text-studio-text-muted hover:text-studio-text hover:bg-white/5'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>{isRtl ? 'طبقة علوية' : 'Overlay'}</span>
                </button>

                {/* 5th Mode: Custom Freeform Move & Scale */}
                <button
                  type="button"
                  onClick={() => setPlacementPreview(prev => prev ? { ...prev, mode: 'custom' } : null)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                    placementPreview.mode === 'custom'
                      ? 'bg-[#00A6FB] text-white shadow-sm'
                      : 'text-studio-text-muted hover:text-studio-text hover:bg-white/5'
                  }`}
                >
                  <Move className="w-3 h-3" />
                  <span>{isRtl ? 'تخصيص حر (تحريك وحجم)' : 'Custom (Move & Scale)'}</span>
                </button>
              </div>
            </div>

            {/* Custom Mode Dedicated Controls Toolbar */}
            {placementPreview.mode === 'custom' && (
              <div className="flex flex-wrap items-center justify-between px-4 py-2 bg-studio-panel/90 border-b border-studio-border/60 text-xs gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-studio-text-muted font-medium">{isRtl ? 'الحجم:' : 'Scale:'}</span>
                    <button
                      type="button"
                      onClick={() => setCustomScale(prev => Math.max(20, prev - 10))}
                      className="p-1 rounded bg-studio-bg border border-studio-border text-studio-text hover:bg-white/5"
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-3 h-3" />
                    </button>
                    <span className="text-[11px] font-mono font-bold text-[#00A6FB] w-10 text-center">
                      {customScale}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomScale(prev => Math.min(150, prev + 10))}
                      className="p-1 rounded bg-studio-bg border border-studio-border text-studio-text hover:bg-white/5"
                      title="Zoom In"
                    >
                      <ZoomIn className="w-3 h-3" />
                    </button>
                  </div>

                  <input
                    type="range"
                    min="20"
                    max="150"
                    value={customScale}
                    onChange={(e) => setCustomScale(Number(e.target.value))}
                    className="w-24 accent-[#00A6FB] cursor-pointer"
                  />
                </div>

                {/* Presets and Reset */}
                <div className="flex items-center gap-1.5 text-[10px]">
                  <span className="text-studio-text-muted mr-1">{isRtl ? 'محاذاة سريعة:' : 'Quick Align:'}</span>
                  <button
                    type="button"
                    onClick={() => setCustomPos({ x: 50, y: 50 })}
                    className="px-2 py-0.5 rounded bg-studio-bg border border-studio-border text-studio-text hover:text-[#00A6FB]"
                  >
                    {isRtl ? 'الوسط' : 'Center'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPos({ x: 80, y: 75 })}
                    className="px-2 py-0.5 rounded bg-studio-bg border border-studio-border text-studio-text hover:text-[#00A6FB]"
                  >
                    {isRtl ? 'أسفل يمين' : 'Bottom Right'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomPos({ x: 20, y: 75 })}
                    className="px-2 py-0.5 rounded bg-studio-bg border border-studio-border text-studio-text hover:text-[#00A6FB]"
                  >
                    {isRtl ? 'أسفل يسار' : 'Bottom Left'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCustomPos({ x: 50, y: 50 }); setCustomScale(75); }}
                    className="p-1 rounded bg-studio-bg border border-studio-border text-studio-text-muted hover:text-white"
                    title={isRtl ? 'إعادة ضبط' : 'Reset'}
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Interactive Visual Canvas Simulator (Requirement 9 & Phase 3 Visual Canvas) */}
            {(() => {
              const mainVideoSource = getMainVideoSource(videoTrackItems, project);

              return (
                <div 
                  ref={canvasRef}
                  onMouseMove={handleCanvasMouseMove}
                  onMouseUp={handleCanvasMouseUp}
                  className="relative aspect-video bg-neutral-950 flex items-center justify-center overflow-hidden border-b border-studio-border select-none"
                >
                  {/* Background Video: Actual Main Video Track (Layer 0) */}
                  <div className="absolute inset-0 w-full h-full bg-black flex items-center justify-center overflow-hidden">
                    {mainVideoSource?.url ? (
                      mainVideoSource.isVideo ? (
                        <video
                          ref={mainVideoRef}
                          src={mainVideoSource.url}
                          autoPlay
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-contain bg-black"
                        />
                      ) : (
                        <img
                          src={mainVideoSource.url}
                          alt="Main Video Track"
                          className="w-full h-full object-contain bg-black"
                        />
                      )
                    ) : (
                      <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-slate-900 via-neutral-900 to-black flex items-center justify-center overflow-hidden">
                        <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#00A6FB_1px,transparent_1px)] [background-size:16px_16px]" />
                        <div className="text-center opacity-60 flex flex-col items-center gap-1.5 z-0">
                          <Film className="w-8 h-8 text-neutral-500" />
                          <span className="text-xs font-mono font-bold tracking-wider text-neutral-400">
                            MAIN VIDEO TRACK (LAYER 0)
                          </span>
                          <span className="text-[10px] text-neutral-500 font-mono">
                            {isRtl ? 'محاكاة طبقة الفيديو الأساسية' : 'Simulated Primary Track'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Main Track Indicator Badge */}
                    {mainVideoSource?.url && (
                      <div className="absolute top-2 left-2 z-10 bg-black/80 backdrop-blur-sm px-2 py-0.5 rounded text-[9px] font-mono text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5 shadow-sm">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>MAIN TRACK (LAYER 0)</span>
                      </div>
                    )}
                  </div>

                  {/* Layout Mode Rendering: Full Screen */}
                  {placementPreview.mode === 'full_screen' && (
                    <div className="absolute inset-0 w-full h-full z-10 animate-in fade-in zoom-in-95 duration-150">
                      {placementPreview.candidate.item.mediaType === 'video' ? (
                        <video 
                          src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                          controls 
                          autoPlay 
                          loop 
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img 
                          src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                          alt={placementPreview.candidate.item.title}
                          className="w-full h-full object-cover"
                        />
                      )}
                      <div className="absolute top-2 left-2 bg-black/80 px-2 py-0.5 rounded text-[10px] font-mono text-cyan-400 border border-cyan-500/30">
                        FULL SCREEN B-ROLL
                      </div>
                    </div>
                  )}

                  {/* Layout Mode Rendering: Picture In Picture */}
                  {placementPreview.mode === 'picture_in_picture' && (
                    <div className="absolute bottom-4 right-4 w-[34%] aspect-video z-20 rounded-xl overflow-hidden shadow-2xl border-2 border-[#00A6FB] bg-black ring-4 ring-black/40 animate-in fade-in slide-in-from-bottom-2 duration-150">
                      {placementPreview.candidate.item.mediaType === 'video' ? (
                        <video 
                          src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                          controls 
                          autoPlay 
                          loop 
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <img 
                          src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                          alt={placementPreview.candidate.item.title}
                          className="w-full h-full object-contain"
                        />
                      )}
                      <div className="absolute top-1 left-1 bg-black/80 px-1.5 py-0.2 rounded text-[8px] font-mono text-cyan-400">
                        PiP B-ROLL
                      </div>
                    </div>
                  )}

                  {/* Layout Mode Rendering: Split Screen */}
                  {placementPreview.mode === 'split_screen' && (
                    <div className="absolute inset-0 w-full h-full z-10 flex">
                      {/* Left Half: Main Video */}
                      <div className="w-1/2 h-full border-r border-[#00A6FB]/50 flex items-center justify-center bg-black/40">
                        <span className="text-[10px] font-mono font-bold text-neutral-400 bg-black/70 px-2 py-0.5 rounded">
                          MAIN VIDEO (50%)
                        </span>
                      </div>
                      {/* Right Half: B-Roll Asset */}
                      <div className="w-1/2 h-full bg-black relative animate-in fade-in duration-150">
                        {placementPreview.candidate.item.mediaType === 'video' ? (
                          <video 
                            src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                            controls 
                            autoPlay 
                            loop 
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <img 
                            src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                            alt={placementPreview.candidate.item.title}
                            className="w-full h-full object-cover"
                          />
                        )}
                        <div className="absolute top-2 right-2 bg-black/80 px-2 py-0.5 rounded text-[10px] font-mono text-cyan-400 border border-cyan-500/30">
                          SPLIT B-ROLL (50%)
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Layout Mode Rendering: Overlay */}
                  {placementPreview.mode === 'overlay' && (
                    <div className="absolute inset-4 z-20 rounded-xl overflow-hidden border border-[#00A6FB]/60 shadow-2xl bg-black/60 flex items-center justify-center animate-in fade-in zoom-in-95 duration-150">
                      {placementPreview.candidate.item.mediaType === 'video' ? (
                        <video 
                          src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                          controls 
                          autoPlay 
                          loop 
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <img 
                          src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                          alt={placementPreview.candidate.item.title}
                          className="w-full h-full object-contain"
                        />
                      )}
                      <div className="absolute top-2 left-2 bg-black/80 px-2 py-0.5 rounded text-[10px] font-mono text-cyan-400 border border-cyan-500/30">
                        OVERLAY
                      </div>
                    </div>
                  )}

                  {/* Layout Mode Rendering: Custom (Move & Scale) */}
                  {placementPreview.mode === 'custom' && (
                    <div
                      style={{
                        position: 'absolute',
                        left: `${customPos.x}%`,
                        top: `${customPos.y}%`,
                        transform: `translate(-50%, -50%) scale(${customScale / 100})`,
                        width: '45%',
                        cursor: isDragging ? 'grabbing' : 'grab',
                      }}
                      onMouseDown={handleCanvasMouseDown}
                      className="z-20 aspect-video rounded-xl overflow-hidden shadow-2xl border-2 border-[#00A6FB] bg-black ring-4 ring-[#00A6FB]/30 select-none animate-in fade-in duration-150"
                    >
                      {placementPreview.candidate.item.mediaType === 'video' ? (
                        <video 
                          src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                          controls={false}
                          autoPlay 
                          loop 
                          muted
                          playsInline
                          className="w-full h-full object-contain pointer-events-none"
                        />
                      ) : (
                        <img 
                          src={placementPreview.candidate.item.previewUrl || placementPreview.candidate.item.downloadUrl} 
                          alt={placementPreview.candidate.item.title}
                          className="w-full h-full object-contain pointer-events-none"
                        />
                      )}
                      <div className="absolute top-1 left-1 bg-black/85 px-1.5 py-0.2 rounded text-[8px] font-mono text-cyan-400 flex items-center gap-1">
                        <Move className="w-2.5 h-2.5" />
                        <span>CUSTOM • {Math.round(customPos.x)}%, {Math.round(customPos.y)}% ({customScale}%)</span>
                      </div>
                      <div className="absolute bottom-1 right-1 text-[8px] text-white/70 bg-black/80 px-1 py-0.2 rounded font-mono">
                        {isRtl ? 'اسحب للتحريك' : 'Drag to move'}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Modal Bottom: Grounded Evidence & Timing Summary & Apply Action */}
            <div className="p-3.5 flex flex-col gap-2.5 bg-studio-bg/70">
              {/* Evidence & Placement Summary Box */}
              {(() => {
                const evStart = typeof placementPreview.suggestion.evidence?.start === 'number' && !isNaN(placementPreview.suggestion.evidence.start)
                  ? placementPreview.suggestion.evidence.start
                  : (placementPreview.suggestion.start ?? 0);
                const evEnd = typeof placementPreview.suggestion.evidence?.end === 'number' && !isNaN(placementPreview.suggestion.evidence.end)
                  ? placementPreview.suggestion.evidence.end
                  : ((placementPreview.suggestion.start ?? 0) + (placementPreview.suggestion.duration ?? 4));
                const evText = placementPreview.suggestion.evidence?.text || placementPreview.suggestion.reason || placementPreview.suggestion.intent || (placementPreview.suggestion.search?.queries?.[0] ? `اقتراح متعلق بسياق: ${placementPreview.suggestion.search.queries[0]}` : 'مقطع نصي مطابق للسياق');
                const evConcept = placementPreview.suggestion.evidence?.matchedConcept || placementPreview.suggestion.conceptId || (placementPreview.suggestion.search?.queries?.[0]) || 'مفهوم بصري';

                const plStart = typeof placementPreview.suggestion.placement?.start === 'number' && !isNaN(placementPreview.suggestion.placement.start)
                  ? placementPreview.suggestion.placement.start
                  : (placementPreview.suggestion.start ?? 0);
                const plDuration = typeof placementPreview.suggestion.placement?.duration === 'number' && !isNaN(placementPreview.suggestion.placement.duration)
                  ? placementPreview.suggestion.placement.duration
                  : (placementPreview.suggestion.duration ?? 4);

                return (
                  <div className="p-2.5 rounded-xl bg-studio-panel/80 border border-studio-border flex flex-col gap-1.5 text-xs">
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-[#00A6FB] font-semibold flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5 text-[#00A6FB]" />
                        {isRtl ? 'دليل النص المطابق:' : 'Evidence:'} {evStart.toFixed(1)}s - {evEnd.toFixed(1)}s
                      </span>
                      <span className="text-emerald-400 font-semibold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                        {isRtl ? 'التموضع المقترح:' : 'Placement:'} {plStart.toFixed(1)}s ({plDuration.toFixed(1)}s)
                      </span>
                    </div>

                    <div className="text-studio-text italic font-medium border-r-2 border-[#00A6FB] pr-2 my-0.5 leading-relaxed text-[11px]">
                      "{evText}"
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-studio-text-muted font-mono pt-1 border-t border-studio-border/50">
                      <span>
                        {isRtl ? 'المفهوم المطابق:' : 'Concept:'} <strong className="text-studio-text font-semibold">{evConcept}</strong>
                      </span>
                      <span>
                        Resolution: {placementPreview.candidate.item.width} × {placementPreview.candidate.item.height} (Aspect: {formatAspectRatio(placementPreview.candidate.item.aspectRatio, placementPreview.candidate.item.width, placementPreview.candidate.item.height)})
                      </span>
                      <span>
                        Score: {placementPreview.candidate.score} / 100
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Action Buttons: Cancel and [Apply to Timeline] */}
              <div className="flex items-center justify-between pt-1 border-t border-studio-border/60">
                <a
                  href={placementPreview.candidate.item.sourcePageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-[#00A6FB] hover:underline flex items-center gap-1 font-medium"
                >
                  Pixabay Attribution <ExternalLink className="w-3 h-3" />
                </a>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPlacementPreview(null)}
                    disabled={isApplying}
                    className="px-3.5 py-1.5 rounded-lg border border-studio-border text-studio-text-muted hover:text-white text-xs font-semibold hover:bg-white/5 transition-colors disabled:opacity-50"
                  >
                    {isRtl ? 'إلغاء' : 'Cancel'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleApplySuggestion(
                      placementPreview.suggestion,
                      placementPreview.candidate,
                      placementPreview.mode,
                      placementPreview.mode === 'custom' ? { pos: customPos, scale: customScale } : undefined
                    )}
                    disabled={isApplying}
                    className="px-4 py-1.5 bg-[#00A6FB] hover:bg-[#0090DA] text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 shadow-md disabled:opacity-50"
                  >
                    {isApplying ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{isRtl ? 'جاري التطبيق على التايم لاين...' : 'Applying to Timeline...'}</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{isRtl ? 'تطبيق على التايم لاين' : 'Apply to Timeline'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Safe Trim Confirmation Modal */}
      {trimConfirmSug && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[9999999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
          <div dir={isRtl ? 'rtl' : 'ltr'} className="w-full max-w-md bg-[#0F1117] border border-amber-500/40 rounded-2xl p-5 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center gap-2.5 text-amber-400">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                <Scissors className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">
                  {isRtl ? 'تأكيد مراجعة وقص الفاصل الزمني' : 'Confirm Gap Trim After Review'}
                </h4>
                <span className="text-[11px] text-amber-300/80 font-mono">
                  {trimConfirmSug.start.toFixed(1)}s → {(trimConfirmSug.start + trimConfirmSug.duration).toFixed(1)}s ({trimConfirmSug.duration.toFixed(1)}s)
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200 leading-relaxed">
              <p>
                {isRtl
                  ? 'تنبيه أمان التحرير: تأكد من أن هذا الفاصل لا يحتوي على شرح صامت، أو أوامر ترمينال، أو عرض للشاشة قبل التأكيد.'
                  : 'Editorial Safety Guard: Ensure this interval does not contain silent terminal commands, screen demonstration, or visual explanation before trimming.'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setTrimConfirmSug(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 transition-colors"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalStatuses(prev => ({ ...prev, [trimConfirmSug.id]: 'accepted' }));
                  toast.success(
                    isRtl 
                      ? 'تم تسجيل طلب القص (المرحلة 1: ذكاء إخراجي — يتم التنفيذ عبر أمر التايم لاين)' 
                      : 'Trim request registered (Phase 1 intelligence — transactional command)'
                  );
                  setTrimConfirmSug(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-500 shadow-lg flex items-center gap-1.5 transition-colors"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>{isRtl ? 'تأكيد القص' : 'Confirm Trim'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
