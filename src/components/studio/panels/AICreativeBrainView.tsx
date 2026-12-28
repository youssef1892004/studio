'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Brain,
  Sparkles,
  Film,
  Camera,
  Palette,
  Layers,
  Music,
  Mic,
  Volume2,
  Download,
  Save,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  ArrowRightLeft,
  Cpu,
  LayoutGrid,
  Play,
  Sliders,
  RotateCcw,
  FileUp,
  Image as ImageIcon,
  Undo2,
  Crosshair,
  ListChecks,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { StudioController } from '../studio-page/hooks/useStudioController';
import {
  CreativeAspectRatio,
  CreativeAvailableAssetInput,
  CreativeBriefInput,
  CreativeLanguage,
  CreativeProductionPlan,
  CreativeScenePlan,
} from '@/lib/creative-brain/types';
import {
  serializeCreativeProductionPlan,
  validateCreativeProductionPlan,
} from '@/lib/creative-brain/validator';
import { buildSceneCompilerContract, extractAssetRequirements } from '@/lib/creative-brain/handoff';
import { SceneCompiler } from '@/lib/creative-brain/compiler/SceneCompiler';
import type {
  CompiledCreativeProject,
  ResolvedExternalAsset,
} from '@/lib/creative-brain/compiler/types';
import {
  evaluateCreativeBrainTimelineReadiness,
  materializeCreativeBrainToTimeline,
  type CreativeBrainInsertionMode,
  type MaterializeCreativeBrainResult,
} from '@/lib/creative-brain/timeline-materializer';
import type { MotionElement, MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import { stampUserModifiedFields } from '@/lib/creative-brain/user-edit-protection';
import { hydrateCompiledCreativeProjectFromPersistence } from '@/lib/persistence/creative-metadata-compactor';
import { CanvasPlanPreviewPlayer } from '@/components/studio/motion-graphics/CanvasPlanPreviewPlayer';
import { useLiveProgressiveDirector } from '../hooks/useLiveProgressiveDirector';
import { LiveDirectorSessionHUD } from './LiveDirectorSessionHUD';

export interface AICreativeBrainViewProps {
  studio: StudioController;
  uiLang: 'ar' | 'en';
  sharedBrief: string;
  onBriefChange: (next: string) => void;
  sharedDuration: number;
  onDurationChange: (next: number) => void;
  sharedAspectRatio: CreativeAspectRatio;
  onAspectRatioChange: (next: CreativeAspectRatio) => void;
  sharedLogoUrl?: string;
  availableAssets: CreativeAvailableAssetInput[];
  onReturnToDirector: () => void;
}

const VIDEO_PURPOSES = [
  { id: 'product_launch', labelAr: 'إطلاق منتج / ميزة', labelEn: 'Product / Feature Launch' },
  { id: 'brand_story', labelAr: 'قصة علامة تجارية', labelEn: 'Brand Storytelling' },
  { id: 'educational_explainer', labelAr: 'شرح تعليمي عميق', labelEn: 'Educational Explainer' },
  { id: 'social_hook_ad', labelAr: 'إعلان سوشيال سريع', labelEn: 'High-Retention Social Ad' },
  { id: 'documentary_mini', labelAr: 'محتوى وثائقي قصير', labelEn: 'Mini Documentary' },
  { id: 'manifesto', labelAr: 'بيان بصري / رؤية', labelEn: 'Visual Manifesto' },
];

const PLATFORMS = [
  { id: 'youtube', label: 'YouTube' },
  { id: 'instagram_reels', label: 'Instagram Reels' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'web_hero', label: 'Web Hero / Landing' },
];

export function AICreativeBrainView({
  studio,
  uiLang,
  sharedBrief,
  onBriefChange,
  sharedDuration,
  onDurationChange,
  sharedAspectRatio,
  onAspectRatioChange,
  sharedLogoUrl,
  availableAssets,
  onReturnToDirector,
}: AICreativeBrainViewProps) {
  const isAr = uiLang === 'ar';
  const t = useCallback((ar: string, en: string) => (uiLang === 'ar' ? ar : en), [uiLang]);

  const [targetAudience, setTargetAudience] = useState('');
  const [videoPurpose, setVideoPurpose] = useState('product_launch');
  const [platform, setPlatform] = useState('youtube');
  const [languageMode, setLanguageMode] = useState<CreativeLanguage>('auto');

  const [brandName, setBrandName] = useState('');
  const [toneOfVoice, setToneOfVoice] = useState('');
  const [primaryColor, setPrimaryColor] = useState('');
  const [accentColor, setAccentColor] = useState('');

  const [aestheticDirection, setAestheticDirection] = useState('');
  const [pacingPreference, setPacingPreference] = useState<
    'auto' | 'contemplative' | 'balanced' | 'energetic' | 'rapid'
  >('auto');
  const [colorMood, setColorMood] = useState('');

  const [showAdvancedBrief, setShowAdvancedBrief] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const planInFlightRef = React.useRef(false);
  const assetsInFlightRef = React.useRef(false);
  const planRevisionNonceRef = React.useRef(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [plan, setPlan] = useState<CreativeProductionPlan | null>(
    () => studio.aiMetadata?.creativeProductionPlan || null
  );
  const [compiledProject, setCompiledProject] = useState<CompiledCreativeProject | null>(
    () =>
      hydrateCompiledCreativeProjectFromPersistence(
        studio.aiMetadata?.compiledCreativeProject,
        studio.aiMetadata?.creativeProductionPlan
      ) || null
  );
  const [activeTargetKey, setActiveTargetKey] = useState<'master' | string>('master');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [editRevision, setEditRevision] = useState(0);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isResolvingAssets, setIsResolvingAssets] = useState(false);
  const [resolutionSummary, setResolutionSummary] = useState<string | null>(null);
  const [customAssetUrls, setCustomAssetUrls] = useState<Record<string, string>>({});
  const [expandedSceneId, setExpandedSceneId] = useState<string | null>(null);
  const [insertionMode, setInsertionMode] = useState<CreativeBrainInsertionMode>('append');
  const [confirmReplaceExisting, setConfirmReplaceExisting] = useState(false);
  const [confirmDeliberateReapply, setConfirmDeliberateReapply] = useState(false);
  const [isApplyingToTimeline, setIsApplyingToTimeline] = useState(false);
  const applyInFlightRef = useRef(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [lastApplyResult, setLastApplyResult] = useState<MaterializeCreativeBrainResult | null>(null);

  const liveDirector = useLiveProgressiveDirector({
    studio,
    uiLang,
    onPlanUpdate: (nextPlan) => {
      setPlan(nextPlan);
      setExpandedSceneId((prev) => prev || nextPlan.scenes[0]?.sceneId || null);
    },
    onCompiledProjectUpdate: (nextCompiled) => {
      setCompiledProject(nextCompiled);
      setEditRevision((r) => r + 1);
    },
  });
  const isLiveSessionRunning =
    liveDirector.status === 'starting' ||
    liveDirector.status === 'running' ||
    liveDirector.status === 'pause_requested';

  const buildResolvedAssetsMap = useCallback(
    (overrides: Record<string, string> = customAssetUrls): Record<string, ResolvedExternalAsset> => {
      const map: Record<string, ResolvedExternalAsset> = {};
      for (const a of availableAssets) {
        if (a.url) {
          map[a.id] = {
            assetId: a.id,
            url: a.url,
            mediaType: a.mediaType,
            name: a.name,
          };
        }
      }
      for (const [key, url] of Object.entries(overrides)) {
        const trimmed = (url || '').trim();
        if (trimmed) {
          map[key] = {
            assetRequirementId: key,
            url: trimmed,
            mediaType: 'image',
          };
        }
      }
      return map;
    },
    [availableAssets, customAssetUrls]
  );

  // Sync saved project plan & auto-compile if missing compiled docs
  useEffect(() => {
    const saved = studio.aiMetadata?.creativeProductionPlan;
    if (saved && (!plan || plan.planId !== saved.planId)) {
      setPlan(saved);
      if (saved.scenes?.[0]?.sceneId) {
        setExpandedSceneId(saved.scenes[0].sceneId);
      }
      const savedCompiled = hydrateCompiledCreativeProjectFromPersistence(
        studio.aiMetadata?.compiledCreativeProject,
        saved
      );
      if (savedCompiled && savedCompiled.sourcePlanId === saved.planId) {
        setCompiledProject(savedCompiled);
      } else {
        setCompiledProject(
          SceneCompiler.compileProductionPlan(saved, {
            resolvedAssets: buildResolvedAssetsMap(),
            brandIdentity: {
              brandName: brandName.trim() || saved.brandIdentity?.brandName || undefined,
              toneOfVoice: toneOfVoice.trim() || saved.brandIdentity?.toneOfVoice || undefined,
              primaryColor: primaryColor.trim() || saved.brandIdentity?.primaryColor || undefined,
              accentColor: accentColor.trim() || saved.brandIdentity?.accentColor || undefined,
              logoUrl: sharedLogoUrl || saved.brandIdentity?.logoUrl || undefined,
            },
          })
        );
      }
    } else if (plan && (!compiledProject || compiledProject.sourcePlanId !== plan.planId)) {
      setCompiledProject(
        SceneCompiler.compileProductionPlan(plan, {
          resolvedAssets: buildResolvedAssetsMap(),
          brandIdentity: {
            brandName: brandName.trim() || plan.brandIdentity?.brandName || undefined,
            toneOfVoice: toneOfVoice.trim() || plan.brandIdentity?.toneOfVoice || undefined,
            primaryColor: primaryColor.trim() || plan.brandIdentity?.primaryColor || undefined,
            accentColor: accentColor.trim() || plan.brandIdentity?.accentColor || undefined,
            logoUrl: sharedLogoUrl || plan.brandIdentity?.logoUrl || undefined,
          },
        })
      );
    }
  }, [studio.aiMetadata?.creativeProductionPlan, studio.aiMetadata?.compiledCreativeProject, plan, compiledProject, buildResolvedAssetsMap]);

  const persistPlanToProject = useCallback(
    (
      nextPlan: CreativeProductionPlan,
      nextCompiled: CompiledCreativeProject | null = compiledProject,
      showToast = false
    ) => {
      if (!studio.setAiMetadata) return;
      const existingHistory = studio.aiMetadata?.creativePlanHistory || [];
      const historyEntry = {
        planId: nextPlan.planId,
        title: nextPlan.title,
        createdAt: nextPlan.createdAt,
        sceneCount: nextPlan.scenes.length,
        schemaVersion: nextPlan.schemaVersion,
      };
      const filtered = existingHistory.filter((item) => item.planId !== nextPlan.planId);

      studio.setAiMetadata((prev) => {
        const prevHist = prev?.creativePlanHistory || existingHistory;
        const nextHist = [
          historyEntry,
          ...prevHist.filter((item) => item.planId !== nextPlan.planId),
        ].slice(0, 10);
        return {
          ...(prev || {}),
          generationPrompt: sharedBrief.trim(),
          creativeDirection: nextPlan.creativeDirection.overallCreativeConcept,
          generatedAt: nextPlan.createdAt,
          creativeProductionPlan: nextPlan,
          compiledCreativeProject: nextCompiled || undefined,
          creativePlanHistory: nextHist,
        };
      });

      if (showToast) {
        toast.success(
          t('تم حفظ خطة الإنتاج والمشاهد المترجمة داخل المشروع', 'CreativeProductionPlan & compiled scenes saved to project'),
          { icon: '💾' }
        );
      }
    },
    [studio, sharedBrief, compiledProject, t]
  );

  const runCompilePlan = useCallback(
    (targetPlan: CreativeProductionPlan, overrides?: Record<string, string>) => {
      setIsCompiling(true);
      try {
        const nextCompiled = SceneCompiler.compileProductionPlan(targetPlan, {
          resolvedAssets: buildResolvedAssetsMap(overrides),
          brandIdentity: {
            brandName: brandName.trim() || targetPlan.brandIdentity?.brandName || undefined,
            toneOfVoice: toneOfVoice.trim() || targetPlan.brandIdentity?.toneOfVoice || undefined,
            primaryColor: primaryColor.trim() || targetPlan.brandIdentity?.primaryColor || undefined,
            accentColor: accentColor.trim() || targetPlan.brandIdentity?.accentColor || undefined,
            logoUrl: sharedLogoUrl || targetPlan.brandIdentity?.logoUrl || undefined,
          },
        });
        setCompiledProject(nextCompiled);
        setSelectedElementId(null);
        setEditRevision((r) => r + 1);
        persistPlanToProject(targetPlan, nextCompiled, false);
        return nextCompiled;
      } finally {
        setIsCompiling(false);
      }
    },
    [buildResolvedAssetsMap, persistPlanToProject]
  );

  const handleGenerateCreativePlan = async (forceRegenerate = false) => {
    if (planInFlightRef.current || isGenerating) return;
    const trimmedBrief = sharedBrief.trim();
    if (trimmedBrief.length < 5) {
      setErrorMsg(t('يرجى إدخال وصف أو فكرة واضحة للفيديو (5 أحرف على الأقل)', 'Please enter a video brief (at least 5 characters)'));
      return;
    }

    planInFlightRef.current = true;
    setIsGenerating(true);
    setErrorMsg(null);

    if (forceRegenerate) {
      planRevisionNonceRef.current += 1;
    }

    try {
      const payload: CreativeBriefInput = {
        brief: trimmedBrief,
        targetAudience:
          targetAudience.trim() ||
          t('الجمهور المستهدف المستنتج من الفكرة', 'Target audience implied by brief'),
        videoPurpose,
        language: languageMode,
        durationSec: sharedDuration,
        platform,
        aspectRatio: sharedAspectRatio,
        brandIdentity: {
          brandName: brandName.trim() || undefined,
          toneOfVoice: toneOfVoice.trim() || undefined,
          primaryColor: primaryColor.trim() || undefined,
          accentColor: accentColor.trim() || undefined,
          logoUrl: sharedLogoUrl || undefined,
        },
        visualPreferences: {
          aestheticDirection: aestheticDirection.trim() || undefined,
          pacingPreference,
          colorMood: colorMood.trim() || undefined,
        },
        availableAssets: availableAssets.length > 0 ? availableAssets : undefined,
        projectId: studio.projectId || undefined,
      };

      if (studio.projectId) {
        const liveRes = await liveDirector.startLiveGeneration(payload, {
          revisionNonce: planRevisionNonceRef.current,
          forceRegenerate,
          includeStockMedia: true,
          includeSfx: true,
          generateVoiceover: true,
        });
        if (!liveRes.ok && liveRes.error) {
          setErrorMsg(liveRes.error);
        }
        return;
      }

      const { computeStableChatIdempotencyKey } = await import('@/lib/creation-chat/chat-helpers');
      const idempotencyKey = computeStableChatIdempotencyKey({
        scope: 'studio_plan',
        projectId: studio.projectId || 'studio',
        primaryText: trimmedBrief,
        attachmentKeys: availableAssets.map((a) => `${a.id}:${a.url || ''}`),
        settingsKey: `${sharedDuration}|${sharedAspectRatio}|${languageMode}|${videoPurpose}|${platform}`,
        revisionNonce: planRevisionNonceRef.current,
      });

      const res = await fetch('/api/ai/creative-brain/plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': idempotencyKey,
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          ...payload,
          idempotencyKey,
          forceRegenerate,
          revisionNonce: planRevisionNonceRef.current,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success || !data.plan) {
        throw new Error(
          data.error || t('فشل العقل الإبداعي في توليد الخطة', 'AI Creative Brain failed to generate plan')
        );
      }

      const generated: CreativeProductionPlan = data.plan;
      const clientValidation = validateCreativeProductionPlan(generated);
      if (!clientValidation.valid) {
        throw new Error(
          `Schema validation failed: ${clientValidation.errors.map((e) => e.message).join('; ')}`
        );
      }

      setPlan(generated);
      setExpandedSceneId(generated.scenes[0]?.sceneId || null);
      const compiled = SceneCompiler.compileProductionPlan(generated, {
        resolvedAssets: buildResolvedAssetsMap(),
        brandIdentity: {
          brandName: brandName.trim() || generated.brandIdentity?.brandName || undefined,
          toneOfVoice: toneOfVoice.trim() || generated.brandIdentity?.toneOfVoice || undefined,
          primaryColor: primaryColor.trim() || generated.brandIdentity?.primaryColor || undefined,
          accentColor: accentColor.trim() || generated.brandIdentity?.accentColor || undefined,
          logoUrl: sharedLogoUrl || generated.brandIdentity?.logoUrl || undefined,
        },
      });
      setCompiledProject(compiled);
      setActiveTargetKey('master');
      setSelectedElementId(null);
      setEditRevision((r) => r + 1);
      persistPlanToProject(generated, compiled, false);

      toast.success(
        t(
          `تم توليد وترجمة ${compiled.scenes.length} مشاهد عبر ${generated.modelAttribution.model}`,
          `Generated & compiled ${compiled.scenes.length} editable scenes via ${generated.modelAttribution.model}`
        ),
        { icon: '🧠' }
      );
    } catch (err: any) {
      console.error('[AICreativeBrainView] Error:', err);
      setErrorMsg(err?.message || t('حدث خطأ أثناء الاتصال بنموذج الذكاء الاصطناعي', 'Error calling AI model'));
    } finally {
      planInFlightRef.current = false;
      setIsGenerating(false);
    }
  };

  const handleImportPlanJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as CreativeProductionPlan;
      const v = validateCreativeProductionPlan(parsed);
      if (!v.valid) {
        throw new Error(v.errors.map((err) => err.message).join('; '));
      }
      setPlan(parsed);
      setExpandedSceneId(parsed.scenes[0]?.sceneId || null);
      setActiveTargetKey('master');
      runCompilePlan(parsed);
      toast.success(
        t(`تم تحميل وترجمة الخطة (${parsed.scenes.length} مشاهد)`, `Loaded & compiled ${parsed.scenes.length} scenes from JSON`)
      );
    } catch (err: any) {
      toast.error(err?.message || t('ملف JSON غير صالح لخطة الإنتاج', 'Invalid CreativeProductionPlan JSON file'));
    }
  };

  const activeDocument: MotionGraphicsDocument | null = compiledProject
    ? activeTargetKey === 'master'
      ? compiledProject.masterDocument
      : compiledProject.scenes.find((s) => s.sceneId === activeTargetKey)?.document ||
      compiledProject.masterDocument
    : null;

  const activeTimelineItems = compiledProject
    ? activeTargetKey === 'master'
      ? compiledProject.masterTimelineItems || []
      : compiledProject.scenes.find((s) => s.sceneId === activeTargetKey)?.timelineItems || []
    : [];

  const handleResolveRealAssets = async () => {
    if (!plan || assetsInFlightRef.current || isResolvingAssets) return;
    assetsInFlightRef.current = true;
    setIsResolvingAssets(true);
    setResolutionSummary(null);
    try {
      const selectedScene =
        activeTargetKey !== 'master'
          ? compiledProject?.scenes.find((s) => s.sceneId === activeTargetKey)
          : undefined;
      const normalizedPlan: CreativeProductionPlan = {
        ...plan,
        creativeDirection: {
          ...plan.creativeDirection,
          visualStorytellingApproach:
            plan.creativeDirection?.visualStorytellingApproach ||
            'Cohesive scene-by-scene narrative progression',
          creativeThesisRationale:
            plan.creativeDirection?.creativeThesisRationale ||
            plan.creativeDirection?.overallCreativeConcept ||
            plan.logline ||
            plan.title,
        },
        storyboard: {
          ...plan.storyboard,
          narrativeArc: plan.storyboard?.narrativeArc || plan.logline || plan.title,
          sceneCountRationale:
            plan.storyboard?.sceneCountRationale || 'Matched to active scenes.',
          sceneCount: Array.isArray(plan.scenes) ? plan.scenes.length : plan.storyboard?.sceneCount || 1,
        },
        audioDirection: {
          ...plan.audioDirection,
          overallAudioPhilosophy:
            plan.audioDirection?.overallAudioPhilosophy ||
            'Voice-led narrative supported by clean ambient underscore.',
          voiceoverStrategy: {
            ...plan.audioDirection?.voiceoverStrategy,
            narratorPersona:
              (plan.audioDirection?.voiceoverStrategy as any)?.narratorPersona ||
              (plan.audioDirection?.voiceoverStrategy as any)?.voiceStyle ||
              'Confident editorial narrator',
          },
        },
      };
      const res = await fetch('/api/ai/creative-brain/resolve-assets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(studio.token ? { Authorization: `Bearer ${studio.token}` } : {}),
        },
        body: JSON.stringify({
          plan: normalizedPlan,
          projectId: studio.projectId || undefined,
          sceneNumbers: selectedScene ? [selectedScene.sceneNumber] : undefined,
          includeStockMedia: true,
          includeSfx: true,
          generateVoiceover: true,
          adjustDurationToVoiceover: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.compiledProject) {
        throw new Error(data.error || t('فشل جلب وتنفيذ الأصول الحقيقية', 'Real asset intelligence execution failed'));
      }
      const resolvedCompiled: CompiledCreativeProject = data.compiledProject;
      const sum = data.resolutionReport?.summary;
      setCompiledProject(resolvedCompiled);
      setSelectedElementId(null);
      setEditRevision((r) => r + 1);
      persistPlanToProject(plan, resolvedCompiled, false);
      if (sum) {
        const msg = `${sum.realVisualsBound} Pixabay • ${sum.svgOverlaysPreserved} SVG • ${sum.sfxBound} SFXMint • ${sum.voiceoversGenerated} Voice`;
        setResolutionSummary(msg);
        toast.success(
          t(`تم تنفيذ الأصول الحقيقية: ${msg}`, `Resolved real assets: ${msg}`),
          { icon: '🎬' }
        );
      }
    } catch (err: any) {
      toast.error(err?.message || t('حدث خطأ أثناء تنفيذ الأصول', 'Failed to resolve media & audio assets'));
    } finally {
      assetsInFlightRef.current = false;
      setIsResolvingAssets(false);
    }
  };

  const updateActiveDocument = (updater: (doc: MotionGraphicsDocument) => MotionGraphicsDocument) => {
    if (!compiledProject || !plan) return;
    let nextCompiled: CompiledCreativeProject;
    if (activeTargetKey === 'master') {
      nextCompiled = {
        ...compiledProject,
        masterDocument: updater(compiledProject.masterDocument),
      };
    } else {
      nextCompiled = {
        ...compiledProject,
        scenes: compiledProject.scenes.map((sc) =>
          sc.sceneId === activeTargetKey ? { ...sc, document: updater(sc.document) } : sc
        ),
      };
    }
    setCompiledProject(nextCompiled);
    setEditRevision((r) => r + 1);
    persistPlanToProject(plan, nextCompiled, false);
  };

  const updateActiveElement = (elementId: string, patch: Partial<MotionElement>) => {
    const modifiedKeys = Object.keys(patch);
    updateActiveDocument((doc) => ({
      ...doc,
      elements: doc.elements.map((el) =>
        el.id === elementId
          ? stampUserModifiedFields({ ...el, ...patch }, modifiedKeys)
          : el
      ),
    }));
  };

  const handleResetActiveToBaseline = () => {
    if (!activeDocument?.baseline?.elements) return;
    updateActiveDocument((doc) => ({
      ...doc,
      backgroundColor: doc.baseline?.backgroundColor || doc.backgroundColor,
      backgroundGradient: doc.baseline?.backgroundGradient || doc.backgroundGradient,
      elements: structuredClone(doc.baseline!.elements),
    }));
    setSelectedElementId(null);
    toast.success(t('تمت استعادة المشهد إلى التصميم الأصلي للذكاء الاصطناعي', 'Scene reset to AI baseline'));
  };

  const handleExportJson = () => {
    if (!plan) return;
    const json = serializeCreativeProductionPlan(plan);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${plan.planId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downstreamAssetsCount = plan ? extractAssetRequirements(plan).length : 0;
  const compilerPreview =
    plan && Array.isArray(plan.scenes) ? buildSceneCompilerContract(plan) : null;

  const isProjectWritable =
    Boolean(studio.timelineLoaded !== false) &&
    (!studio.project?.user_id || !studio.user?.id || studio.project.user_id === studio.user.id) &&
    !studio.isExporting;

  const readiness = useMemo(
    () =>
      evaluateCreativeBrainTimelineReadiness({
        plan,
        compiledProject,
        availableAssets,
        customAssetUrls,
        existingItems: studio.videoTrackItems,
        existingLayers: studio.layersState,
        existingCards: studio.cards,
        activePresetId: studio.activePresetId,
        aiMetadata: studio.aiMetadata,
        insertionMode,
        isWritable: isProjectWritable,
        isGenerating,
        isResolvingAssets,
        isCompiling,
        isApplying: isApplyingToTimeline,
        lastError: applyError,
      }),
    [
      plan,
      compiledProject,
      availableAssets,
      customAssetUrls,
      studio.videoTrackItems,
      studio.layersState,
      studio.cards,
      studio.activePresetId,
      studio.aiMetadata,
      insertionMode,
      isProjectWritable,
      isGenerating,
      isResolvingAssets,
      isCompiling,
      isApplyingToTimeline,
      applyError,
    ]
  );

  const focusTimelineRange = useCallback(
    (startSec: number, itemIds: string[]) => {
      studio.setHasDismissedEmptyOverlay(true);
      studio.setCurrentTime(startSec);
      studio.timelineRef.current?.seek(startSec);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('studio-seek-time', { detail: { time: startSec } }));
      }
      if (itemIds.length > 0) {
        studio.setSelectedItemIds(itemIds.slice(0, 1));
      }
    },
    [studio]
  );

  const handleApplyToTimeline = async (opts?: { allowPartial?: boolean }) => {
    if (!plan || !compiledProject || applyInFlightRef.current || isApplyingToTimeline) return;

    applyInFlightRef.current = true;
    setIsApplyingToTimeline(true);
    setApplyError(null);

    try {
      const result = materializeCreativeBrainToTimeline({
        plan,
        compiledProject,
        projectId: studio.projectId || '',
        availableAssets,
        customAssetUrls,
        existingItems: studio.videoTrackItems,
        existingLayers: studio.layersState,
        existingCards: studio.cards,
        existingScenes: studio.scenes,
        existingSlots: studio.assetSlots,
        existingStyleTokens: studio.styleTokens,
        activePresetId: studio.activePresetId,
        aiMetadata: studio.aiMetadata,
        insertionMode,
        confirmReplaceExisting,
        allowPartial: Boolean(opts?.allowPartial),
        allowDuplicateReapply: confirmDeliberateReapply,
        isWritable: isProjectWritable,
      });

      if (result.status !== 'applied' && result.status !== 'partially_applied') {
        const msg = result.error || t('تعذر تطبيق الخطة على التايم لاين', 'Failed to apply plan to Native Timeline');
        setApplyError(msg);
        toast.error(msg);
        return;
      }

      // Sync refs & React state atomically before committing a single logical Undo step
      studio.videoRef.current = result.timelineItems;
      studio.layersStateRef.current = result.layers;
      studio.manualLayerCountRef.current = result.manualLayerCount;
      studio.cardsRef.current = result.cards;
      studio.scenesRef.current = result.scenes;
      studio.assetSlotsRef.current = result.assetSlots;
      studio.styleTokensRef.current = result.styleTokens;
      studio.aiMetadataRef.current = result.aiMetadata;

      studio.setVideoTrackItems(result.timelineItems);
      studio.setLayersState(result.layers);
      studio.setManualLayerCount(result.manualLayerCount);
      studio.setCards(result.cards);
      studio.setScenes(result.scenes);
      studio.setAssetSlots(result.assetSlots);
      studio.setStyleTokens(result.styleTokens);
      studio.setAiMetadata(result.aiMetadata);

      if (result.activePresetId && result.activePresetId !== studio.activePresetId) {
        studio.setActivePresetId(result.activePresetId);
      }

      studio.recordHistory(
        result.cards,
        result.timelineItems,
        result.layers,
        result.manualLayerCount,
        result.scenes,
        result.assetSlots,
        {
          styleTokens: result.styleTokens,
          activePresetId: result.activePresetId,
          creativePlanContract: result.creativePlanContract,
          lastCreativeBrainApplication: result.applicationRecord ?? null,
        }
      );

      setLastApplyResult(result);
      setConfirmReplaceExisting(false);
      setConfirmDeliberateReapply(false);
      focusTimelineRange(result.appliedRange.startSec, result.appliedItemIds);

      // Persist immediately via existing CAS timeline persistence
      if (studio.projectId && studio.saveTimeline) {
        try {
          if (result.cards.length > studio.cards.length && studio.saveVoiceBlocks) {
            await studio.saveVoiceBlocks(result.cards);
          }
          await studio.saveTimeline(result.timelineItems, { force: true });
        } catch (saveErr: any) {
          const saveMsg = String(saveErr?.message || '');
          if (saveMsg.includes('409') || saveMsg.toLowerCase().includes('conflict')) {
            setApplyError(
              t(
                'تم رصد تعديل أحدث على الخادم (409) وتمت مزامنة التايم لاين دون الكتابة فوق التعديلات الأحدث.',
                'A newer server revision (409) was detected and reconciled without overwriting newer edits.'
              )
            );
            return;
          }
        }
      }

      toast.success(
        result.status === 'partially_applied'
          ? t(
            `تم تطبيق ${result.appliedSceneIds.length} مشهد (${result.appliedItemIds.length} عنصر) وتخطي ${result.skippedScenes.length} مشهد غير مكتمل`,
            `Partially applied ${result.appliedSceneIds.length} scene(s) (${result.appliedItemIds.length} items); skipped ${result.skippedScenes.length}`
          )
          : t(
            `تم تطبيق ${result.appliedSceneIds.length} مشاهد (${result.appliedItemIds.length} عنصر) على التايم لاين بنجاح`,
            `Applied ${result.appliedSceneIds.length} scene(s) (${result.appliedItemIds.length} items) to Native Timeline`
          ),
        { icon: '🎬' }
      );
    } catch (err: any) {
      const msg = err?.message || t('فشل تطبيق الخطة على التايم لاين', 'Failed to apply plan to timeline');
      setApplyError(msg);
      toast.error(msg);
    } finally {
      applyInFlightRef.current = false;
      setIsApplyingToTimeline(false);
    }
  };

  const timelineApplyCard = (
    <div
      data-testid="creative-brain-timeline-apply-card"
      className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-500/10 via-[#091220] to-cyan-500/10 border border-emerald-400/30 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <ListChecks className="w-4 h-4 text-emerald-300" />
          <span>{t('تطبيق الخطة على التايم لاين القابل للتعديل', 'Apply to Native Editable Timeline')}</span>
        </div>
        <span
          data-testid="creative-brain-apply-state"
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
            readiness.uiState === 'applied'
              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
              : readiness.uiState === 'ready'
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                : readiness.uiState === 'partially_applicable'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                  : readiness.uiState === 'failed'
                    ? 'bg-red-500/20 text-red-200 border-red-400/40'
                    : 'bg-white/10 text-gray-300 border-white/15'
          }`}
        >
          {readiness.uiState === 'no_plan'
            ? t('لم يتم توليد خطة بعد', 'No Plan Generated')
            : readiness.uiState === 'applied'
              ? t('تم التطبيق بنجاح', 'Applied Successfully')
              : readiness.uiState === 'applying'
                ? t('جاري التطبيق...', 'Applying...')
                : readiness.uiState === 'resolving_assets'
                  ? t('جاري تجهيز الأصول...', 'Assets Resolving...')
                  : readiness.uiState === 'ready'
                    ? t('جاهز للتطبيق', 'Ready to Apply')
                    : readiness.uiState === 'partially_applicable'
                      ? t('جاهز جزئياً', 'Partially Applicable')
                      : readiness.uiState === 'failed'
                        ? t('فشل التطبيق', 'Application Failed')
                        : t('خطة مولّدة', 'Plan Generated')}
        </span>
      </div>

      {plan && compiledProject && (
        <>
          {/* Concise Readiness Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('المشاهد', 'Scenes')}</div>
              <div className="text-xs font-bold text-white font-mono">
                {readiness.applicableSceneCount}/{readiness.totalScenes}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('أصول محلولة', 'Resolved Assets')}</div>
              <div className="text-xs font-bold text-emerald-300 font-mono">
                {readiness.resolvedAssetsCount}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('أصول غير محلولة', 'Unresolved')}</div>
              <div className={`text-xs font-bold font-mono ${readiness.unresolvedAssetsCount > 0 ? 'text-amber-300' : 'text-gray-300'}`}>
                {readiness.unresolvedAssetsCount}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('المدة المخططة', 'Planned Duration')}</div>
              <div className="text-xs font-bold text-cyan-200 font-mono">
                {readiness.totalPlannedDurationSec}s
              </div>
            </div>
          </div>

          {/* Unsupported / Readiness Warnings */}
          {(readiness.unsupportedWarnings.length > 0 || readiness.invalidAssetReferences.length > 0) && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/25 space-y-1 text-[10px] text-amber-100">
              <div className="font-bold flex items-center gap-1.5 text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t('تنبيهات الجاهزية والعناصر', 'Readiness & Unsupported Element Notices')} (
                  {readiness.unsupportedWarnings.length + readiness.invalidAssetReferences.length})
                </span>
              </div>
              <ul className="list-disc ps-4 space-y-0.5 max-h-24 overflow-y-auto">
                {readiness.invalidAssetReferences.map((inv, idx) => (
                  <li key={`inv_${idx}`} className="text-red-200">
                    {inv.reason}
                  </li>
                ))}
                {readiness.unsupportedWarnings.slice(0, 6).map((w, idx) => (
                  <li key={`warn_${idx}`}>{w.message}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Safe Insertion Mode when Native Timeline already contains content */}
          {readiness.existingTimelineHasContent && readiness.uiState !== 'applied' && (
            <div className="p-2.5 rounded-lg bg-black/30 border border-white/10 space-y-2 text-[11px]">
              <div className="font-semibold text-gray-200">
                {t(
                  `التايم لاين يحتوي بالفعل على محتوى (ينتهي عند ${readiness.existingTimelineEndSec}ث):`,
                  `Existing Timeline has content (ends at ${readiness.existingTimelineEndSec}s):`
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setInsertionMode('append');
                    setConfirmReplaceExisting(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-start text-[10px] font-semibold transition-all ${
                    insertionMode === 'append'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                      : 'bg-white/5 border-white/10 text-gray-300'
                  }`}
                >
                  {t(
                    `إدراج آمن بعد المحتوى الحالي (+${readiness.existingTimelineEndSec}ث)`,
                    `Insert Safely After Existing (+${readiness.existingTimelineEndSec}s)`
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setInsertionMode('replace')}
                  className={`px-2.5 py-1.5 rounded-lg border text-start text-[10px] font-semibold transition-all ${
                    insertionMode === 'replace'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                      : 'bg-white/5 border-white/10 text-gray-300'
                  }`}
                >
                  {t('استبدال التايم لاين الحالي', 'Replace Existing Timeline')}
                </button>
              </div>
              {insertionMode === 'replace' && (
                <label className="flex items-center gap-2 text-[10px] text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmReplaceExisting}
                    onChange={(e) => setConfirmReplaceExisting(e.target.checked)}
                    className="rounded border-amber-400/50"
                  />
                  <span>
                    {t(
                      'أؤكد استبدال العناصر الحالية على التايم لاين بهذه الخطة (يمكن التراجع فوراً عبر Undo)',
                      'I confirm replacing existing timeline items with this plan (Undo remains available)'
                    )}
                  </span>
                </label>
              )}
            </div>
          )}
        </>
      )}

      {applyError && (
        <div className="p-2 rounded-lg bg-red-500/15 border border-red-400/35 text-[11px] text-red-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
          <span>{applyError}</span>
        </div>
      )}

      {/* Disable Reason Hint */}
      {!readiness.canApply && readiness.uiState !== 'applied' && (readiness.disableReasonAr || readiness.disableReasonEn) && (
        <div className="text-[10px] text-gray-300">
          {isAr ? readiness.disableReasonAr : readiness.disableReasonEn}
        </div>
      )}

      {/* Primary Apply Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="apply-creative-brain-to-timeline-btn"
          disabled={
            (!readiness.canApply && !confirmDeliberateReapply) ||
            isApplyingToTimeline ||
            (readiness.existingTimelineHasContent && insertionMode === 'replace' && !confirmReplaceExisting)
          }
          onClick={() => void handleApplyToTimeline({ allowPartial: false })}
          className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {isApplyingToTimeline ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t('جاري التطبيق على التايم لاين...', 'Applying to Timeline...')}</span>
            </>
          ) : (
            <>
              <Layers className="w-3.5 h-3.5" />
              <span>{t('تطبيق على التايم لاين', 'Apply to Timeline')}</span>
            </>
          )}
        </button>

        {readiness.canApplyPartial && (
          <button
            type="button"
            data-testid="apply-creative-brain-partial-btn"
            disabled={
              isApplyingToTimeline ||
              (readiness.existingTimelineHasContent && insertionMode === 'replace' && !confirmReplaceExisting)
            }
            onClick={() => void handleApplyToTimeline({ allowPartial: true })}
            className="py-2 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 font-bold text-[11px] cursor-pointer"
          >
            {t(
              `تطبيق الجاهز فقط (${readiness.applicableSceneCount}/${readiness.totalScenes})`,
              `Apply Ready Scenes (${readiness.applicableSceneCount}/${readiness.totalScenes})`
            )}
          </button>
        )}
      </div>

      {/* Post-Application Inspection, Undo, Focus, and Partial Report */}
      {(readiness.uiState === 'applied' || lastApplyResult?.status === 'partially_applied') && (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-400/30 space-y-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-200 font-semibold">
            <span>
              ✓{' '}
              {lastApplyResult
                ? t(
                    `تم تطبيق ${lastApplyResult.appliedSceneIds.length} مشهد و${lastApplyResult.appliedItemIds.length} عنصر (${lastApplyResult.appliedRange.startSec}ث – ${lastApplyResult.appliedRange.endSec}ث)`,
                    `Applied ${lastApplyResult.appliedSceneIds.length} scene(s) & ${lastApplyResult.appliedItemIds.length} item(s) (${lastApplyResult.appliedRange.startSec}s – ${lastApplyResult.appliedRange.endSec}s)`
                  )
                : readiness.existingApplication
                  ? t(
                      `مطبّق: ${readiness.existingApplication.appliedScenes.length} مشهد و${readiness.existingApplication.timelineItemIds.length} عنصر`,
                      `Applied: ${readiness.existingApplication.appliedScenes.length} scene(s) & ${readiness.existingApplication.timelineItemIds.length} item(s)`
                    )
                  : t('تم التطبيق على التايم لاين', 'Applied to Native Timeline')}
            </span>
            <div className="flex items-center gap-1.5">
              {studio.canUndo && (
                <button
                  type="button"
                  onClick={() => studio.handleUndo()}
                  className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>{t('تراجع', 'Undo')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const rangeStart =
                    lastApplyResult?.appliedRange.startSec ??
                    readiness.existingApplication?.startSec ??
                    0;
                  const ids =
                    lastApplyResult?.appliedItemIds ??
                    readiness.existingApplication?.timelineItemIds ??
                    [];
                  focusTimelineRange(rangeStart, ids);
                }}
                className="px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Crosshair className="w-3 h-3" />
                <span>{t('التركيز على النطاق', 'Focus Range')}</span>
              </button>
            </div>
          </div>

          {lastApplyResult?.status === 'partially_applied' && lastApplyResult.skippedScenes.length > 0 && (
            <div className="space-y-1 text-[10px] border-t border-white/10 pt-1.5">
              <div className="text-emerald-200 font-semibold">
                {t('المشاهد المطبّقة:', 'Applied Scenes:')}{' '}
                {lastApplyResult.appliedSceneIds.join(', ')}
              </div>
              <div className="text-amber-200 font-semibold">
                {t('المشاهد المتخطاة:', 'Skipped Scenes:')}
              </div>
              <ul className="list-disc ps-4 text-amber-100 space-y-0.5">
                {lastApplyResult.skippedScenes.map((sk) => (
                  <li key={sk.sceneId}>
                    #{sk.sceneNumber} ({sk.title}): {sk.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {readiness.uiState === 'applied' && (
            <label className="flex items-center gap-2 text-[10px] text-gray-300 cursor-pointer pt-1 border-t border-white/10">
              <input
                type="checkbox"
                checked={confirmDeliberateReapply}
                onChange={(e) => setConfirmDeliberateReapply(e.target.checked)}
                className="rounded border-white/20"
              />
              <span>
                {t(
                  'السماح بإعادة التطبيق مرة أخرى بشكل مقصود',
                  'Allow deliberate re-application of this plan'
                )}
              </span>
            </label>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
      {/* Architecture Context Banner */}
      <div className="p-3 rounded-2xl bg-gradient-to-br from-sky-500/15 via-[#111B2B] to-[#00B4D8]/10 border border-sky-400/30 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Brain className="w-4 h-4 text-sky-300 shrink-0" />
            <span className="text-xs font-bold text-white truncate">
              {t('العقل الإبداعي الذكي — Phase 1', 'AI Creative Brain — Phase 1 Architecture')}
            </span>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/30 shrink-0">
            v1.0.0 • deepseek-v4-pro
          </span>
        </div>
        <p className="text-[11px] text-gray-300 leading-relaxed">
          {t(
            'يصمّم المخرج الإبداعي رؤية بصرية وقصصية أصلية من فكرتك دون التقيد بقوالب ثابتة، مع تخطيط التكوين والكاميرا والصوت والانتقالات.',
            'Reasons directly from your creative brief as a film & motion director—devising original compositions, camera language, pacing, and audio sync without fixed layout templates.'
          )}
        </p>
        {availableAssets.length > 0 && (
          <div className="flex items-center justify-between text-[10px] text-cyan-300 pt-1 border-t border-white/10">
            <span>
              ✓ {t(`منقول من المشروع: ${availableAssets.length} أصل وسائط`, `Inherited context: ${availableAssets.length} project asset(s)`)}
            </span>
            <button
              type="button"
              onClick={onReturnToDirector}
              className="text-gray-300 hover:text-white underline"
            >
              {t('العودة لإدارة الأصول', 'Manage Assets')}
            </button>
          </div>
        )}
      </div>

      {/* Creative Brief Input Form (Bidirectionally Linked to Shared Context) */}
      <div className="p-3.5 rounded-2xl bg-[#111B2B]/90 border border-white/10 space-y-3">
        <div className="space-y-1">
          <label className="text-xs font-bold text-white flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-sky-300" />
            {t('الفكرة أو الموجز الإبداعي (Creative Brief)', 'Creative Video Brief')}
          </label>
          <textarea
            value={sharedBrief}
            onChange={(e) => onBriefChange(e.target.value)}
            rows={4}
            placeholder={t(
              'صف المشروع، المنتج، الرسالة الجوهرية، أو الشعور المطلوب...',
              'Describe your concept, product essence, audience emotion, or key message...'
            )}
            className="w-full rounded-xl bg-[#0b0e14] border border-white/10 focus:border-sky-400 p-2.5 text-xs text-white placeholder-gray-500 resize-none outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-gray-300 block">
              {t('الجمهور المستهدف', 'Target Audience')}
            </label>
            <input
              type="text"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder={t('مثال: مؤسسو الشركات الناشئة، الأمهات...', 'e.g. Founders, Gen-Z creators, enterprise CTOs...')}
              className="w-full rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-gray-300 block">
              {t('الهدف من الفيديو', 'Video Purpose')}
            </label>
            <select
              value={videoPurpose}
              onChange={(e) => setVideoPurpose(e.target.value)}
              className="w-full rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400"
            >
              {VIDEO_PURPOSES.map((p) => (
                <option key={p.id} value={p.id}>
                  {isAr ? p.labelAr : p.labelEn}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1">
            <label className="text-[10px] text-gray-400 block">{t('المنصة', 'Platform')}</label>
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              className="w-full rounded-lg bg-[#0b0e14] border border-white/10 px-2 py-1.5 text-[11px] text-white outline-none"
            >
              {PLATFORMS.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] text-gray-400 block">{t('الأبعاد', 'Ratio')}</label>
            <select
              value={sharedAspectRatio}
              onChange={(e) => onAspectRatioChange(e.target.value as CreativeAspectRatio)}
              className="w-full rounded-lg bg-[#0b0e14] border border-white/10 px-2 py-1.5 text-[11px] text-white outline-none"
            >
              <option value="16:9">16:9</option>
              <option value="9:16">9:16</option>
              <option value="1:1">1:1</option>
              <option value="4:5">4:5</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] text-gray-400 block">{t('المدة (ث)', 'Duration')}</label>
            <select
              value={sharedDuration}
              onChange={(e) => onDurationChange(Number(e.target.value))}
              className="w-full rounded-lg bg-[#0b0e14] border border-white/10 px-2 py-1.5 text-[11px] text-white outline-none"
            >
              {[15, 25, 30, 45, 60, 90].map((d) => (
                <option key={d} value={d}>
                  {d}s
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Collapsible Brand Identity & Visual Preferences */}
        <div className="rounded-xl border border-white/10 bg-[#0A111C] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvancedBrief((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-semibold text-gray-300 hover:text-white"
          >
            <span>{t('هوية العلامة وتفضيلات الرؤية الإخراجية', 'Brand Identity & Visual Preferences')}</span>
            {showAdvancedBrief ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showAdvancedBrief && (
            <div className="p-3 pt-1 border-t border-white/10 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder={t('اسم العلامة التجارية', 'Brand Name')}
                  className="rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-[11px] text-white outline-none"
                />
                <input
                  type="text"
                  value={toneOfVoice}
                  onChange={(e) => setToneOfVoice(e.target.value)}
                  placeholder={t('نبرة الخطاب (جريئة، هادئة...)', 'Tone of Voice (bold, serene...)')}
                  className="rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-[11px] text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  placeholder={t('اللون الأساسي (#Hex اختياري)', 'Primary Color (#Hex optional)')}
                  className="rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-[11px] text-white outline-none font-mono"
                />
                <input
                  type="text"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  placeholder={t('لون التمييز (#Hex اختياري)', 'Accent Color (#Hex optional)')}
                  className="rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-[11px] text-white outline-none font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={languageMode}
                  onChange={(e) => setLanguageMode(e.target.value as CreativeLanguage)}
                  className="rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-[11px] text-white outline-none"
                >
                  <option value="auto">{t('اللغة تلقائياً', 'Language: Auto')}</option>
                  <option value="ar">{t('العربية (RTL)', 'Arabic (RTL)')}</option>
                  <option value="en">{t('الإنجليزية (LTR)', 'English (LTR)')}</option>
                  <option value="bilingual">{t('ثنائي اللغة', 'Bilingual')}</option>
                </select>
                <select
                  value={pacingPreference}
                  onChange={(e) => setPacingPreference(e.target.value as any)}
                  className="rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-[11px] text-white outline-none"
                >
                  <option value="auto">{t('إيقاع المونتاج: تلقائي', 'Pacing: AI Decides')}</option>
                  <option value="contemplative">{t('هادئ / تأملي', 'Contemplative')}</option>
                  <option value="balanced">{t('متوازن', 'Balanced')}</option>
                  <option value="energetic">{t('حيوي / متصاعد', 'Energetic')}</option>
                  <option value="rapid">{t('سريع / خاطف', 'Rapid Cuts')}</option>
                </select>
              </div>

              <input
                type="text"
                value={aestheticDirection}
                onChange={(e) => setAestheticDirection(e.target.value)}
                placeholder={t('تفضيل جمالي (مثال: تحريري بأسلوب المجلات، سايبربانك، دافئ عضوي...)', 'Aesthetic Direction (e.g. Swiss editorial, tactile ceramic minimalism...)')}
                className="w-full rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-[11px] text-white outline-none"
              />
              <input
                type="text"
                value={colorMood}
                onChange={(e) => setColorMood(e.target.value)}
                placeholder={t('مزاج الألوان (مثال: تباين سينمائي ليلي، ألوان دافئة نهارية)', 'Color Mood (optional)')}
                className="w-full rounded-lg bg-[#0b0e14] border border-white/10 px-2.5 py-1.5 text-[11px] text-white outline-none"
              />
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-2 text-red-200 text-[11px]">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="button"
          data-testid="creative-brain-generate-btn"
          disabled={isGenerating || isLiveSessionRunning || sharedBrief.trim().length < 5}
          onClick={() =>
            void handleGenerateCreativePlan(
              Boolean(plan) || liveDirector.status === 'failed' || liveDirector.status === 'cancelled'
            )
          }
          className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs shadow-lg shadow-sky-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
        >
          {isGenerating || isLiveSessionRunning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('المخرج الذكي يبني المشاهد مباشرة على التايم لاين...', 'Live AI Director composing scenes onto Native Timeline...')}</span>
            </>
          ) : (
            <>
              <Brain className="w-4 h-4" />
              <span>{t('توليد مباشر للمشاهد على التايم لاين', 'Generate Live onto Native Timeline')}</span>
            </>
          )}
        </button>
      </div>

      {/* Live Progressive AI Director HUD (Slots, Honest Counters, Controls & Pending AI Suggestions) */}
      <LiveDirectorSessionHUD
        uiLang={uiLang}
        status={liveDirector.status}
        sceneSlots={liveDirector.sceneSlots}
        counters={liveDirector.counters}
        telemetry={liveDirector.telemetry}
        errorMessage={liveDirector.errorMessage}
        historyTruncatedRecovered={liveDirector.historyTruncatedRecovered}
        isControlBusy={liveDirector.isControlBusy}
        pendingSuggestions={liveDirector.pendingSuggestions}
        onPause={() => void liveDirector.pauseSession()}
        onResume={() => void liveDirector.resumeSession()}
        onCancel={() => void liveDirector.cancelSession()}
        onRetryScene={(sid) => void liveDirector.retryScene(sid)}
        onRetryAsset={(sid, reqId) => void liveDirector.retryAsset(sid, reqId)}
        onSeekScene={(sid) => liveDirector.seekToScene(sid)}
        onResolvePendingSuggestion={(itemId, elId, field, decision) =>
          liveDirector.resolveTimelinePendingSuggestion(itemId, elId, field, decision)
        }
      />

      {/* Rendered CreativeProductionPlan Output */}
      {plan && (
        <div className="space-y-3">
          {/* Header & Actions */}
          <div className="p-3.5 rounded-2xl bg-[#0D1626] border border-sky-400/30 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Schema v{plan.schemaVersion} Validated</span>
                  <span>•</span>
                  <Cpu className="w-3 h-3 text-sky-300" />
                  <span className="font-mono">
                    {plan.modelAttribution.returnedModel || plan.modelAttribution.model}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-white mt-1">{plan.title}</h4>
                <p className="text-[11px] text-gray-300 mt-0.5 leading-relaxed">{plan.logline}</p>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/30 shrink-0">
                {plan.scenes.length} {t('مشاهد', 'scenes')} • {plan.totalDurationSec}s
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[10px] text-gray-300">
              <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10">
                {plan.resolution.width}x{plan.resolution.height} ({plan.aspectRatio})
              </span>
              <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 font-mono">
                {plan.modelAttribution.latencyMs}ms • {plan.modelAttribution.totalTokens || 0} tokens
              </span>
              <span className="px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-200">
                {downstreamAssetsCount} {t('أصل مطلوب لـ Asset Intelligence', 'asset reqs queued')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => plan && persistPlanToProject(plan, compiledProject, true)}
                className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-[11px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{t('حفظ بالمشروع', 'Save to Project')}</span>
              </button>
              <button
                type="button"
                disabled={isCompiling}
                onClick={() => plan && runCompilePlan(plan)}
                className="py-1.5 px-2.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-100 text-[11px] font-semibold flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('إعادة الترجمة', 'Recompile')}</span>
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="py-1.5 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-[11px] font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              <label className="py-1.5 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer">
                <FileUp className="w-3.5 h-3.5" />
                <span>{t('استيراد', 'Import')}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportPlanJson}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={onReturnToDirector}
                className="py-1.5 px-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-200 text-[11px] font-semibold flex items-center gap-1.5"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>{t('المخرج الكلاسيكي', 'Classic')}</span>
              </button>
            </div>
          </div>

          {/* A. Creative Direction */}
          <div className="p-3.5 rounded-2xl bg-[#111B2B]/90 border border-white/10 space-y-2.5 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-sky-300">
              <Palette className="w-4 h-4" />
              <span>{t('أ. الرؤية والتوجيه الإبداعي (Creative Direction)', 'A. Creative Direction')}</span>
            </div>
            <p className="text-[11px] text-white leading-relaxed">
              <strong className="text-cyan-300">{t('المفهوم العام:', 'Concept:')}</strong>{' '}
              {plan.creativeDirection?.overallCreativeConcept || plan.logline}
            </p>
            <p className="text-[11px] text-gray-300 leading-relaxed">
              <strong className="text-gray-200">{t('التوجه الفني:', 'Artistic Direction:')}</strong>{' '}
              {plan.creativeDirection?.artisticDirection || ''}
            </p>
            <p className="text-[11px] text-gray-300 leading-relaxed">
              <strong className="text-gray-200">{t('اللغة السينمائية:', 'Cinematic Language:')}</strong>{' '}
              {plan.creativeDirection?.cinematicLanguage || ''}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {Object.entries(plan.creativeDirection?.colorStrategy?.palette || {}).map(([k, hex]) => (
                <div
                  key={k}
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/30 border border-white/10 text-[10px]"
                >
                  <span className="w-2.5 h-2.5 rounded-full border border-white/20" style={{ backgroundColor: hex }} />
                  <span className="text-gray-300">{k}</span>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-gray-400">
              <strong className="text-gray-300">{t('إيقاع المونتاج:', 'Editing Rhythm:')}</strong>{' '}
              {plan.creativeDirection?.editingRhythm?.pacingProfile || 'balanced'} (~
              {plan.creativeDirection?.editingRhythm?.averageCutCadenceSec ?? 3.5}s cadence) —{' '}
              {plan.creativeDirection?.editingRhythm?.rhythmNotes || ''}
            </p>
          </div>

          {/* B. Storyboard Architecture */}
          <div className="p-3.5 rounded-2xl bg-[#111B2B]/90 border border-white/10 space-y-2 text-xs">
            <div className="flex items-center justify-between font-bold text-cyan-300">
              <span className="flex items-center gap-1.5">
                <Film className="w-4 h-4" />
                <span>{t('ب. هيكلة الستوري بورد (Storyboard)', 'B. Storyboard Architecture')}</span>
              </span>
              <span className="text-[10px] font-mono text-gray-300">
                {plan.storyboard?.sceneCount ?? (plan.scenes?.length || 0)} scenes
              </span>
            </div>
            <p className="text-[11px] text-gray-200">
              <strong>{t('القوس السردي:', 'Narrative Arc:')}</strong> {plan.storyboard?.narrativeArc || plan.logline}
            </p>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              {plan.storyboard?.sceneCountRationale || ''}
            </p>
          </div>

          {/* C. Scene-by-Scene Original Design */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white px-1">
              <LayoutGrid className="w-4 h-4 text-cyan-400" />
              <span>{t('ج. التصميم الإبداعي لكل مشهد', 'C. Scene-by-Scene Original Design')}</span>
            </div>
            {plan.scenes.map((scene: CreativeScenePlan) => {
              const isOpen = expandedSceneId === scene.sceneId;
              const timelineApplyCard = (
    <div
      data-testid="creative-brain-timeline-apply-card"
      className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-500/10 via-[#091220] to-cyan-500/10 border border-emerald-400/30 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <ListChecks className="w-4 h-4 text-emerald-300" />
          <span>{t('تطبيق الخطة على التايم لاين القابل للتعديل', 'Apply to Native Editable Timeline')}</span>
        </div>
        <span
          data-testid="creative-brain-apply-state"
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
            readiness.uiState === 'applied'
              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
              : readiness.uiState === 'ready'
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                : readiness.uiState === 'partially_applicable'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                  : readiness.uiState === 'failed'
                    ? 'bg-red-500/20 text-red-200 border-red-400/40'
                    : 'bg-white/10 text-gray-300 border-white/15'
          }`}
        >
          {readiness.uiState === 'no_plan'
            ? t('لم يتم توليد خطة بعد', 'No Plan Generated')
            : readiness.uiState === 'applied'
              ? t('تم التطبيق بنجاح', 'Applied Successfully')
              : readiness.uiState === 'applying'
                ? t('جاري التطبيق...', 'Applying...')
                : readiness.uiState === 'resolving_assets'
                  ? t('جاري تجهيز الأصول...', 'Assets Resolving...')
                  : readiness.uiState === 'ready'
                    ? t('جاهز للتطبيق', 'Ready to Apply')
                    : readiness.uiState === 'partially_applicable'
                      ? t('جاهز جزئياً', 'Partially Applicable')
                      : readiness.uiState === 'failed'
                        ? t('فشل التطبيق', 'Application Failed')
                        : t('خطة مولّدة', 'Plan Generated')}
        </span>
      </div>

      {plan && compiledProject && (
        <>
          {/* Concise Readiness Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('المشاهد', 'Scenes')}</div>
              <div className="text-xs font-bold text-white font-mono">
                {readiness.applicableSceneCount}/{readiness.totalScenes}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('أصول محلولة', 'Resolved Assets')}</div>
              <div className="text-xs font-bold text-emerald-300 font-mono">
                {readiness.resolvedAssetsCount}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('أصول غير محلولة', 'Unresolved')}</div>
              <div className={`text-xs font-bold font-mono ${readiness.unresolvedAssetsCount > 0 ? 'text-amber-300' : 'text-gray-300'}`}>
                {readiness.unresolvedAssetsCount}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('المدة المخططة', 'Planned Duration')}</div>
              <div className="text-xs font-bold text-cyan-200 font-mono">
                {readiness.totalPlannedDurationSec}s
              </div>
            </div>
          </div>

          {/* Unsupported / Readiness Warnings */}
          {(readiness.unsupportedWarnings.length > 0 || readiness.invalidAssetReferences.length > 0) && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/25 space-y-1 text-[10px] text-amber-100">
              <div className="font-bold flex items-center gap-1.5 text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t('تنبيهات الجاهزية والعناصر', 'Readiness & Unsupported Element Notices')} (
                  {readiness.unsupportedWarnings.length + readiness.invalidAssetReferences.length})
                </span>
              </div>
              <ul className="list-disc ps-4 space-y-0.5 max-h-24 overflow-y-auto">
                {readiness.invalidAssetReferences.map((inv, idx) => (
                  <li key={`inv_${idx}`} className="text-red-200">
                    {inv.reason}
                  </li>
                ))}
                {readiness.unsupportedWarnings.slice(0, 6).map((w, idx) => (
                  <li key={`warn_${idx}`}>{w.message}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Safe Insertion Mode when Native Timeline already contains content */}
          {readiness.existingTimelineHasContent && readiness.uiState !== 'applied' && (
            <div className="p-2.5 rounded-lg bg-black/30 border border-white/10 space-y-2 text-[11px]">
              <div className="font-semibold text-gray-200">
                {t(
                  `التايم لاين يحتوي بالفعل على محتوى (ينتهي عند ${readiness.existingTimelineEndSec}ث):`,
                  `Existing Timeline has content (ends at ${readiness.existingTimelineEndSec}s):`
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setInsertionMode('append');
                    setConfirmReplaceExisting(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-start text-[10px] font-semibold transition-all ${
                    insertionMode === 'append'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                      : 'bg-white/5 border-white/10 text-gray-300'
                  }`}
                >
                  {t(
                    `إدراج آمن بعد المحتوى الحالي (+${readiness.existingTimelineEndSec}ث)`,
                    `Insert Safely After Existing (+${readiness.existingTimelineEndSec}s)`
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setInsertionMode('replace')}
                  className={`px-2.5 py-1.5 rounded-lg border text-start text-[10px] font-semibold transition-all ${
                    insertionMode === 'replace'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                      : 'bg-white/5 border-white/10 text-gray-300'
                  }`}
                >
                  {t('استبدال التايم لاين الحالي', 'Replace Existing Timeline')}
                </button>
              </div>
              {insertionMode === 'replace' && (
                <label className="flex items-center gap-2 text-[10px] text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmReplaceExisting}
                    onChange={(e) => setConfirmReplaceExisting(e.target.checked)}
                    className="rounded border-amber-400/50"
                  />
                  <span>
                    {t(
                      'أؤكد استبدال العناصر الحالية على التايم لاين بهذه الخطة (يمكن التراجع فوراً عبر Undo)',
                      'I confirm replacing existing timeline items with this plan (Undo remains available)'
                    )}
                  </span>
                </label>
              )}
            </div>
          )}
        </>
      )}

      {applyError && (
        <div className="p-2 rounded-lg bg-red-500/15 border border-red-400/35 text-[11px] text-red-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
          <span>{applyError}</span>
        </div>
      )}

      {/* Disable Reason Hint */}
      {!readiness.canApply && readiness.uiState !== 'applied' && (readiness.disableReasonAr || readiness.disableReasonEn) && (
        <div className="text-[10px] text-gray-300">
          {isAr ? readiness.disableReasonAr : readiness.disableReasonEn}
        </div>
      )}

      {/* Primary Apply Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="apply-creative-brain-to-timeline-btn"
          disabled={
            (!readiness.canApply && !confirmDeliberateReapply) ||
            isApplyingToTimeline ||
            (readiness.existingTimelineHasContent && insertionMode === 'replace' && !confirmReplaceExisting)
          }
          onClick={() => void handleApplyToTimeline({ allowPartial: false })}
          className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {isApplyingToTimeline ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t('جاري التطبيق على التايم لاين...', 'Applying to Timeline...')}</span>
            </>
          ) : (
            <>
              <Layers className="w-3.5 h-3.5" />
              <span>{t('تطبيق على التايم لاين', 'Apply to Timeline')}</span>
            </>
          )}
        </button>

        {readiness.canApplyPartial && (
          <button
            type="button"
            data-testid="apply-creative-brain-partial-btn"
            disabled={
              isApplyingToTimeline ||
              (readiness.existingTimelineHasContent && insertionMode === 'replace' && !confirmReplaceExisting)
            }
            onClick={() => void handleApplyToTimeline({ allowPartial: true })}
            className="py-2 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 font-bold text-[11px] cursor-pointer"
          >
            {t(
              `تطبيق الجاهز فقط (${readiness.applicableSceneCount}/${readiness.totalScenes})`,
              `Apply Ready Scenes (${readiness.applicableSceneCount}/${readiness.totalScenes})`
            )}
          </button>
        )}
      </div>

      {/* Post-Application Inspection, Undo, Focus, and Partial Report */}
      {(readiness.uiState === 'applied' || lastApplyResult?.status === 'partially_applied') && (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-400/30 space-y-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-200 font-semibold">
            <span>
              ✓{' '}
              {lastApplyResult
                ? t(
                    `تم تطبيق ${lastApplyResult.appliedSceneIds.length} مشهد و${lastApplyResult.appliedItemIds.length} عنصر (${lastApplyResult.appliedRange.startSec}ث – ${lastApplyResult.appliedRange.endSec}ث)`,
                    `Applied ${lastApplyResult.appliedSceneIds.length} scene(s) & ${lastApplyResult.appliedItemIds.length} item(s) (${lastApplyResult.appliedRange.startSec}s – ${lastApplyResult.appliedRange.endSec}s)`
                  )
                : readiness.existingApplication
                  ? t(
                      `مطبّق: ${readiness.existingApplication.appliedScenes.length} مشهد و${readiness.existingApplication.timelineItemIds.length} عنصر`,
                      `Applied: ${readiness.existingApplication.appliedScenes.length} scene(s) & ${readiness.existingApplication.timelineItemIds.length} item(s)`
                    )
                  : t('تم التطبيق على التايم لاين', 'Applied to Native Timeline')}
            </span>
            <div className="flex items-center gap-1.5">
              {studio.canUndo && (
                <button
                  type="button"
                  onClick={() => studio.handleUndo()}
                  className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>{t('تراجع', 'Undo')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const rangeStart =
                    lastApplyResult?.appliedRange.startSec ??
                    readiness.existingApplication?.startSec ??
                    0;
                  const ids =
                    lastApplyResult?.appliedItemIds ??
                    readiness.existingApplication?.timelineItemIds ??
                    [];
                  focusTimelineRange(rangeStart, ids);
                }}
                className="px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Crosshair className="w-3 h-3" />
                <span>{t('التركيز على النطاق', 'Focus Range')}</span>
              </button>
            </div>
          </div>

          {lastApplyResult?.status === 'partially_applied' && lastApplyResult.skippedScenes.length > 0 && (
            <div className="space-y-1 text-[10px] border-t border-white/10 pt-1.5">
              <div className="text-emerald-200 font-semibold">
                {t('المشاهد المطبّقة:', 'Applied Scenes:')}{' '}
                {lastApplyResult.appliedSceneIds.join(', ')}
              </div>
              <div className="text-amber-200 font-semibold">
                {t('المشاهد المتخطاة:', 'Skipped Scenes:')}
              </div>
              <ul className="list-disc ps-4 text-amber-100 space-y-0.5">
                {lastApplyResult.skippedScenes.map((sk) => (
                  <li key={sk.sceneId}>
                    #{sk.sceneNumber} ({sk.title}): {sk.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {readiness.uiState === 'applied' && (
            <label className="flex items-center gap-2 text-[10px] text-gray-300 cursor-pointer pt-1 border-t border-white/10">
              <input
                type="checkbox"
                checked={confirmDeliberateReapply}
                onChange={(e) => setConfirmDeliberateReapply(e.target.checked)}
                className="rounded border-white/20"
              />
              <span>
                {t(
                  'السماح بإعادة التطبيق مرة أخرى بشكل مقصود',
                  'Allow deliberate re-application of this plan'
                )}
              </span>
            </label>
          )}
        </div>
      )}
    </div>
  );

  return (
                <div
                  key={scene.sceneId}
                  className="rounded-xl bg-[#0D1624] border border-white/10 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedSceneId(isOpen ? null : scene.sceneId)}
                    className="w-full p-3 flex items-center justify-between gap-2 text-start hover:bg-white/[0.02]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[10px] text-cyan-300 font-mono">
                        <span>#{scene.sceneNumber}</span>
                        <span>•</span>
                        <span>{scene.startTimeSec}s → {scene.endTimeSec}s ({scene.durationSec}s)</span>
                        <span>•</span>
                        <span className="text-sky-300 truncate">{scene.narrativeRole}</span>
                      </div>
                      <div className="text-xs font-bold text-white truncate mt-0.5">{scene.title}</div>
                    </div>
                    {isOpen ? <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />}
                  </button>

                  {isOpen && (
                    <div className="p-3 pt-0 border-t border-white/10 space-y-2.5 text-[11px] text-gray-300">
                      <p className="pt-2">
                        <strong className="text-white">{t('الهدف:', 'Objective:')}</strong> {scene.objective}
                      </p>
                      <p>
                        <strong className="text-white">{t('الفكرة البصرية:', 'Visual Concept:')}</strong> {scene.visualConcept}
                      </p>
                      <div className="p-2 rounded-lg bg-black/25 border border-white/5 space-y-1">
                        <div className="text-[10px] font-bold text-cyan-300">
                          {t('التكوين الفراغي (Spatial Composition):', 'Composition & Spatial Zones:')}
                        </div>
                        <p>{scene.layoutDecisions.compositionApproach}</p>
                        <p className="text-[10px] text-gray-400">
                          {t('نقطة التركيز:', 'Focal Point:')} {scene.layoutDecisions.focalPoint} •{' '}
                          {scene.layoutDecisions.spatialZones.length} spatial zone(s)
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="p-2 rounded-lg bg-black/25 border border-white/5 space-y-1">
                          <div className="flex items-center gap-1 text-[10px] font-bold text-amber-300">
                            <Camera className="w-3 h-3" />
                            <span>{t('حركة الكاميرا:', 'Camera:')} {scene.cameraMovement.movementType}</span>
                          </div>
                          <p className="text-[10px] text-gray-400">
                            {scene.cameraMovement.framing} — {scene.cameraMovement.motionPathDescription}
                          </p>
                        </div>
                        <div className="p-2 rounded-lg bg-black/25 border border-white/5 space-y-1">
                          <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-300">
                            <Layers className="w-3 h-3" />
                            <span>{t('الطبقات والعمق:', 'Depth:')} {scene.layeringAndDepth.layers.length} layers</span>
                          </div>
                          <p className="text-[10px] text-gray-400">{scene.layeringAndDepth.depthStrategy}</p>
                        </div>
                      </div>
                      {scene.textAndTypography.headline?.text && (
                        <p>
                          <strong className="text-white">{t('النص والعنوان:', 'On-Screen Headline:')}</strong>{' '}
                          {scene.textAndTypography.headline.text}{' '}
                          <span className="text-gray-400">({scene.textAndTypography.headline.visualTreatment})</span>
                        </p>
                      )}
                      {scene.audioInstructions.narration.hasVoiceover && (
                        <p className="text-emerald-200">
                          <Mic className="w-3 h-3 inline me-1" />
                          <strong>{t('التعليق الصوتي:', 'Narration:')}</strong>{' '}
                          {scene.audioInstructions.narration.spokenScript}
                        </p>
                      )}
                      <p className="text-[10px] text-gray-400 italic">
                        <strong className="not-italic text-sky-300">{t('التعليل الإبداعي:', 'Rationale:')}</strong>{' '}
                        {scene.creativeRationale}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* D. Audio Direction & Compiler Readiness */}
          <div className="p-3.5 rounded-2xl bg-[#111B2B]/90 border border-white/10 space-y-2 text-[11px] text-gray-300">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <Music className="w-4 h-4" />
              <span>{t('د. التوجيه الصوتي والموسيقي (Audio Direction)', 'D. Audio & Music Direction')}</span>
            </div>
            <p>{plan.audioDirection?.overallAudioPhilosophy || ''}</p>
            <p>
              <strong className="text-white">{t('الموسيقى:', 'Music:')}</strong>{' '}
              {plan.audioDirection?.musicDirection?.genreAndStyle || 'Adaptive'} (
              {plan.audioDirection?.musicDirection?.tempoBpmRange || '110-125 BPM'})
            </p>
            <p>
              <Volume2 className="w-3.5 h-3.5 inline me-1 text-cyan-300" />
              <strong className="text-white">{t('المؤثرات والتزامن:', 'Sound Design:')}</strong>{' '}
              {plan.audioDirection?.soundDesignDirection?.sonicSignature || 'Synchronized SFX'}
            </p>
            {compilerPreview && (
              <div className="pt-2 border-t border-white/10 text-[10px] text-cyan-300 flex items-center justify-between">
                <span>Scene Compiler Mode: {compilerPreview.sceneSpecs.length} freeform specs ready</span>
                <span>
                  {readiness.uiState === 'applied'
                    ? t('مطبّق على التايم لاين ✓', 'Applied to Native Timeline ✓')
                    : readiness.canApply
                      ? t('جاهز للتطبيق على التايم لاين', 'Ready for Native Timeline')
                      : t('التايم لاين الأصلي محفوظ', 'Native Timeline Untouched')}
                </span>
              </div>
            )}
          </div>

          {/* E. Phase 2 Compiled Production Stage: Unified Canvas Preview + Editable Inspector + WebCodecs MP4 Export */}
          {compiledProject && activeDocument && (
            <div className="p-3.5 rounded-2xl bg-[#0D1524] border border-cyan-500/30 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-200">
                  <Play className="w-4 h-4 text-cyan-400" />
                  <span>
                    {t(
                      'هـ. المعاينة الفورية والتصدير الاحترافي (AI Scene Compiler)',
                      'E. Compiled Canvas Stage & MP4 Export'
                    )}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-full">
                  {activeDocument.width}x{activeDocument.height} • {activeDocument.duration}s •{' '}
                  {activeDocument.elements.length} layers
                  {activeTimelineItems.length > 0 ? ` • ${activeTimelineItems.length} audio` : ''}
                </span>
              </div>

              {/* Phase 3 Real Media & Audio Execution Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-gradient-to-r from-cyan-500/10 via-sky-500/10 to-emerald-500/10 border border-cyan-500/25">
                <div className="text-[11px] text-gray-200">
                  <span className="font-bold text-cyan-200">
                    {t('المرحلة 3: تنفيذ الأصول الحقيقية', 'Phase 3: AI Asset Execution')}
                  </span>{' '}
                  <span className="text-gray-400">
                    ({resolutionSummary || 'Pixabay B-Roll + SFXMint + ElevenLabs -> S3'})
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isResolvingAssets}
                  onClick={handleResolveRealAssets}
                  className="py-1.5 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
                >
                  {isResolvingAssets ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t('جاري جلب وربط الأصول...', 'Resolving Media & SFX...')}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{t('جلب وتنفيذ الأصول الحقيقية', 'Resolve Real Media & Audio')}</span>
                    </>
                  )}
                </button>
              </div>

              {/* Scene Target Selector: Full Master Timeline vs Individual Editable Scenes */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTargetKey('master');
                    setSelectedElementId(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${activeTargetKey === 'master'
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                      : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10'
                    }`}
                >
                  {t(`الفيلم الكامل (${compiledProject.totalDurationSec}ث)`, `Master Stitch (${compiledProject.totalDurationSec}s)`)}
                </button>
                {compiledProject.scenes.map((sc) => (
                  <button
                    key={sc.sceneId}
                    type="button"
                    onClick={() => {
                      setActiveTargetKey(sc.sceneId);
                      setSelectedElementId(null);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ${activeTargetKey === sc.sceneId
                        ? 'bg-sky-500 text-white border-sky-400'
                        : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10'
                      }`}
                  >
                    #{sc.sceneNumber} ({sc.durationSec}s)
                  </button>
                ))}
              </div>

              {/* Single-Source-of-Truth Canvas Preview Player (stable key preserves playhead on live updates) */}
              <CanvasPlanPreviewPlayer
                key={`preview_${activeDocument.id}`}
                document={activeDocument}
                timelineItems={activeTimelineItems}
                showCustomControls
                uiLocale={uiLang}
              />

              {/* Element Layer Editor (Full Editability + AI Baseline Reset) */}
              <div className="p-3 rounded-xl bg-black/30 border border-white/10 space-y-2.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-200 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5" />
                    <span>{t('محرر العناصر والطبقات المترجمة', 'Compiled Layer Inspector')}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleResetActiveToBaseline}
                    className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-gray-300 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t('استعادة الأصل', 'Reset to AI Baseline')}</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {activeDocument.elements
                    .filter((el) => el.zIndex !== 0)
                    .map((el) => (
                      <button
                        key={el.id}
                        type="button"
                        onClick={() =>
                          setSelectedElementId(selectedElementId === el.id ? null : el.id)
                        }
                        className={`px-2 py-0.5 rounded text-[10px] font-mono border ${selectedElementId === el.id
                            ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                            : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10'
                          }`}
                      >
                        [{el.type}] {el.name || el.id}
                      </button>
                    ))}
                </div>

                {selectedElementId && (() => {
                  const sel = activeDocument.elements.find((e) => e.id === selectedElementId);
                  if (!sel) return null;
                  const timelineApplyCard = (
    <div
      data-testid="creative-brain-timeline-apply-card"
      className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-500/10 via-[#091220] to-cyan-500/10 border border-emerald-400/30 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <ListChecks className="w-4 h-4 text-emerald-300" />
          <span>{t('تطبيق الخطة على التايم لاين القابل للتعديل', 'Apply to Native Editable Timeline')}</span>
        </div>
        <span
          data-testid="creative-brain-apply-state"
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
            readiness.uiState === 'applied'
              ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
              : readiness.uiState === 'ready'
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                : readiness.uiState === 'partially_applicable'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                  : readiness.uiState === 'failed'
                    ? 'bg-red-500/20 text-red-200 border-red-400/40'
                    : 'bg-white/10 text-gray-300 border-white/15'
          }`}
        >
          {readiness.uiState === 'no_plan'
            ? t('لم يتم توليد خطة بعد', 'No Plan Generated')
            : readiness.uiState === 'applied'
              ? t('تم التطبيق بنجاح', 'Applied Successfully')
              : readiness.uiState === 'applying'
                ? t('جاري التطبيق...', 'Applying...')
                : readiness.uiState === 'resolving_assets'
                  ? t('جاري تجهيز الأصول...', 'Assets Resolving...')
                  : readiness.uiState === 'ready'
                    ? t('جاهز للتطبيق', 'Ready to Apply')
                    : readiness.uiState === 'partially_applicable'
                      ? t('جاهز جزئياً', 'Partially Applicable')
                      : readiness.uiState === 'failed'
                        ? t('فشل التطبيق', 'Application Failed')
                        : t('خطة مولّدة', 'Plan Generated')}
        </span>
      </div>

      {plan && compiledProject && (
        <>
          {/* Concise Readiness Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('المشاهد', 'Scenes')}</div>
              <div className="text-xs font-bold text-white font-mono">
                {readiness.applicableSceneCount}/{readiness.totalScenes}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('أصول محلولة', 'Resolved Assets')}</div>
              <div className="text-xs font-bold text-emerald-300 font-mono">
                {readiness.resolvedAssetsCount}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('أصول غير محلولة', 'Unresolved')}</div>
              <div className={`text-xs font-bold font-mono ${readiness.unresolvedAssetsCount > 0 ? 'text-amber-300' : 'text-gray-300'}`}>
                {readiness.unresolvedAssetsCount}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-black/30 border border-white/10">
              <div className="text-gray-400">{t('المدة المخططة', 'Planned Duration')}</div>
              <div className="text-xs font-bold text-cyan-200 font-mono">
                {readiness.totalPlannedDurationSec}s
              </div>
            </div>
          </div>

          {/* Unsupported / Readiness Warnings */}
          {(readiness.unsupportedWarnings.length > 0 || readiness.invalidAssetReferences.length > 0) && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/25 space-y-1 text-[10px] text-amber-100">
              <div className="font-bold flex items-center gap-1.5 text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t('تنبيهات الجاهزية والعناصر', 'Readiness & Unsupported Element Notices')} (
                  {readiness.unsupportedWarnings.length + readiness.invalidAssetReferences.length})
                </span>
              </div>
              <ul className="list-disc ps-4 space-y-0.5 max-h-24 overflow-y-auto">
                {readiness.invalidAssetReferences.map((inv, idx) => (
                  <li key={`inv_${idx}`} className="text-red-200">
                    {inv.reason}
                  </li>
                ))}
                {readiness.unsupportedWarnings.slice(0, 6).map((w, idx) => (
                  <li key={`warn_${idx}`}>{w.message}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Safe Insertion Mode when Native Timeline already contains content */}
          {readiness.existingTimelineHasContent && readiness.uiState !== 'applied' && (
            <div className="p-2.5 rounded-lg bg-black/30 border border-white/10 space-y-2 text-[11px]">
              <div className="font-semibold text-gray-200">
                {t(
                  `التايم لاين يحتوي بالفعل على محتوى (ينتهي عند ${readiness.existingTimelineEndSec}ث):`,
                  `Existing Timeline has content (ends at ${readiness.existingTimelineEndSec}s):`
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setInsertionMode('append');
                    setConfirmReplaceExisting(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-start text-[10px] font-semibold transition-all ${
                    insertionMode === 'append'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                      : 'bg-white/5 border-white/10 text-gray-300'
                  }`}
                >
                  {t(
                    `إدراج آمن بعد المحتوى الحالي (+${readiness.existingTimelineEndSec}ث)`,
                    `Insert Safely After Existing (+${readiness.existingTimelineEndSec}s)`
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setInsertionMode('replace')}
                  className={`px-2.5 py-1.5 rounded-lg border text-start text-[10px] font-semibold transition-all ${
                    insertionMode === 'replace'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                      : 'bg-white/5 border-white/10 text-gray-300'
                  }`}
                >
                  {t('استبدال التايم لاين الحالي', 'Replace Existing Timeline')}
                </button>
              </div>
              {insertionMode === 'replace' && (
                <label className="flex items-center gap-2 text-[10px] text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmReplaceExisting}
                    onChange={(e) => setConfirmReplaceExisting(e.target.checked)}
                    className="rounded border-amber-400/50"
                  />
                  <span>
                    {t(
                      'أؤكد استبدال العناصر الحالية على التايم لاين بهذه الخطة (يمكن التراجع فوراً عبر Undo)',
                      'I confirm replacing existing timeline items with this plan (Undo remains available)'
                    )}
                  </span>
                </label>
              )}
            </div>
          )}
        </>
      )}

      {applyError && (
        <div className="p-2 rounded-lg bg-red-500/15 border border-red-400/35 text-[11px] text-red-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
          <span>{applyError}</span>
        </div>
      )}

      {/* Disable Reason Hint */}
      {!readiness.canApply && readiness.uiState !== 'applied' && (readiness.disableReasonAr || readiness.disableReasonEn) && (
        <div className="text-[10px] text-gray-300">
          {isAr ? readiness.disableReasonAr : readiness.disableReasonEn}
        </div>
      )}

      {/* Primary Apply Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="apply-creative-brain-to-timeline-btn"
          disabled={
            (!readiness.canApply && !confirmDeliberateReapply) ||
            isApplyingToTimeline ||
            (readiness.existingTimelineHasContent && insertionMode === 'replace' && !confirmReplaceExisting)
          }
          onClick={() => void handleApplyToTimeline({ allowPartial: false })}
          className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {isApplyingToTimeline ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t('جاري التطبيق على التايم لاين...', 'Applying to Timeline...')}</span>
            </>
          ) : (
            <>
              <Layers className="w-3.5 h-3.5" />
              <span>{t('تطبيق على التايم لاين', 'Apply to Timeline')}</span>
            </>
          )}
        </button>

        {readiness.canApplyPartial && (
          <button
            type="button"
            data-testid="apply-creative-brain-partial-btn"
            disabled={
              isApplyingToTimeline ||
              (readiness.existingTimelineHasContent && insertionMode === 'replace' && !confirmReplaceExisting)
            }
            onClick={() => void handleApplyToTimeline({ allowPartial: true })}
            className="py-2 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 font-bold text-[11px] cursor-pointer"
          >
            {t(
              `تطبيق الجاهز فقط (${readiness.applicableSceneCount}/${readiness.totalScenes})`,
              `Apply Ready Scenes (${readiness.applicableSceneCount}/${readiness.totalScenes})`
            )}
          </button>
        )}
      </div>

      {/* Post-Application Inspection, Undo, Focus, and Partial Report */}
      {(readiness.uiState === 'applied' || lastApplyResult?.status === 'partially_applied') && (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-400/30 space-y-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-200 font-semibold">
            <span>
              ✓{' '}
              {lastApplyResult
                ? t(
                    `تم تطبيق ${lastApplyResult.appliedSceneIds.length} مشهد و${lastApplyResult.appliedItemIds.length} عنصر (${lastApplyResult.appliedRange.startSec}ث – ${lastApplyResult.appliedRange.endSec}ث)`,
                    `Applied ${lastApplyResult.appliedSceneIds.length} scene(s) & ${lastApplyResult.appliedItemIds.length} item(s) (${lastApplyResult.appliedRange.startSec}s – ${lastApplyResult.appliedRange.endSec}s)`
                  )
                : readiness.existingApplication
                  ? t(
                      `مطبّق: ${readiness.existingApplication.appliedScenes.length} مشهد و${readiness.existingApplication.timelineItemIds.length} عنصر`,
                      `Applied: ${readiness.existingApplication.appliedScenes.length} scene(s) & ${readiness.existingApplication.timelineItemIds.length} item(s)`
                    )
                  : t('تم التطبيق على التايم لاين', 'Applied to Native Timeline')}
            </span>
            <div className="flex items-center gap-1.5">
              {studio.canUndo && (
                <button
                  type="button"
                  onClick={() => studio.handleUndo()}
                  className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>{t('تراجع', 'Undo')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const rangeStart =
                    lastApplyResult?.appliedRange.startSec ??
                    readiness.existingApplication?.startSec ??
                    0;
                  const ids =
                    lastApplyResult?.appliedItemIds ??
                    readiness.existingApplication?.timelineItemIds ??
                    [];
                  focusTimelineRange(rangeStart, ids);
                }}
                className="px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Crosshair className="w-3 h-3" />
                <span>{t('التركيز على النطاق', 'Focus Range')}</span>
              </button>
            </div>
          </div>

          {lastApplyResult?.status === 'partially_applied' && lastApplyResult.skippedScenes.length > 0 && (
            <div className="space-y-1 text-[10px] border-t border-white/10 pt-1.5">
              <div className="text-emerald-200 font-semibold">
                {t('المشاهد المطبّقة:', 'Applied Scenes:')}{' '}
                {lastApplyResult.appliedSceneIds.join(', ')}
              </div>
              <div className="text-amber-200 font-semibold">
                {t('المشاهد المتخطاة:', 'Skipped Scenes:')}
              </div>
              <ul className="list-disc ps-4 text-amber-100 space-y-0.5">
                {lastApplyResult.skippedScenes.map((sk) => (
                  <li key={sk.sceneId}>
                    #{sk.sceneNumber} ({sk.title}): {sk.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {readiness.uiState === 'applied' && (
            <label className="flex items-center gap-2 text-[10px] text-gray-300 cursor-pointer pt-1 border-t border-white/10">
              <input
                type="checkbox"
                checked={confirmDeliberateReapply}
                onChange={(e) => setConfirmDeliberateReapply(e.target.checked)}
                className="rounded border-white/20"
              />
              <span>
                {t(
                  'السماح بإعادة التطبيق مرة أخرى بشكل مقصود',
                  'Allow deliberate re-application of this plan'
                )}
              </span>
            </label>
          )}
        </div>
      )}
    </div>
  );

  return (
                    <div className="pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(sel.type === 'text' || sel.type === 'badge' || sel.type === 'card') && (
                        <div className="sm:col-span-2">
                          <label className="text-[10px] text-gray-400 block mb-1">
                            {t('النص', 'Text Content')}
                          </label>
                          <input
                            type="text"
                            value={sel.text ?? sel.content ?? ''}
                            onChange={(e) =>
                              updateActiveElement(sel.id, {
                                text: e.target.value,
                                content: e.target.value,
                              })
                            }
                            className="w-full rounded bg-[#080E18] border border-white/15 px-2 py-1 text-xs text-white outline-none focus:border-cyan-400"
                          />
                        </div>
                      )}
                      <div>
                        <label className="text-[10px] text-gray-400 block">X (px)</label>
                        <input
                          type="number"
                          value={Math.round(sel.x)}
                          onChange={(e) => updateActiveElement(sel.id, { x: Number(e.target.value) || 0 })}
                          className="w-full rounded bg-[#080E18] border border-white/15 px-2 py-1 text-xs text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-400 block">Y (px)</label>
                        <input
                          type="number"
                          value={Math.round(sel.y)}
                          onChange={(e) => updateActiveElement(sel.id, { y: Number(e.target.value) || 0 })}
                          className="w-full rounded bg-[#080E18] border border-white/15 px-2 py-1 text-xs text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-400 block">
                          {t('حجم الخط / الشفافية', 'Font Size (px)')}
                        </label>
                        <input
                          type="number"
                          value={Math.round(sel.fontSize || 24)}
                          onChange={(e) =>
                            updateActiveElement(sel.id, { fontSize: Math.max(10, Number(e.target.value) || 24) })
                          }
                          className="w-full rounded bg-[#080E18] border border-white/15 px-2 py-1 text-xs text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-400 block">
                          {t('اللون', 'Color')}
                        </label>
                        <input
                          type="text"
                          value={sel.color || sel.fillColor || sel.backgroundColor || '#F8FAFC'}
                          onChange={(e) =>
                            updateActiveElement(sel.id, {
                              color: e.target.value,
                              textColor: e.target.value,
                              fillColor: e.target.value,
                            })
                          }
                          className="w-full rounded bg-[#080E18] border border-white/15 px-2 py-1 text-xs text-white font-mono"
                        />
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Asset Intelligence Bindings & Live Asset Substitution */}
              <div className="p-3 rounded-xl bg-black/25 border border-white/10 space-y-2 text-[11px]">
                <div className="flex items-center justify-between font-bold text-amber-200">
                  <span className="flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>
                      {t('ربط ذكاء الأصول البصرية', 'Asset Intelligence Resolution')} (
                      {compiledProject.assetQueue.length} items)
                    </span>
                  </span>
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {compiledProject.scenes.flatMap((s) => s.assetBindings).slice(0, 8).map((b) => (
                    <div
                      key={`${b.sceneId}_${b.assetRequirementId}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 p-1.5 rounded bg-white/[0.03] border border-white/5 text-[10px]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-cyan-300">[{b.sceneId}]</span>{' '}
                        <span className="text-gray-200">{b.description}</span>
                        <span className="ms-1.5 text-emerald-300 font-mono">
                          ({b.provider ? `${b.provider}${b.rankingScore ? ` #${b.rankingScore}` : ''}` : b.resolutionMode})
                        </span>
                      </div>
                      <input
                        type="text"
                        value={customAssetUrls[b.assetRequirementId] || ''}
                        onChange={(e) =>
                          setCustomAssetUrls((prev) => ({
                            ...prev,
                            [b.assetRequirementId]: e.target.value,
                          }))
                        }
                        onBlur={() => plan && runCompilePlan(plan)}
                        placeholder={b.matchedUserAssetId ? `Replace ${b.matchedUserAssetId} URL...` : 'Attach asset URL...'}
                        className="w-full sm:w-44 rounded bg-[#080E18] border border-white/15 px-1.5 py-0.5 text-[10px] text-white font-mono"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Synchronized Audio Timeline Manifest */}
              <div className="p-3 rounded-xl bg-black/25 border border-white/10 space-y-1.5 text-[10px]">
                <div className="font-bold text-emerald-300 flex items-center gap-1.5 text-[11px]">
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{t('مزامنة الصوت والمؤثرات', 'Synchronized Audio Cue Timeline')}</span>
                </div>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {compiledProject.audioTimelineManifest.sceneAudioSpecs.map((au) => (
                    <div key={au.sceneId} className="text-gray-300 font-mono">
                      <span className="text-cyan-300">
                        S{au.sceneNumber} [{au.startTimeSec}s-{au.endTimeSec}s]:
                      </span>{' '}
                      <span>
                        VO={au.narration.hasVoiceover ? `"${au.narration.spokenScript.slice(0, 60)}..."` : 'none'}
                      </span>{' '}
                      <span className="text-amber-300">
                        • SFX={au.soundEffects.length} • MusicLvl={au.musicCue.energyLevel}/10
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Official Studio Canvas Export Launcher (Single Official Export Pipeline) */}
              <div
                data-testid="creative-brain-official-export-card"
                className="p-3 rounded-xl bg-gradient-to-br from-cyan-500/10 via-[#081220] to-blue-500/10 border border-cyan-400/30 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-white">
                  <span className="flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-cyan-300" />
                    <span>{t('تصدير الفيديو النهائي (محرك الاستوديو الموحد)', 'Export Final Video (Official Studio Pipeline)')}</span>
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${
                      liveDirector.exportReadiness.status === 'ready'
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                        : liveDirector.exportReadiness.status === 'ready_with_warnings'
                          ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                          : 'bg-red-500/20 text-red-200 border-red-400/40'
                    }`}
                  >
                    {liveDirector.exportReadiness.status === 'ready'
                      ? t('جاهز للتصدير', 'Ready to Export')
                      : liveDirector.exportReadiness.status === 'ready_with_warnings'
                        ? t('جاهز مع تنبيهات', 'Ready with Notices')
                        : t('عوائق قبل التصدير', 'Export Blockers')}
                  </span>
                </div>

                {liveDirector.exportReadiness.criticalBlockers.length > 0 && (
                  <ul className="list-disc ps-4 text-[10px] text-red-200 space-y-0.5">
                    {liveDirector.exportReadiness.criticalBlockers.slice(0, 3).map((b, i) => (
                      <li key={`exp_blk_${i}`}>{b.message}</li>
                    ))}
                  </ul>
                )}

                <button
                  type="button"
                  data-testid="creative-brain-official-export-btn"
                  disabled={studio.videoTrackItems.length === 0}
                  onClick={() => studio.handleExportClick()}
                  className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('تصدير MP4 عبر الاستوديو', 'Export MP4 via Official Studio Exporter')}</span>
                </button>
              </div>

              {/* Native Timeline Readiness & Apply Workflow */}
              {timelineApplyCard}
            </div>
          )}
        </div>
      )}

      {(!plan || !compiledProject || !activeDocument) && timelineApplyCard}

      {/* Allow importing a previously saved CreativeProductionPlan JSON even before running V4 Pro */}
      {!plan && (
        <div className="flex justify-end">
          <label className="py-1.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer">
            <FileUp className="w-3.5 h-3.5" />
            <span>{t('استيراد خطة V4 Pro جاهزة (JSON)', 'Import Saved Creative Plan JSON')}</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportPlanJson}
              className="hidden"
            />
          </label>
        </div>
      )}
    </div>
  );
}

export default AICreativeBrainView;
