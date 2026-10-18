import React, { useState } from 'react';
import {
  ThumbnailScene,
  ThumbnailLayer,
  ThumbnailTextLayer,
  ThumbnailGraphicLayer,
  ThumbnailLightingLayer,
  ThumbnailCreativeBrief,
  ThumbnailCreativeConcept,
  ThumbnailStyleCategory,
  AIFeedbackSuggestion,
} from '@/types/thumbnail-studio';
import {
  CREATOR_TYPOGRAPHY_PRESETS,
  applyTypographyPresetToLayer,
  createDefaultTextLayer,
  createDefaultGraphicLayer,
  createDefaultLightingLayer,
  formatArabicHeadline,
  NEGATIVE_SPACE_LEFT_X,
} from '@/lib/thumbnail-presets';
import {
  THUMBNAIL_FONTS,
  AVAILABLE_FONTS,
  ensureFontLoaded,
  getFontLoadingStatus,
  subscribeFontStatus,
} from '@/lib/thumbnail-fonts';
import {
  Sparkles,
  Type,
  Sun,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Wand2,
  Trash2,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  ArrowUp,
  ArrowDown,
  Palette,
  Sliders,
  Maximize2,
  RefreshCw,
  Zap,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface ThumbnailSidebarProps {
  scene: ThumbnailScene;
  activeLayerId: string | null;
  onSelectLayer: (layerId: string | null) => void;
  onUpdateLayer: (layerId: string, updates: Partial<ThumbnailLayer>) => void;
  onUpdateBackground: (updates: Partial<ThumbnailScene['background']>) => void;
  onAddLayer: (layer: ThumbnailLayer) => void;
  onDeleteLayer: (layerId: string) => void;
  onDuplicateLayer: (layerId: string) => void;
  onReorderLayer: (layerId: string, direction: 'up' | 'down') => void;
  onApplySceneProposal: (layoutType: string) => void;
  onApplyArtDirection?: (brief: ThumbnailCreativeBrief) => void;
  onSelectConcept?: (concept: ThumbnailCreativeConcept) => void;
  activeConceptId?: string | null;
  projectId: string;
  projectTitle: string;
  videoTrackItems?: any[];
  project?: any;
}

type TabType = 'ai' | 'typography' | 'lighting' | 'elements' | 'feedback';

export const ThumbnailSidebar: React.FC<ThumbnailSidebarProps> = ({
  scene,
  activeLayerId,
  onSelectLayer,
  onUpdateLayer,
  onUpdateBackground,
  onAddLayer,
  onDeleteLayer,
  onDuplicateLayer,
  onReorderLayer,
  onApplySceneProposal,
  onApplyArtDirection,
  onSelectConcept,
  activeConceptId,
  projectId,
  projectTitle,
  videoTrackItems = [],
  project,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('ai');

  // Font status listener for UI readiness indicators
  const [, setFontUpdateTick] = useState(0);
  React.useEffect(() => {
    return subscribeFontStatus(() => setFontUpdateTick((t) => t + 1));
  }, []);

  // AI Brief Generation State
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [creativeBrief, setCreativeBrief] = useState<ThumbnailCreativeBrief | null>(null);
  const [aiHeadlines, setAiHeadlines] = useState<string[]>([]);
  const [imagePrompt, setImagePrompt] = useState<string>('');
  const [selectedStyle, setSelectedStyle] = useState<ThumbnailStyleCategory>('cinematic');
  const [isGeneratingArtwork, setIsGeneratingArtwork] = useState(false);

  // Active layer
  const activeLayer = scene.layers.find((l) => l.id === activeLayerId) || null;
  const isTextLayer = activeLayer?.type === 'text';
  const textLayer = isTextLayer ? (activeLayer as ThumbnailTextLayer) : null;
  const isGraphicLayer = activeLayer?.type === 'graphic';
  const graphicLayer = isGraphicLayer ? (activeLayer as ThumbnailGraphicLayer) : null;
  const isLightingLayer = activeLayer?.type === 'lighting';
  const lightingLayer = isLightingLayer ? (activeLayer as ThumbnailLightingLayer) : null;

  // ─────────────────────────────────────────────────────────────
  // HANDLER: GENERATE AI CREATIVE BRIEF & HEADLINES
  // ─────────────────────────────────────────────────────────────
  const handleAnalyzeVideo = async () => {
    setIsAnalyzing(true);
    const toastId = toast.loading('جاري تحليل محتوى وتفريغ الفيديو بالذكاء الاصطناعي...');

    try {
      // Gather available context from videoTrackItems and project
      let transcriptText = '';
      if (videoTrackItems && videoTrackItems.length > 0) {
        transcriptText = videoTrackItems
          .map((item: any) => item.text || item.transcript || item.content || '')
          .filter(Boolean)
          .join(' ');
      }
      if (!transcriptText && project?.transcript) {
        transcriptText = typeof project.transcript === 'string'
          ? project.transcript
          : JSON.stringify(project.transcript);
      }

      const res = await fetch('/api/ai/thumbnail/brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          projectTitle: projectTitle || project?.title || 'فيديو جديد',
          transcriptText: transcriptText.slice(0, 3000),
          auditFeedback: project?.audit || project?.directorFeedback,
          projectContext: {
            title: projectTitle || project?.title,
            description: project?.description,
            trackItemsCount: videoTrackItems.length,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to analyze video');
      }

      setCreativeBrief(data.creativeBrief);
      const headlines =
        data.headlineOptions ||
        data.creativeBrief?.suggestedHeadlines ||
        (data.creativeBrief?.suggestedHeadline ? [data.creativeBrief.suggestedHeadline] : []);
      setAiHeadlines(headlines.filter(Boolean));
      setImagePrompt(
        data.creativeBrief?.imagePrompt ||
        data.imagePrompt ||
        data.creativeBrief?.textFreeArtworkPrompt ||
        ''
      );
      if (data.creativeBrief?.styleCategory) {
        setSelectedStyle(data.creativeBrief.styleCategory);
      }

      // Automatically apply the AI art-directed composition to the canvas scene!
      if (onApplyArtDirection && data.creativeBrief) {
        onApplyArtDirection(data.creativeBrief);
      }

      toast.success('تم تحليل الفيديو وتطبيق الإخراج الفني الذكي على التصميم بنجاح!', { id: toastId });
    } catch (err: any) {
      console.error('Failed to generate creative brief:', err);
      toast.error('تعذر تحليل الفيديو: ' + (err.message || 'خطأ غير معروف'), { id: toastId });
    } finally {
      setIsAnalyzing(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // HANDLER: GENERATE TEXT-FREE ARTWORK (FLUX.2)
  // ─────────────────────────────────────────────────────────────
  const handleGenerateArtwork = async () => {
    const promptToUse = imagePrompt.trim();
    if (!promptToUse) {
      toast.error('يرجى إدخال وصف الصورة الفنية أو الضغط على تحليل الفيديو أولاً');
      return;
    }

    setIsGeneratingArtwork(true);
    const toastId = toast.loading('جاري رسم الخلفية الفنية الخالية من النصوص عبر الذكاء الاصطناعي...');

    try {
      // Structure the prompt with strict layout awareness:
      // 1. Single solo person on the right third of the frame
      // 2. Clean dark atmospheric negative space on the left 45% for typography
      // 3. Negative instructions against duplicates, clones, and baked text
      const structuredPrompt = `${promptToUse}, single solo primary individual person only strictly on the right side of the frame, clean dark atmospheric empty negative space on the left 45% of the canvas with no people and no objects, cinematic studio lighting, 8k professional YouTube thumbnail photography, absolutely no duplicate people, no cloned faces, no twin figures, completely blank text-free background, no words, no letters, no logos`;

      const res = await fetch('/api/ai/editing/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          prompt: structuredPrompt,
          aspectRatio: '16:9',
          style: selectedStyle,
          width: 1344,
          height: 768,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to generate image');
      }

      // Update background URL while preserving all existing typography and layers!
      onUpdateBackground({
        imageUrl: data.url,
        brightness: 105,
        contrast: 110,
        saturation: 115,
        vignette: 0.35,
        darkenBehindText: true,
      });

      toast.success('تم توليد الخلفية الفنية وتركيبها بنجاح مع الحفاظ على الطبقات!', { id: toastId });
    } catch (err: any) {
      console.error('Failed to generate thumbnail artwork:', err);
      toast.error('فشل توليد الخلفية: ' + (err.message || 'خطأ في الشبكة'), { id: toastId });
    } finally {
      setIsGeneratingArtwork(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // HANDLER: APPLY SUGGESTED HEADLINE
  // ─────────────────────────────────────────────────────────────
  const handleApplyHeadline = (headline: string) => {
    // Find headline text layer or create one
    const existingHeadline = scene.layers.find(
      (l) => l.type === 'text' && (l.id.includes('headline') || l.zIndex >= 10)
    ) as ThumbnailTextLayer | undefined;

    const { text: formatted, fontSize } = formatArabicHeadline(headline, 490);
    const lineCount = formatted.split('\n').length;

    if (existingHeadline) {
      const isDark =
        !existingHeadline.fillColor ||
        existingHeadline.fillColor === '#000000' ||
        existingHeadline.fillColor === '#000' ||
        existingHeadline.fillColor === 'black';

      const updates: Partial<ThumbnailTextLayer> = {
        text: formatted,
        fontSize,
        width: 490,
        textAlign: 'right',
        direction: 'rtl',
        fontFamily: existingHeadline.fontFamily || 'Cairo',
        fontWeight: existingHeadline.fontWeight || 800,
        strokeColor: '#000000',
        strokeWidth: Math.min(5, Math.max(2, existingHeadline.strokeWidth || 4)),
        shadowColor: 'rgba(0, 0, 0, 0.95)',
        shadowBlur: Math.min(20, Math.max(12, existingHeadline.shadowBlur || 16)),
        shadowOffsetY: 6,
      };

      if (isDark) {
        updates.fillColor = '#FFDE00';
      }

      onUpdateLayer(existingHeadline.id, updates);
      onSelectLayer(existingHeadline.id);

      // Adjust subordinate subtitle position so it does not overlap the multiline headline
      const headlineBottom = (existingHeadline.y || 320) + (lineCount * (fontSize * 1.15)) / 2;
      const existingSubtitle = scene.layers.find(
        (l) =>
          l.type === 'text' &&
          l.id !== existingHeadline.id &&
          (l.id.includes('subtitle') || l.id.includes('secondary'))
      );
      if (existingSubtitle && existingSubtitle.y < headlineBottom + 30) {
        onUpdateLayer(existingSubtitle.id, {
          y: Math.min(650, Math.round(headlineBottom + 40)),
        });
      }
    } else {
      const newLayer = createDefaultTextLayer(headline, 310, 320, fontSize);
      onAddLayer(newLayer);
      onSelectLayer(newLayer.id);
    }

    // Ensure background has darkening behind text
    if (!scene.background.darkenBehindText) {
      onUpdateBackground({ darkenBehindText: true });
    }

    toast.success('تم تطبيق وتنسيق العنوان الذكي وضبط الهرم البصري!');
  };

  // ─────────────────────────────────────────────────────────────
  // REAL-TIME AI AUDIT SUGGESTIONS
  // ─────────────────────────────────────────────────────────────
  const auditSuggestions: AIFeedbackSuggestion[] = React.useMemo(() => {
    const list: AIFeedbackSuggestion[] = [];

    const textLayers = scene.layers.filter((l) => l.type === 'text') as ThumbnailTextLayer[];
    const mainText = textLayers.find((l) => l.id.includes('headline') || l.zIndex >= 10) || textLayers[0];
    const subtitleText = textLayers.find((l) => l.id !== mainText?.id);

    // Check 1: Headline placement overlapping subject on right side (for subject_right_text_left standard)
    if (mainText && (mainText.x > 560 || mainText.x + (mainText.width || 490) / 2 > 680)) {
      list.push({
        id: 'headline-overlap-subject',
        title: 'العنوان يتداخل مع موضوع/شخصية الفيديو (Subject Overlap)',
        description: 'الموضوع الرئيسي يقع في الجانب الأيمن. وضع العنوان في الجانب الأيسر (الـ 40-45% المخصصة) يحفظ وجه الشخصية ويزيد جاذبية الصورة.',
        type: 'warning',
        actionLabel: 'نقل العنوان لمنطقة النصوص اليسرى',
        autoFixAction: () => {
          onUpdateLayer(mainText.id, {
            x: 310,
            y: 315,
            width: 490,
            textAlign: 'right',
            direction: 'rtl',
          });
        },
      });
    }

    // Check 2: Low-contrast or dark headline
    const isDarkColor = (color?: string) => {
      if (!color) return false;
      const lower = color.toLowerCase();
      return (
        lower === '#000000' ||
        lower === '#000' ||
        lower === '#111111' ||
        lower === '#1a1a1a' ||
        lower === 'black' ||
        lower.startsWith('rgba(0,0,0') ||
        lower.startsWith('rgb(0,0,0')
      );
    };

    if (mainText && (isDarkColor(mainText.fillColor) || (mainText.strokeWidth || 0) < 4)) {
      list.push({
        id: 'headline-contrast',
        title: 'تباين العنوان منخفض أو داكن (Low Contrast Text)',
        description: 'استخدام ألوان داكنة بدون إطار بارز يجعل العنوان غير مقروء على شاشات الهواتف. يُنصح باللون الأصفر/الأبيض مع تحديد أسود سميك.',
        type: 'warning',
        actionLabel: 'تطبيق ألوان عالية التباين (أصفر + إطار أسود)',
        autoFixAction: () => {
          onUpdateLayer(mainText.id, {
            fillColor: '#FFDE00',
            strokeColor: '#000000',
            strokeWidth: 4,
            shadowColor: 'rgba(0, 0, 0, 0.95)',
            shadowBlur: 16,
            shadowOffsetX: 0,
            shadowOffsetY: 6,
          });
          onUpdateBackground({ darkenBehindText: true });
        },
      });
    }

    // Check 3: Text Bounds / Edge Clipping
    if (mainText) {
      const halfW = (mainText.width || 490) / 2;
      const isClipping =
        mainText.x - halfW < 20 ||
        mainText.x + halfW > 1260 ||
        mainText.y < 50 ||
        mainText.y > 670;

      if (isClipping) {
        list.push({
          id: 'headline-edge-clipping',
          title: 'النص قريب جداً من حواف الشاشة (Edge Clipping)',
          description: 'تأكد من ترك هوامش مريحة حول النص حتى لا يقتطع عند تصغير الصورة المصغرة في تطبيق يوتيوب.',
          type: 'warning',
          actionLabel: 'إعادة توسيط النص داخل منطقة الأمان',
          autoFixAction: () => {
            onUpdateLayer(mainText.id, { x: 310, y: 315, width: 490 });
          },
        });
      }
    }

    // Check 4: Secondary text competing with main headline
    if (mainText && subtitleText && subtitleText.fontSize >= mainText.fontSize * 0.72) {
      list.push({
        id: 'secondary-text-competition',
        title: 'تنافس بين العنوان الرئيسي والفرعي (Visual Hierarchy)',
        description: 'حجم العنوان الفرعي كبير جداً ويشتت الانتباه عن العنوان الرئيسي. يجب أن يكون أصغر بنسبة 40-50% لتشكيل تسلسل بصري واضح.',
        type: 'improvement',
        actionLabel: 'تصغير العنوان الفرعي لضبط الهرم البصري',
        autoFixAction: () => {
          onUpdateLayer(subtitleText.id, {
            fontSize: Math.round(mainText.fontSize * 0.5),
            strokeWidth: 6,
          });
        },
      });
    }

    // Check 5: Darken Behind Text / Background Separation
    if (!scene.background.darkenBehindText) {
      list.push({
        id: 'darken-behind-text-missing',
        title: 'تدرج التباين الخلفي غير مفعل (Background Separation)',
        description: 'تفعيل التدرج السينمائي الداكن في يسار الشاشة يفصل النصوص بامتياز دون التأثير على إضاءة بطل الفيديو في اليمين.',
        type: 'improvement',
        actionLabel: 'تفعيل التدرج السينمائي الذكي',
        autoFixAction: () => {
          onUpdateBackground({ darkenBehindText: true, vignette: 0.35 });
        },
      });
    }

    // Check 6: Headline Length
    if (mainText && mainText.text.length > 32) {
      list.push({
        id: 'headline-length',
        title: 'العنوان طويل جداً (Too Long)',
        description: 'عناوين اليوتيوب المصغرة الفعالة تتكون من 2 إلى 4 كلمات قوية لجذب النقرات في ثانية واحدة.',
        type: 'warning',
        actionLabel: 'إعادة صياغة وتوزيع السطور تلقائياً',
        autoFixAction: () => {
          const { text: formatted, fontSize } = formatArabicHeadline(mainText.text);
          onUpdateLayer(mainText.id, { text: formatted, fontSize, width: 490 });
        },
      });
    }

    // Check 7: YouTube Safe Zone Collision (bottom-right timestamp 12:45)
    const bottomCollisionLayers = scene.layers.filter(
      (l) => l.x > 800 && l.y > 520
    );
    if (bottomCollisionLayers.length > 0) {
      list.push({
        id: 'timestamp-collision',
        title: 'عنصر يقع في منطقة شارة وقت الفيديو (YouTube Timestamp)',
        description: 'اليوتيوب يغطي الركن السفلي الأيمن بشارة مدة الفيديو (12:45). حرك العنصر لليسار أو للأعلى لتجنب حجبه.',
        type: 'warning',
        actionLabel: 'إبعاد العنصر عن شارة الوقت',
        autoFixAction: () => {
          bottomCollisionLayers.forEach((l) => {
            if (l.type === 'text') {
              onUpdateLayer(l.id, { x: 310, y: 470 });
            } else {
              onUpdateLayer(l.id, { y: 440 });
            }
          });
        },
      });
    }

    // Check 8: Generic or Meaningless Placeholder Decorations
    const genericDecorations = scene.layers.filter((l) => {
      if (l.type === 'graphic' && (l as ThumbnailGraphicLayer).shape === 'badge') {
        const lbl = (l as ThumbnailGraphicLayer).label;
        return lbl === 'حصري 2026' || lbl === 'حصري' || lbl === 'جديد';
      }
      return false;
    });

    if (genericDecorations.length > 0) {
      list.push({
        id: 'generic-decorations',
        title: 'شارات ديكورية تلقائية غير مدعومة بالسياق (Generic Clutter)',
        description: 'تحتوي الصورة المصغرة على شارات مثل "حصري 2026" أو زينة عامة بدون سند من محتوى الفيديو، مما يعطي انطباعاً غير احترافي.',
        type: 'warning',
        actionLabel: 'إزالة الشارات التلقائية وتصفية التصميم',
        autoFixAction: () => {
          genericDecorations.forEach((d) => onDeleteLayer(d.id));
        },
      });
    }

    return list;
  }, [scene, onUpdateLayer, onUpdateBackground, onDeleteLayer]);

  return (
    <div className="w-[380px] h-full flex flex-col bg-[#0A1424] border-l border-white/10 shrink-0 text-white select-none">
      {/* ── TOP TABS NAVIGATION ── */}
      <div className="flex items-center justify-between px-2 pt-2 pb-1 border-b border-white/10 bg-[#070E1A]">
        <button
          onClick={() => setActiveTab('ai')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold flex flex-col items-center gap-1 transition-all ${
            activeTab === 'ai'
              ? 'bg-[#00A6FB]/20 text-[#00A6FB] border border-[#00A6FB]/40'
              : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
          title="الذكاء الاصطناعي"
        >
          <Sparkles className="w-4 h-4" />
          <span>AI Studio</span>
        </button>

        <button
          onClick={() => setActiveTab('typography')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold flex flex-col items-center gap-1 transition-all ${
            activeTab === 'typography'
              ? 'bg-[#00A6FB]/20 text-[#00A6FB] border border-[#00A6FB]/40'
              : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
          title="الخطوط والنصوص"
        >
          <Type className="w-4 h-4" />
          <span>النصوص</span>
        </button>

        <button
          onClick={() => setActiveTab('lighting')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold flex flex-col items-center gap-1 transition-all ${
            activeTab === 'lighting'
              ? 'bg-[#00A6FB]/20 text-[#00A6FB] border border-[#00A6FB]/40'
              : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
          title="الإضاءة والمؤثرات"
        >
          <Sun className="w-4 h-4" />
          <span>الإضاءة</span>
        </button>

        <button
          onClick={() => setActiveTab('elements')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold flex flex-col items-center gap-1 transition-all ${
            activeTab === 'elements'
              ? 'bg-[#00A6FB]/20 text-[#00A6FB] border border-[#00A6FB]/40'
              : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
          title="العناصر والطبقات"
        >
          <Layers className="w-4 h-4" />
          <span>الطبقات</span>
        </button>

        <button
          onClick={() => setActiveTab('feedback')}
          className={`flex-1 py-2 rounded-lg text-xs font-bold flex flex-col items-center gap-1 transition-all relative ${
            activeTab === 'feedback'
              ? 'bg-[#00A6FB]/20 text-[#00A6FB] border border-[#00A6FB]/40'
              : 'text-gray-400 hover:text-white hover:bg-white/5'
          }`}
          title="ملاحظات وتدقيق AI"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>تدقيق AI</span>
          {auditSuggestions.length > 0 && (
            <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
          )}
        </button>
      </div>

      {/* ── TAB CONTENT BODY ── */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-5">
        {/* ═════════════════════════════════════════════════════════ */}
        {/* TAB 1: AI STUDIO & WORKFLOW */}
        {/* ═════════════════════════════════════════════════════════ */}
        {activeTab === 'ai' && (
          <div className="space-y-5">
            {/* 1. Video Analysis Action */}
            <div className="bg-[#0D1A30] border border-[#00A6FB]/30 p-3.5 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#00A6FB] flex items-center gap-1.5">
                  <Wand2 className="w-4 h-4" />
                  <span>فهم سياق الفيديو والتفريغ</span>
                </span>
                <span className="text-[10px] bg-[#00A6FB]/20 text-[#00A6FB] px-2 py-0.5 rounded-full font-bold">
                  DeepSeek AI
                </span>
              </div>
              <p className="text-[11px] text-gray-300 leading-relaxed">
                يقوم الذكاء الاصطناعي بقراءة تفريغ الفيديو وعنوانه لتحديد الموضوع الرئيسي ونبرة التشويق وتطبيق الإخراج الفني فوراً.
              </p>
              <button
                onClick={handleAnalyzeVideo}
                disabled={isAnalyzing}
                className="w-full py-2.5 px-3 bg-gradient-to-r from-[#00A6FB] to-[#0077B6] hover:from-[#0096E6] hover:to-[#006699] text-black font-extrabold text-xs rounded-lg transition-all flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
              >
                {isAnalyzing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري تحليل الفيديو وهندسة الإخراج...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>تحليل الفيديو وتطبيق الإخراج الفني الذكي</span>
                  </>
                )}
              </button>
            </div>

            {/* 2. Detected Brief Summary */}
            {creativeBrief && (
              <div className="bg-[#0E1E38]/90 border border-cyan-500/30 p-3.5 rounded-xl space-y-2.5 text-xs shadow-md">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-cyan-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>خطة الإخراج الفني (Art Direction Plan)</span>
                  </span>
                  <span className="text-[10px] bg-cyan-500/20 text-cyan-300 px-2 py-0.5 rounded font-mono font-bold">
                    {creativeBrief.styleCategory || 'cinematic'}
                  </span>
                </div>
                <div className="text-[11px] text-gray-300 leading-relaxed">
                  <strong className="text-white">الموضوع:</strong> {creativeBrief.videoTopic || creativeBrief.topic}
                </div>
                <div className="text-[11px] text-gray-300 leading-relaxed">
                  <strong className="text-white">عنصر الجذب:</strong> {creativeBrief.visualHook || creativeBrief.hook}
                </div>
                {creativeBrief.artDirection?.rationale && (
                  <div className="text-[11px] text-amber-300/90 bg-amber-500/10 p-2 rounded-lg border border-amber-500/20 leading-relaxed">
                    <strong>الرؤية الفنية:</strong> {creativeBrief.artDirection.rationale}
                  </div>
                )}
                {onApplyArtDirection && (
                  <button
                    onClick={() => onApplyArtDirection(creativeBrief)}
                    className="w-full mt-1 py-2 px-3 bg-[#00A6FB]/20 hover:bg-[#00A6FB]/30 border border-[#00A6FB]/50 text-[#00A6FB] font-extrabold text-xs rounded-lg transition-all flex items-center justify-center gap-1.5 shadow"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>إعادة تطبيق الإخراج الفني الذكي بالكامل</span>
                  </button>
                )}
              </div>
            )}

            {/* 2B. MULTIPLE CREATIVE DIRECTIONS (ThumbGen & AI References Pattern) */}
            {creativeBrief?.concepts && creativeBrief.concepts.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                    <span>المسارات الإخراجية المتعددة (Creative Directions)</span>
                  </label>
                  <span className="text-[10px] bg-cyan-500/20 text-cyan-300 px-2 py-0.5 rounded-full font-bold">
                    3 مسارات متباينة
                  </span>
                </div>

                <div className="space-y-2">
                  {creativeBrief.concepts.map((concept) => {
                    const isSelected = activeConceptId === concept.id;
                    return (
                      <div
                        key={concept.id}
                        className={`p-3 rounded-xl border transition-all text-xs ${
                          isSelected
                            ? 'bg-[#102342] border-[#00A6FB] shadow-lg shadow-[#00A6FB]/10'
                            : 'bg-[#0A1424] border-white/10 hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-white text-xs">{concept.title}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-gray-300 font-mono">
                              {concept.styleCategory}
                            </span>
                          </div>
                          {isSelected && (
                            <span className="text-[10px] bg-[#00A6FB] text-black font-extrabold px-1.5 py-0.5 rounded flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>المسار النشط</span>
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-gray-300 mb-2 leading-relaxed">
                          {concept.description}
                        </p>

                        <div className="flex items-center justify-between text-[11px] text-gray-400 mb-2.5 bg-black/25 p-2 rounded-lg">
                          <span className="truncate max-w-[210px]">
                            <strong className="text-gray-300">العنوان المقترح:</strong> &quot;{concept.headline}&quot;
                          </span>
                          <div className="flex items-center gap-1">
                            {concept.colorPalette.map((c, i) => (
                              <span
                                key={i}
                                className="w-3 h-3 rounded-full border border-black/50"
                                style={{ backgroundColor: c }}
                                title={c}
                              />
                            ))}
                          </div>
                        </div>

                        <button
                          onClick={() => {
                            if (onSelectConcept) {
                              onSelectConcept(concept);
                            }
                            setImagePrompt(concept.imagePrompt);
                            setSelectedStyle(concept.styleCategory);
                            toast.success(`تم اختيار مسار: ${concept.title}`);
                          }}
                          className={`w-full py-1.5 px-3 rounded-lg font-bold text-xs transition-all flex items-center justify-center gap-1.5 ${
                            isSelected
                              ? 'bg-[#00A6FB]/25 text-[#00A6FB] border border-[#00A6FB]/50'
                              : 'bg-white/5 hover:bg-white/10 text-gray-200 border border-white/10'
                          }`}
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>{isSelected ? 'المسار محدد حالياً (تحديث التكوين)' : 'اختيار وتطبيق تكوين هذا المسار'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3. AI Suggested Headlines */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-200 flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 text-amber-400" />
                <span>عناوين مقترحة عالية النقر (High CTR Headlines)</span>
              </label>
              {aiHeadlines.length > 0 ? (
                <div className="space-y-1.5">
                  {aiHeadlines.map((hl, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleApplyHeadline(hl)}
                      className="w-full p-2.5 bg-[#0F223D] hover:bg-[#152B4D] border border-white/10 hover:border-amber-400/50 rounded-lg text-right text-xs font-bold text-white transition-all flex items-center justify-between group"
                    >
                      <span className="text-amber-300 text-[11px] group-hover:translate-x-1 transition-transform">
                        تطبيق
                      </span>
                      <span className="truncate pr-2 font-black">{hl}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="p-3 bg-white/5 border border-dashed border-white/10 rounded-lg text-center text-xs text-gray-400">
                  اضغط على زر &quot;تحليل الفيديو&quot; أعلاه لاقتراح 3 عناوين احترافية فوراً
                </div>
              )}
            </div>

            {/* 4. Text-Free Visual Artwork Generation */}
            <div className="space-y-3 bg-[#081220] p-3.5 rounded-xl border border-white/10">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-200 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-purple-400" />
                  <span>توليد الخلفية الفنية (بدون نصوص)</span>
                </label>
                <span className="text-[10px] text-gray-400">FLUX.2 16:9</span>
              </div>

              {/* Style selector */}
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'cinematic', label: 'سينمائي' },
                  { id: 'gaming', label: 'ألعاب' },
                  { id: 'technology', label: 'تقني' },
                  { id: 'business', label: 'أعمال' },
                  { id: 'educational', label: 'تعليمي' },
                  { id: 'reaction', label: 'ردة فعل' },
                  { id: 'dramatic_vlog', label: 'درامي' },
                ].map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSelectedStyle(s.id as ThumbnailStyleCategory)}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-bold transition-all border ${
                      selectedStyle === s.id
                        ? 'bg-purple-900/40 border-purple-500 text-purple-300'
                        : 'bg-white/5 border-white/5 text-gray-400 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {/* Prompt textarea */}
              <textarea
                value={imagePrompt}
                onChange={(e) => setImagePrompt(e.target.value)}
                placeholder="وصف المشهد الفني (مثال: رجل مصدوم مع إضاءة نيون زرقاء ومساحة فارغة على اليمين...)"
                rows={3}
                className="w-full p-2.5 bg-[#030914] border border-white/10 rounded-lg text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#00A6FB] resize-none"
              />

              <button
                onClick={handleGenerateArtwork}
                disabled={isGeneratingArtwork}
                className="w-full py-2.5 px-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-extrabold text-xs rounded-lg transition-all flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
              >
                {isGeneratingArtwork ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري التوليد عبر الذكاء الاصطناعي...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>توليد وتطبيق الخلفية الفنية</span>
                  </>
                )}
              </button>
            </div>

            {/* 5. 1-Click AI Layout Archetypes */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-200">
                توزيعات التكوين الجاهزة (Composition Archetypes)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => onApplySceneProposal('subject_right_text_left')}
                  className="p-2.5 bg-[#0D1A30] hover:bg-[#132545] border border-white/10 hover:border-[#00A6FB] rounded-lg text-right text-xs transition-all"
                >
                  <div className="font-bold text-white mb-0.5">شخصية يمين + عنوان يسار</div>
                  <div className="text-[10px] text-gray-400">التوزيع القياسي الأكثر تفاعلاً لليوتيوب</div>
                </button>

                <button
                  onClick={() => onApplySceneProposal('split_focus')}
                  className="p-2.5 bg-[#0D1A30] hover:bg-[#132545] border border-white/10 hover:border-[#00A6FB] rounded-lg text-right text-xs transition-all"
                >
                  <div className="font-bold text-white mb-0.5">انقسام درامي</div>
                  <div className="text-[10px] text-gray-400">موضوعين أو مقارنة + شارة وسيطة</div>
                </button>

                <button
                  onClick={() => onApplySceneProposal('center_punch')}
                  className="p-2.5 bg-[#0D1A30] hover:bg-[#132545] border border-white/10 hover:border-[#00A6FB] rounded-lg text-right text-xs transition-all"
                >
                  <div className="font-bold text-white mb-0.5">مركز الصدمة</div>
                  <div className="text-[10px] text-gray-400">موضوع مركز + عنوان عريض بالأسفل</div>
                </button>

                <button
                  onClick={() => onApplySceneProposal('neon_tech')}
                  className="p-2.5 bg-[#0D1A30] hover:bg-[#132545] border border-white/10 hover:border-[#00A6FB] rounded-lg text-right text-xs transition-all"
                >
                  <div className="font-bold text-white mb-0.5">نيون وتكنولوجيا</div>
                  <div className="text-[10px] text-gray-400">توهج سماوي + خط هندسي حاد</div>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════ */}
        {/* TAB 2: TYPOGRAPHY & PRESETS */}
        {/* ═════════════════════════════════════════════════════════ */}
        {activeTab === 'typography' && (
          <div className="space-y-5">
            {/* 1. Creator Typography Presets */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-200 flex items-center justify-between">
                <span>نماذج النصوص الاحترافية (Creator Presets)</span>
                <span className="text-[10px] text-cyan-400">7 قوالب معتمدة</span>
              </label>
              <div className="grid grid-cols-1 gap-1.5 max-h-52 overflow-y-auto custom-scrollbar p-1 bg-black/20 rounded-xl border border-white/5">
                {CREATOR_TYPOGRAPHY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => {
                      if (textLayer) {
                        const updated = applyTypographyPresetToLayer(textLayer, preset);
                        onUpdateLayer(textLayer.id, updated);
                        toast.success(`تم تطبيق نمط: ${preset.name}`);
                      } else {
                        // Create new text layer with preset inside the reserved left text area
                        const newLayer = createDefaultTextLayer('عنوان جديد', 310, 315, 78);
                        const styledLayer = applyTypographyPresetToLayer(newLayer, preset);
                        onAddLayer(styledLayer);
                        onSelectLayer(styledLayer.id);
                        toast.success(`تمت إضافة طبقة بنمط: ${preset.name}`);
                      }
                    }}
                    className="p-2 bg-[#0E1A2C] hover:bg-[#142640] border border-white/10 hover:border-cyan-400/50 rounded-lg text-right transition-all flex items-center justify-between group"
                  >
                    <span className="text-[10px] text-gray-400 group-hover:text-cyan-300">
                      تطبيق
                    </span>
                    <div className="text-right">
                      <div className="text-xs font-extrabold text-white">{preset.name}</div>
                      <div className="text-[10px] text-gray-400">{preset.description}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Text Layer Editor (If text selected) */}
            {textLayer ? (
              <div className="space-y-3 bg-[#081220] p-3.5 rounded-xl border border-white/10">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-cyan-400">تعديل النص المحدد</span>
                  <button
                    onClick={() => onDeleteLayer(textLayer.id)}
                    className="text-red-400 hover:text-red-300 p-1"
                    title="حذف الطبقة"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Text Content */}
                <div>
                  <label className="text-[11px] text-gray-400 block mb-1">محتوى النص (سطر جديد بالـ Enter)</label>
                  <textarea
                    value={textLayer.text}
                    onChange={(e) => onUpdateLayer(textLayer.id, { text: e.target.value })}
                    rows={2}
                    className="w-full p-2 bg-[#030914] border border-white/10 rounded-lg text-sm font-bold text-white focus:outline-none focus:border-[#00A6FB] resize-none text-right"
                  />
                </div>

                {/* Visual Font Family Selector with Real Arabic Specimen & Readiness Model */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] text-gray-300 font-bold flex items-center gap-1.5">
                      <Type className="w-3.5 h-3.5 text-cyan-400" />
                      <span>نوع الخط العربي والتشكيل (Font Family)</span>
                    </label>
                    <span className="text-[10px] text-cyan-400 font-mono font-bold bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-800/40">
                      {textLayer.fontFamily || 'Cairo'}
                    </span>
                  </div>

                  {/* Interactive Font Cards Grid with Live Specimen */}
                  <div className="space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar p-1.5 bg-black/35 rounded-xl border border-white/5">
                    {THUMBNAIL_FONTS.map((font) => {
                      const isSelected = (textLayer.fontFamily || 'Cairo') === font.family;
                      const currentWeight = Number(textLayer.fontWeight) || font.defaultWeight;
                      const status = getFontLoadingStatus(font.family, currentWeight);

                      return (
                        <button
                          key={font.family}
                          type="button"
                          onClick={() => {
                            const targetWeight = font.weights.includes(currentWeight)
                              ? currentWeight
                              : font.defaultWeight;
                            // 1. Trigger font load verification in document.fonts
                            ensureFontLoaded(font.family, targetWeight);
                            // 2. Apply font family to the actual text layer while preserving all other styles
                            onUpdateLayer(textLayer.id, {
                              fontFamily: font.family,
                              fontWeight: targetWeight,
                            });
                            toast.success(`تم تفعيل خط: ${font.name}`);
                          }}
                          className={`w-full p-2 rounded-lg border text-right transition-all flex flex-col gap-1 group ${
                            isSelected
                              ? 'bg-[#102544] border-cyan-400 shadow-md shadow-cyan-500/10'
                              : 'bg-[#0B1728] border-white/5 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  status === 'loading'
                                    ? 'bg-amber-400 animate-ping'
                                    : status === 'error'
                                    ? 'bg-red-400'
                                    : 'bg-emerald-400'
                                }`}
                                title={
                                  status === 'loading'
                                    ? 'جاري تحميل الخط...'
                                    : status === 'error'
                                    ? 'تعذر جلب ملف الخط - يعمل عبر الخط البديل'
                                    : 'الخط مفعل وجاهز'
                                }
                              />
                              <span className="font-extrabold text-white text-[11px]">{font.name}</span>
                              <span className="text-[9px] px-1.5 py-0.2 rounded bg-white/10 text-gray-300 font-mono">
                                {font.language}
                              </span>
                            </div>

                            {isSelected && (
                              <span className="text-[10px] text-cyan-300 font-extrabold flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-cyan-400" />
                                <span>الخط النشط</span>
                              </span>
                            )}
                          </div>

                          {/* Live Arabic Letterform Specimen */}
                          <div
                            style={{
                              fontFamily: `"${font.family}", "Cairo", sans-serif`,
                              fontWeight: font.defaultWeight,
                              direction: font.language === 'عربي' ? 'rtl' : 'ltr',
                            }}
                            className="text-sm font-bold text-amber-300/90 py-0.5 truncate select-none leading-relaxed"
                          >
                            {font.sampleText}
                          </div>

                          <div className="text-[10px] text-gray-400 leading-tight truncate">
                            {font.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Font Size & Weight */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">
                      الحجم: {textLayer.fontSize}px
                    </label>
                    <input
                      type="range"
                      min={28}
                      max={140}
                      value={textLayer.fontSize}
                      onChange={(e) => onUpdateLayer(textLayer.id, { fontSize: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">
                      السُمك (Weight)
                    </label>
                    <select
                      value={textLayer.fontWeight || 800}
                      onChange={(e) => onUpdateLayer(textLayer.id, { fontWeight: Number(e.target.value) })}
                      className="w-full p-1.5 bg-[#030914] border border-white/10 rounded-lg text-xs text-white"
                    >
                      <option value={600}>Semi-Bold 600</option>
                      <option value={700}>Bold 700</option>
                      <option value={800}>Extra Bold 800</option>
                      <option value={900}>Black 900</option>
                    </select>
                  </div>
                </div>

                {/* Color Fill & Gradient */}
                <div>
                  <label className="text-[11px] text-gray-400 block mb-1">لون النص أو التدرج</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={textLayer.fillColor || '#FFFFFF'}
                      onChange={(e) =>
                        onUpdateLayer(textLayer.id, {
                          fillColor: e.target.value,
                          gradientFill: undefined,
                        })
                      }
                      className="w-8 h-8 rounded border-0 cursor-pointer bg-transparent"
                    />
                    <button
                      onClick={() =>
                        onUpdateLayer(textLayer.id, {
                          gradientFill: { start: '#FFE600', end: '#FF8800', angle: 90 },
                        })
                      }
                      className="text-[11px] px-2.5 py-1 bg-gradient-to-r from-amber-400 to-orange-500 text-black font-extrabold rounded"
                    >
                      تدرج ذهبي
                    </button>
                    <button
                      onClick={() =>
                        onUpdateLayer(textLayer.id, {
                          gradientFill: { start: '#00F0FF', end: '#0072FF', angle: 90 },
                        })
                      }
                      className="text-[11px] px-2.5 py-1 bg-gradient-to-r from-cyan-400 to-blue-600 text-black font-extrabold rounded"
                    >
                      تدرج نيون
                    </button>
                    {textLayer.gradientFill && (
                      <button
                        onClick={() => onUpdateLayer(textLayer.id, { gradientFill: undefined })}
                        className="text-[10px] text-gray-400 hover:text-white"
                      >
                        إلغاء التدرج
                      </button>
                    )}
                  </div>
                </div>

                {/* Stroke / Outline */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">
                      سمك الإطار (Stroke): {textLayer.strokeWidth || 0}px <span className="text-[9px] text-gray-500">(2-4px مقترح)</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={8}
                      value={textLayer.strokeWidth || 0}
                      onChange={(e) => onUpdateLayer(textLayer.id, { strokeWidth: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">لون الإطار</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={textLayer.strokeColor || '#000000'}
                        onChange={(e) => onUpdateLayer(textLayer.id, { strokeColor: e.target.value })}
                        className="w-7 h-7 rounded border-0 cursor-pointer bg-transparent"
                      />
                      <span className="text-[11px] font-mono text-gray-400">
                        {textLayer.strokeColor || '#000000'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Glow & Shadow */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">
                      توهج نيون (Glow): {textLayer.glowRadius || 0}px
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={textLayer.glowRadius || 0}
                      onChange={(e) =>
                        onUpdateLayer(textLayer.id, {
                          glowRadius: Number(e.target.value),
                          glowColor: textLayer.glowColor || '#00F0FF',
                        })
                      }
                      className="w-full accent-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">ظل (Shadow Blur): {textLayer.shadowBlur || 0}px</label>
                    <input
                      type="range"
                      min={0}
                      max={35}
                      value={textLayer.shadowBlur || 0}
                      onChange={(e) =>
                        onUpdateLayer(textLayer.id, {
                          shadowBlur: Number(e.target.value),
                          shadowColor: 'rgba(0,0,0,0.95)',
                          shadowOffsetY: 6,
                        })
                      }
                      className="w-full accent-cyan-400"
                    />
                  </div>
                </div>

                {/* Text Alignment & Layout Placement Shortcuts */}
                <div>
                  <label className="text-[11px] text-gray-400 block mb-1">المحاذاة والموضع (Snapping Alignment)</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      onClick={() => onUpdateLayer(textLayer.id, { x: NEGATIVE_SPACE_LEFT_X, y: 320 })}
                      className="py-1 px-2 bg-white/5 hover:bg-[#00A6FB]/20 border border-white/10 hover:border-[#00A6FB]/50 rounded text-[10px] text-gray-200 hover:text-white transition-colors"
                      title="محاذاة لمنطقة النصوص اليسرى القياسية"
                    >
                      منطقة النصوص
                    </button>
                    <button
                      onClick={() => onUpdateLayer(textLayer.id, { x: 640 })}
                      className="py-1 px-2 bg-white/5 hover:bg-[#00A6FB]/20 border border-white/10 hover:border-[#00A6FB]/50 rounded text-[10px] text-gray-200 hover:text-white transition-colors"
                      title="توسيط أفقي"
                    >
                      توسيط أفقي
                    </button>
                    <button
                      onClick={() => onUpdateLayer(textLayer.id, { y: 360 })}
                      className="py-1 px-2 bg-white/5 hover:bg-[#00A6FB]/20 border border-white/10 hover:border-[#00A6FB]/50 rounded text-[10px] text-gray-200 hover:text-white transition-colors"
                      title="توسيط رأسي"
                    >
                      توسيط رأسي
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-white/5 border border-dashed border-white/10 rounded-lg text-center text-xs text-gray-400">
                حدد أي طبقة نصية في مساحة العمل لتعديل خطها وألوانها
              </div>
            )}

            {/* Add New Text Layer Button */}
            <button
              onClick={() => {
                const newLayer = createDefaultTextLayer('نص جديد', 640, 480, 52);
                onAddLayer(newLayer);
                onSelectLayer(newLayer.id);
              }}
              className="w-full py-2.5 px-3 bg-[#0F223D] hover:bg-[#162D4F] border border-cyan-400/30 text-cyan-300 font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-2"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة طبقة نصية جديدة</span>
            </button>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════ */}
        {/* TAB 3: LIGHTING & BACKGROUND ADJUSTMENTS */}
        {/* ═════════════════════════════════════════════════════════ */}
        {activeTab === 'lighting' && (
          <div className="space-y-4">
            {/* Background Image Adjustments */}
            <div className="bg-[#081220] p-3.5 rounded-xl border border-white/10 space-y-3">
              <span className="text-xs font-bold text-gray-200 block">
                تعديلات الإضاءة والألوان للخلفية
              </span>

              {/* Brightness */}
              <div>
                <div className="flex justify-between text-[11px] text-gray-400 mb-1">
                  <span>السطوع (Brightness)</span>
                  <span className="font-mono text-cyan-400">{scene.background.brightness ?? 100}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={scene.background.brightness ?? 100}
                  onChange={(e) => onUpdateBackground({ brightness: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              {/* Contrast */}
              <div>
                <div className="flex justify-between text-[11px] text-gray-400 mb-1">
                  <span>التباين (Contrast)</span>
                  <span className="font-mono text-cyan-400">{scene.background.contrast ?? 100}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={180}
                  value={scene.background.contrast ?? 100}
                  onChange={(e) => onUpdateBackground({ contrast: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              {/* Saturation */}
              <div>
                <div className="flex justify-between text-[11px] text-gray-400 mb-1">
                  <span>التشبع اللوني (Saturation)</span>
                  <span className="font-mono text-cyan-400">{scene.background.saturation ?? 100}%</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={200}
                  value={scene.background.saturation ?? 100}
                  onChange={(e) => onUpdateBackground({ saturation: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              {/* Vignette */}
              <div>
                <div className="flex justify-between text-[11px] text-gray-400 mb-1">
                  <span>تعتيم الأطراف (Vignette)</span>
                  <span className="font-mono text-cyan-400">
                    {Math.round((scene.background.vignette ?? 0) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round((scene.background.vignette ?? 0) * 100)}
                  onChange={(e) => onUpdateBackground({ vignette: Number(e.target.value) / 100 })}
                  className="w-full accent-cyan-400"
                />
              </div>

              {/* Blur */}
              <div>
                <div className="flex justify-between text-[11px] text-gray-400 mb-1">
                  <span>تمويه الخلفية (Background Blur)</span>
                  <span className="font-mono text-cyan-400">{scene.background.blur ?? 0}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={16}
                  value={scene.background.blur ?? 0}
                  onChange={(e) => onUpdateBackground({ blur: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              {/* Darken Behind Text Toggle */}
              <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-white">تعتيم تلقائي خلف النص</div>
                  <div className="text-[10px] text-gray-400">يضمن وضوح العنوان بنسبة 100%</div>
                </div>
                <input
                  type="checkbox"
                  checked={scene.background.darkenBehindText ?? true}
                  onChange={(e) => onUpdateBackground({ darkenBehindText: e.target.checked })}
                  className="w-4 h-4 accent-cyan-400 cursor-pointer"
                />
              </div>
            </div>

            {/* Quick Add Lighting Effects */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-200">إضافة مؤثرات إضاءة مستقلة</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    const layer = createDefaultLightingLayer('radial_glow', 980, 260, 'rgba(0, 166, 251, 0.7)');
                    onAddLayer(layer);
                    onSelectLayer(layer.id);
                  }}
                  className="p-2 bg-[#0E1A2C] hover:bg-[#142640] border border-cyan-400/30 rounded-lg text-right text-xs font-bold text-cyan-300"
                >
                  + توهج نيون أزرق
                </button>

                <button
                  onClick={() => {
                    const layer = createDefaultLightingLayer('radial_glow', 320, 240, 'rgba(255, 180, 0, 0.75)');
                    onAddLayer(layer);
                    onSelectLayer(layer.id);
                  }}
                  className="p-2 bg-[#0E1A2C] hover:bg-[#142640] border border-amber-400/30 rounded-lg text-right text-xs font-bold text-amber-300"
                >
                  + توهج شمس ذهبي
                </button>

                <button
                  onClick={() => {
                    const layer = createDefaultLightingLayer('light_beam', 640, 360, 'rgba(255, 255, 255, 0.5)');
                    layer.rotation = -25;
                    onAddLayer(layer);
                    onSelectLayer(layer.id);
                  }}
                  className="p-2 bg-[#0E1A2C] hover:bg-[#142640] border border-purple-400/30 rounded-lg text-right text-xs font-bold text-purple-300"
                >
                  + شعاع ضوئي سينمائي
                </button>

                <button
                  onClick={() => {
                    const layer = createDefaultLightingLayer('bloom', 640, 360, 'rgba(255, 0, 128, 0.6)');
                    onAddLayer(layer);
                    onSelectLayer(layer.id);
                  }}
                  className="p-2 bg-[#0E1A2C] hover:bg-[#142640] border border-pink-400/30 rounded-lg text-right text-xs font-bold text-pink-300"
                >
                  + وميض وردي مكثف
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════ */}
        {/* TAB 4: ELEMENTS & LAYERS STACK */}
        {/* ═════════════════════════════════════════════════════════ */}
        {activeTab === 'elements' && (
          <div className="space-y-4">
            {/* Add Graphic Badges & Ribbons */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-200">إضافة شارات وعناصر توضيحية</label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={() => {
                    const badge = createDefaultGraphicLayer('badge', 190, 170, 'حصري');
                    onAddLayer(badge);
                    onSelectLayer(badge.id);
                  }}
                  className="p-2 bg-red-600/30 border border-red-500/50 hover:bg-red-600/50 text-red-300 text-xs font-bold rounded-lg"
                >
                  + شارة &quot;حصري&quot;
                </button>

                <button
                  onClick={() => {
                    const badge = createDefaultGraphicLayer('badge', 190, 170, 'جديد');
                    badge.gradient = { start: '#00A6FB', end: '#0055AA' };
                    onAddLayer(badge);
                    onSelectLayer(badge.id);
                  }}
                  className="p-2 bg-cyan-600/30 border border-cyan-500/50 hover:bg-cyan-600/50 text-cyan-300 text-xs font-bold rounded-lg"
                >
                  + شارة &quot;جديد&quot;
                </button>

                <button
                  onClick={() => {
                    const line = createDefaultGraphicLayer('accent_line', 310, 400);
                    onAddLayer(line);
                    onSelectLayer(line.id);
                  }}
                  className="p-2 bg-amber-600/30 border border-amber-500/50 hover:bg-amber-600/50 text-amber-300 text-xs font-bold rounded-lg"
                >
                  + خط فاصل مضيء
                </button>
              </div>
            </div>

            {/* Selected Graphic Layer Inspector */}
            {graphicLayer && (
              <div className="space-y-3 bg-[#081220] p-3 rounded-xl border border-white/10 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-400">تعديل العنصر/الشارة المحددة</span>
                  <button
                    onClick={() => onDeleteLayer(graphicLayer.id)}
                    className="text-red-400 hover:text-red-300 p-1"
                    title="حذف العنصر"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {graphicLayer.shape === 'badge' && (
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">نص الشارة (Badge Label)</label>
                    <input
                      type="text"
                      value={graphicLayer.label || ''}
                      onChange={(e) => onUpdateLayer(graphicLayer.id, { label: e.target.value })}
                      placeholder="أدخل نص الشارة..."
                      className="w-full p-2 bg-[#030914] border border-white/10 rounded-lg text-xs font-bold text-white text-right"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">لون التعبئة</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={graphicLayer.fillColor || '#DC2626'}
                        onChange={(e) => onUpdateLayer(graphicLayer.id, { fillColor: e.target.value, gradient: undefined })}
                        className="w-7 h-7 rounded border-0 cursor-pointer bg-transparent"
                      />
                      <span className="text-[11px] font-mono text-gray-400">{graphicLayer.fillColor || '#DC2626'}</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] text-gray-400 block mb-1">العرض: {graphicLayer.width}px</label>
                    <input
                      type="range"
                      min={60}
                      max={400}
                      value={graphicLayer.width || 155}
                      onChange={(e) => onUpdateLayer(graphicLayer.id, { width: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                </div>

                {/* Graphic Element Alignment Shortcuts */}
                <div>
                  <label className="text-[11px] text-gray-400 block mb-1">المحاذاة السريعة</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      onClick={() => onUpdateLayer(graphicLayer.id, { x: 190, y: 170 })}
                      className="py-1 px-2 bg-white/5 hover:bg-[#00A6FB]/20 border border-white/10 hover:border-[#00A6FB]/50 rounded text-[10px] text-gray-200 hover:text-white transition-colors"
                      title="موضع الشارة الافتراضي أعلى اليسار"
                    >
                      أعلى اليسار
                    </button>
                    <button
                      onClick={() => onUpdateLayer(graphicLayer.id, { x: 640 })}
                      className="py-1 px-2 bg-white/5 hover:bg-[#00A6FB]/20 border border-white/10 hover:border-[#00A6FB]/50 rounded text-[10px] text-gray-200 hover:text-white transition-colors"
                      title="توسيط أفقي"
                    >
                      توسيط أفقي
                    </button>
                    <button
                      onClick={() => onUpdateLayer(graphicLayer.id, { y: 360 })}
                      className="py-1 px-2 bg-white/5 hover:bg-[#00A6FB]/20 border border-white/10 hover:border-[#00A6FB]/50 rounded text-[10px] text-gray-200 hover:text-white transition-colors"
                      title="توسيط رأسي"
                    >
                      توسيط رأسي
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Layer Stack Tree */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-200 flex items-center justify-between">
                <span>طبقات التصميم (Z-Order)</span>
                <span className="text-[10px] text-gray-400">{scene.layers.length} طبقة</span>
              </label>

              <div className="space-y-1.5">
                {[...scene.layers]
                  .sort((a, b) => b.zIndex - a.zIndex)
                  .map((layer) => {
                    const isSelected = layer.id === activeLayerId;
                    return (
                      <div
                        key={layer.id}
                        onClick={() => onSelectLayer(layer.id)}
                        className={`p-2.5 rounded-lg border flex items-center justify-between text-xs transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#00A6FB]/20 border-[#00A6FB] text-white'
                            : 'bg-[#091322] border-white/10 hover:border-white/20 text-gray-300'
                        }`}
                      >
                        {/* Layer Actions */}
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateLayer(layer.id, { visible: !layer.visible });
                            }}
                            className="p-1 hover:text-white"
                            title={layer.visible ? 'إخفاء' : 'إظهار'}
                          >
                            {layer.visible ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5 text-gray-500" />
                            )}
                          </button>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateLayer(layer.id, { locked: !layer.locked });
                            }}
                            className="p-1 hover:text-white"
                            title={layer.locked ? 'فتح القفل' : 'قفل'}
                          >
                            {layer.locked ? (
                              <Lock className="w-3.5 h-3.5 text-amber-400" />
                            ) : (
                              <Unlock className="w-3.5 h-3.5 text-gray-500" />
                            )}
                          </button>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDuplicateLayer(layer.id);
                            }}
                            className="p-1 hover:text-white"
                            title="تكرار الطبقة"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteLayer(layer.id);
                            }}
                            className="p-1 text-red-400 hover:text-red-300"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Layer Name & Type */}
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold truncate max-w-[150px]">
                            {layer.name}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-gray-300 font-mono">
                            {layer.type}
                          </span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        )}

        {/* ═════════════════════════════════════════════════════════ */}
        {/* TAB 5: AI FEEDBACK & AUDIT */}
        {/* ═════════════════════════════════════════════════════════ */}
        {activeTab === 'feedback' && (
          <div className="space-y-4">
            <div className="bg-[#091424] p-3.5 rounded-xl border border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>تدقيق الجودة وقوة النقر (AI Quality Audit)</span>
                </span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-bold">
                  مباشر
                </span>
              </div>
              <p className="text-[11px] text-gray-300 leading-relaxed">
                يقوم النظام بفحص تصميم الصورة المصغرة في الوقت الفعلي للتأكد من التباين وطول العنوان والتوافق مع شارات يوتيوب.
              </p>
            </div>

            {auditSuggestions.length > 0 ? (
              <div className="space-y-3">
                {auditSuggestions.map((sug) => (
                  <div
                    key={sug.id}
                    className="p-3 bg-[#0C1A30] border border-amber-400/30 rounded-xl space-y-2"
                  >
                    <div className="flex items-center gap-1.5 text-amber-400 text-xs font-bold">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{sug.title}</span>
                    </div>
                    <p className="text-[11px] text-gray-300">{sug.description}</p>
                    {sug.autoFixAction && (
                      <button
                        onClick={sug.autoFixAction}
                        className="py-1.5 px-3 bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-300 text-xs font-bold rounded-lg transition-all flex items-center gap-1"
                      >
                        <Zap className="w-3 h-3" />
                        <span>{sug.actionLabel || 'تطبيق الإصلاح التلقائي'}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 bg-emerald-950/20 border border-emerald-500/30 rounded-xl text-center space-y-1">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                <div className="text-xs font-bold text-emerald-300">
                  التصميم متوافق مع معايير اليوتيوب بنجاح!
                </div>
                <div className="text-[11px] text-gray-400">
                  التباين ممتاز، العنوان موجز، وخالي من أي تعارض مع شارة مدة الفيديو.
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
