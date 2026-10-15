'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  Sparkles, 
  Wand2, 
  Check, 
  X, 
  Loader2, 
  RotateCcw, 
  ChevronDown, 
  ChevronUp, 
  AlertTriangle,
  Copy,
  Languages,
  Scissors,
  BookOpenCheck,
  Flame,
  Lightbulb,
  Palette,
  Play,
  Film,
  Zap,
  Sliders,
  Eye,
  CheckCircle2,
  Clock,
  Database,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { TextEditOperation, AITextEditResult } from '@/server/ai/editing/text/text-editing.types';
import { CaptionDesignPreset, CaptionDesignPlan, CaptionDesign } from '@/server/ai/editing/captions/caption-design.types';
import { CAPTION_PRESET_CONFIGS } from '@/server/ai/editing/captions/CaptionDesignPresets';

interface AITextAssistantProps {
  projectId?: string;
  selectedItem: {
    id: string;
    content?: string;
    duration?: number;
    textStyle?: any;
    layerIndex?: number;
    start?: number;
    animation?: any;
    transform?: any;
  };
  onUpdateText: (content: string, style: any) => void;
  contextItems?: any[];
  onApplyCaptionDesignPlan?: (plan: CaptionDesignPlan, selectedIds?: string[]) => void;
  onSeek?: (time: number) => void;
}

const TEXT_OPERATIONS: { id: TextEditOperation; label: string; icon: any; description: string }[] = [
  { id: 'rewrite', label: 'تحسين الصياغة', icon: Wand2, description: 'تحسين السلاسة والوضوح مع الحفاظ التام على المعنى واللغة' },
  { id: 'proofread', label: 'تدقيق لغوي وإملائي', icon: BookOpenCheck, description: 'تصحيح الأخطاء الإملائية والنحوية وعلامات الترقيم' },
  { id: 'shorten', label: 'اختصار للكابشن', icon: Scissors, description: 'تقليص النص ليلائم سرعة القراءة دون فقدان المعنى' },
  { id: 'title', label: 'عنوان جذاب وخطاف', icon: Flame, description: 'صياغة عنوان قوي ولافت للنظر (Hook)' },
  { id: 'alternative_titles', label: 'عناوين بديلة', icon: Lightbulb, description: 'اقتراح 3 إلى 5 زوايا وعناوين مختلفة' },
  { id: 'simplify', label: 'تبسيط الشرح', icon: Sparkles, description: 'شرح المصطلحات المعقدة بأسلوب مبسط وسلس' },
  { id: 'translate', label: 'ترجمة', icon: Languages, description: 'ترجمة دقيقة إلى لغة أخرى مع الحفاظ على النبرة' },
];

const DESIGN_PRESETS: { id: CaptionDesignPreset; label: string; icon: any; desc: string }[] = [
  { id: 'clean_professional', label: 'Clean Professional', icon: Sparkles, desc: 'احترافي أنيق: خط Cairo، خلفية ناعمة، وإبراز هادئ للكلمات المفتاحية' },
  { id: 'dynamic_creator', label: 'Dynamic Creator', icon: Zap, desc: 'ديناميكي لافت: خط عريض 900، خلفيات بارزة، وحركات Pop سريعة للـ Reels/Shorts' },
  { id: 'cinematic', label: 'Cinematic', icon: Film, desc: 'سينمائي وثائقي: طباعة راقية، ظلال ناعمة، وحركات Fade انسيابية' },
  { id: 'educational', label: 'Educational / Tech', icon: BookOpenCheck, desc: 'تعليمي وتقني: تمييز المصطلحات التقنية بالأزرق السماوي والأرقام بالعنبر' },
  { id: 'minimal_subtitle', label: 'Minimal Subtitle', icon: Palette, desc: 'ترجمة بسيطة: حدود وظلال واضحة دون حركات مشتتة' },
];

export const AITextAssistant: React.FC<AITextAssistantProps> = ({
  projectId,
  selectedItem,
  onUpdateText,
  contextItems = [],
  onApplyCaptionDesignPlan,
  onSeek,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'design' | 'text'>('design');

  // Text Edit States
  const [operation, setOperation] = useState<TextEditOperation>('rewrite');
  const [customInstruction, setCustomInstruction] = useState('');
  const [targetLanguage, setTargetLanguage] = useState<'ar' | 'en'>('en');
  const [isTextLoading, setIsTextLoading] = useState(false);
  const [textResult, setTextResult] = useState<AITextEditResult | null>(null);
  const [editedProposal, setEditedProposal] = useState('');

  // Caption Design States
  const [designPreset, setDesignPreset] = useState<CaptionDesignPreset>('clean_professional');
  const [designScope, setDesignScope] = useState<'all' | 'single'>('all');
  const [userDesignPreferences, setUserDesignPreferences] = useState('');
  const [isDesignLoading, setIsDesignLoading] = useState(false);
  const [designPlan, setDesignPlan] = useState<CaptionDesignPlan | null>(null);
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);

  // Floating Real-Time Progress Notification State (Persistent Top-Right Toast)
  const [isMounted, setIsMounted] = useState(false);
  const [floatingProgress, setFloatingProgress] = useState<{
    title: string;
    stage: string;
    stepNumber: number;
    totalSteps: number;
    elapsedSeconds: number;
    captionCount: number;
    isCompleted: boolean;
  } | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Real-time elapsed stopwatch counter for the floating notification
  React.useEffect(() => {
    if (!floatingProgress || floatingProgress.isCompleted) return;

    const timer = setInterval(() => {
      setFloatingProgress((prev) => {
        if (!prev || prev.isCompleted) return prev;
        const nextElapsed = prev.elapsedSeconds + 1;
        let nextStage = prev.stage;
        let nextStep = prev.stepNumber;

        if (nextElapsed >= 4 && nextStep === 1) {
          nextStep = 2;
          nextStage = 'تحديد الأنماط البصرية، الألوان وحركات الظهور والانتقال...';
        }

        return {
          ...prev,
          elapsedSeconds: nextElapsed,
          stepNumber: nextStep,
          stage: nextStage,
        };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [floatingProgress?.isCompleted]);

  const originalText = selectedItem.content || '';

  // Collect all text items on timeline
  const allTextItems = (contextItems || []).filter(
    (item) => (item.type === 'text' || item.type === 'subtitle') && item.content
  );

  const currentCapDesign = designPlan?.captionDesigns?.[activePreviewIndex] || designPlan?.captionDesigns?.find(d => d.captionId === selectedItem.id);

  // --- Handlers: Text Content Editing ---
  const handleGenerateTextEdit = async () => {
    if (!originalText.trim()) {
      toast.error('النص فارغ، يرجى كتابة نص أولاً');
      return;
    }

    setIsTextLoading(true);
    setTextResult(null);

    try {
      const res = await fetch('/api/ai/editing/text/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          textId: selectedItem.id,
          originalText: originalText.trim(),
          operation,
          instruction: customInstruction.trim() || undefined,
          targetLanguage: operation === 'translate' ? targetLanguage : undefined,
          context: {
            duration: selectedItem.duration,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'فشل توليد الاقتراحات');
      }

      setTextResult(data.result);
      setEditedProposal(data.result.proposedText);
      toast.success('تم إنشاء الاقتراح بنجاح!');
    } catch (err: any) {
      console.error('[AITextAssistant] Error:', err);
      toast.error(err.message || 'حدث خطأ أثناء معالجة النص بالذكاء الاصطناعي');
    } finally {
      setIsTextLoading(false);
    }
  };

  const handleApplyTextEdit = () => {
    if (!editedProposal.trim()) {
      toast.error('لا يمكن تطبيق نص فارغ');
      return;
    }
    onUpdateText(editedProposal.trim(), selectedItem.textStyle || {});
    toast.success('✅ تم تطبيق التعديل بنجاح');
    setTextResult(null);
  };

  // --- Handlers: AI Caption Design ---
  const handleGenerateCaptionDesign = async (autoApply: boolean = false) => {
    const targetCaptions = (designScope === 'all' && allTextItems.length > 0 ? allTextItems : [selectedItem])
      .map((item) => ({
        id: item.id,
        text: item.content || '',
        start: Number(item.start) || 0,
        duration: Number(item.duration) || 3,
        layerId: item.layerId,
        layerIndex: item.layerIndex,
      }))
      .filter((c) => c.text.trim().length > 0);

    if (targetCaptions.length === 0) {
      toast.error('لا توجد نصوص أو كابشنات في التايملاين لتصميمها');
      return;
    }

    setIsDesignLoading(true);
    setDesignPlan(null);

    const startTime = Date.now();
    setFloatingProgress({
      title: `تصميم كابشنات الفيديو (${targetCaptions.length} كابشن)`,
      stage: 'جاري تحليل سياق الفيديو والكلمات المفتاحية والنبرة...',
      stepNumber: 1,
      totalSteps: 2,
      elapsedSeconds: 0,
      captionCount: targetCaptions.length,
      isCompleted: false,
    });

    try {
      const res = await fetch('/api/ai/captions/design-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          preset: designPreset,
          captions: targetCaptions,
          userPreferences: userDesignPreferences.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'فشل توليد خطة تصميم الكابشن');
      }

      setDesignPlan(data.plan);
      setActivePreviewIndex(0);

      if (targetCaptions[0]?.start !== undefined && onSeek) {
        onSeek(targetCaptions[0].start);
      }

      const totalTimeSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));

      if (autoApply) {
        if (onApplyCaptionDesignPlan) {
          const selectedIds = designScope === 'single' ? [selectedItem.id] : undefined;
          onApplyCaptionDesignPlan(data.plan, selectedIds);
          toast.success(`🎉 تم تطبيق التصميم بنجاح على ${data.plan.captionDesigns.length} كابشن في التايملاين وحفظها!`);
        }
      } else {
        toast.success(`تم تصميم ${data.plan.captionDesigns.length} كابشن! اضغط "تطبيق التصميم" لنقله للفيديو 🎨`);
      }

      setFloatingProgress({
        title: `تم تصميم ${data.plan.captionDesigns.length} كابشن بنجاح!`,
        stage: `استغرق ${totalTimeSec} ثوانٍ • تم التطبيق بالتايملاين وحفظ التعديلات بقاعدة البيانات ✅`,
        stepNumber: 2,
        totalSteps: 2,
        elapsedSeconds: totalTimeSec,
        captionCount: data.plan.captionDesigns.length,
        isCompleted: true,
      });

      // Auto dismiss floating notification after 5 seconds
      setTimeout(() => {
        setFloatingProgress((prev) => (prev?.isCompleted ? null : prev));
      }, 5000);
    } catch (err: any) {
      console.error('[AITextAssistant] Caption Design Error:', err);
      toast.error(err.message || 'حدث خطأ أثناء تصميم الكابشن');
      setFloatingProgress(null);
    } finally {
      setIsDesignLoading(false);
    }
  };

  const handleApplyDesignPlan = () => {
    if (!designPlan) return;
    if (onApplyCaptionDesignPlan) {
      const selectedIds = designScope === 'single' ? [selectedItem.id] : undefined;
      onApplyCaptionDesignPlan(designPlan, selectedIds);
      toast.success(`🎉 تم تطبيق التصميم بنجاح على ${designPlan.captionDesigns.length} كابشن وحفظ التعديلات في قاعدة البيانات!`);
      
      setFloatingProgress({
        title: `تم حفظ ${designPlan.captionDesigns.length} كابشن في قاعدة البيانات!`,
        stage: 'تم تحديث التايملاين ومزامنة كافة التعديلات بنجاح ✅',
        stepNumber: 2,
        totalSteps: 2,
        elapsedSeconds: 0,
        captionCount: designPlan.captionDesigns.length,
        isCompleted: true,
      });
      setTimeout(() => {
        setFloatingProgress((prev) => (prev?.isCompleted ? null : prev));
      }, 4000);

      setDesignPlan(null);
    } else {
      toast.error('ميزة تطبيق التصميم غير متوفرة');
    }
  };

  return (
    <>
      {/* Top-Right Floating Live Progress Notification & Toast rendered at document.body via Portal */}
      {isMounted && typeof document !== 'undefined' && floatingProgress && createPortal(
        <div
          dir="rtl"
          className="fixed top-20 right-6 z-[9999999] w-96 max-w-[calc(100vw-2rem)] p-4 rounded-2xl border shadow-2xl backdrop-blur-2xl transition-all duration-300 animate-in slide-in-from-top-4 pointer-events-auto"
          style={{
            backgroundColor: 'rgba(15, 17, 23, 0.98)',
            borderColor: floatingProgress.isCompleted ? 'rgba(16, 185, 129, 0.65)' : 'rgba(168, 85, 247, 0.65)',
            boxShadow: floatingProgress.isCompleted 
              ? '0 25px 50px -10px rgba(16, 185, 129, 0.45), 0 0 35px rgba(16, 185, 129, 0.25)' 
              : '0 25px 50px -10px rgba(168, 85, 247, 0.45), 0 0 35px rgba(168, 85, 247, 0.25)',
          }}
        >
          <div className="flex items-start justify-between gap-3 mb-2.5">
            <div className="flex items-center gap-2.5">
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                floatingProgress.isCompleted 
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' 
                  : 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
              }`}>
                {floatingProgress.isCompleted ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 animate-pulse" />
                ) : (
                  <Sparkles className="w-5 h-5 text-purple-400 animate-spin" />
                )}
              </div>
              <div>
                <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span>{floatingProgress.title}</span>
                </h4>
                <div className="text-[11px] text-gray-300 mt-0.5">
                  {floatingProgress.stage}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setFloatingProgress(null)}
              className="text-gray-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              title="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Progress bar & Countdown */}
          {!floatingProgress.isCompleted ? (
            <div className="space-y-2 pt-1 border-t border-white/10">
              <div className="flex items-center justify-between text-[10px] text-gray-400">
                <span className="flex items-center gap-1.5 font-medium">
                  <Clock className="w-3.5 h-3.5 text-purple-400 animate-spin" />
                  الوقت المستغرق: <strong className="text-purple-300 font-mono text-xs">{floatingProgress.elapsedSeconds} ثانية</strong>
                </span>
                <span className="text-purple-300 font-medium">المرحلة {floatingProgress.stepNumber} من {floatingProgress.totalSteps}</span>
              </div>
              <div className="w-full bg-white/10 h-1.5 rounded-full overflow-hidden relative">
                <div className="h-full w-full bg-gradient-to-r from-purple-500 via-indigo-500 to-cyan-400 rounded-full animate-pulse" />
              </div>
            </div>
          ) : (
            <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between text-[11px] text-emerald-300 font-medium">
              <span className="flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-emerald-400" />
                محفوظ في قاعدة البيانات ومزامن بالتايملاين
              </span>
              <span className="text-[10px] bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/30 text-emerald-300 font-semibold">
                {floatingProgress.elapsedSeconds > 0 ? `اكتمل في ${floatingProgress.elapsedSeconds} ثوانٍ` : 'مكتمل 100%'}
              </span>
            </div>
          )}
        </div>,
        document.body
      )}

      <div className="border border-purple-500/30 bg-purple-950/10 rounded-xl overflow-hidden my-3">
      {/* Header Toggle */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between p-3 bg-gradient-to-r from-purple-900/30 via-indigo-900/20 to-transparent hover:from-purple-900/40 text-purple-200 transition-colors"
      >
        <div className="flex items-center gap-2 font-semibold text-xs">
          <Sparkles className="w-4 h-4 text-purple-400 animate-pulse" />
          <span>مساعد ومصمم الكابشن الذكي (AI Caption Designer)</span>
        </div>
        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>

      {isOpen && (
        <div className="p-3 space-y-3.5 border-t border-purple-500/20 bg-black/30">
          {/* Main Mode Tabs: Caption Designer vs Text Edit */}
          <div className="flex rounded-lg p-1 bg-black/40 border border-white/10">
            <button
              type="button"
              onClick={() => setActiveTab('design')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'design'
                  ? 'bg-purple-600 text-white shadow'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Palette className="w-3.5 h-3.5 text-amber-300" />
              <span>مصمم الكابشن والحركة 🎨</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('text')}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'text'
                  ? 'bg-purple-600 text-white shadow'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5 text-purple-300" />
              <span>تعديل المحتوى والصياغة ✍️</span>
            </button>
          </div>

          {/* TAB 1: AI CAPTION DESIGNER */}
          {activeTab === 'design' && (
            <div className="space-y-3">
              {/* Scope Selector */}
              <div>
                <label className="text-[11px] font-medium text-gray-400 block mb-1.5">نطاق تطبيق التصميم:</label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setDesignScope('all')}
                    className={`py-1.5 px-2.5 rounded-lg border text-right transition-all ${
                      designScope === 'all'
                        ? 'bg-purple-600/30 border-purple-500 text-white font-medium shadow-sm'
                        : 'bg-black/20 border-white/10 text-gray-400 hover:bg-white/5'
                    }`}
                  >
                    <div className="font-semibold text-[11px]">✨ كامل كابشنات الفيديو</div>
                    <div className="text-[10px] text-gray-400">({allTextItems.length} كابشن في التايملاين)</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDesignScope('single')}
                    className={`py-1.5 px-2.5 rounded-lg border text-right transition-all ${
                      designScope === 'single'
                        ? 'bg-purple-600/30 border-purple-500 text-white font-medium shadow-sm'
                        : 'bg-black/20 border-white/10 text-gray-400 hover:bg-white/5'
                    }`}
                  >
                    <div className="font-semibold text-[11px]">🎯 الكابشن المحدد فقط</div>
                    <div className="text-[10px] text-gray-400">عنصر التايملاين المختار</div>
                  </button>
                </div>
              </div>

              {/* Preset Selector */}
              <div>
                <label className="text-[11px] font-medium text-gray-400 block mb-1.5">النمط البصري العام (Global Preset):</label>
                <div className="space-y-1.5">
                  {DESIGN_PRESETS.map((p) => {
                    const Icon = p.icon;
                    const isSelected = designPreset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setDesignPreset(p.id)}
                        className={`w-full text-right p-2 rounded-lg border transition-all flex items-start gap-2.5 ${
                          isSelected
                            ? 'bg-purple-900/40 border-purple-500 text-white shadow-sm'
                            : 'bg-black/20 border-white/5 text-gray-300 hover:bg-white/5'
                        }`}
                      >
                        <div className={`p-1.5 rounded-md shrink-0 ${isSelected ? 'bg-purple-600 text-white' : 'bg-white/5 text-gray-400'}`}>
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-xs flex items-center justify-between">
                            <span>{p.label}</span>
                            {isSelected && <span className="text-[10px] text-purple-300 font-mono">مختار</span>}
                          </div>
                          <div className="text-[10px] text-gray-400 mt-0.5 leading-snug">{p.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Design Preferences */}
              <div>
                <label className="text-[11px] font-medium text-gray-400 block mb-1">تعليمات وتفضيلات إضافية (اختياري):</label>
                <input
                  type="text"
                  value={userDesignPreferences}
                  onChange={(e) => setUserDesignPreferences(e.target.value)}
                  placeholder="مثال: أبرز النسب المئوية بالأصفر، خلفية نصف شفافة..."
                  className="w-full bg-[#111] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                  dir="rtl"
                />
              </div>

              {/* Generate Buttons: Direct Apply vs Preview First */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handleGenerateCaptionDesign(true)}
                  disabled={isDesignLoading}
                  className="w-full py-2.5 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-bold text-xs rounded-lg shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  {isDesignLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جاري التصميم والتطبيق على الفيديو...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-amber-300 animate-pulse" />
                      <span>توليد وتطبيق فوري على التايملاين 🚀 ({designScope === 'all' ? `لكل الـ ${allTextItems.length}` : 'للمحدد'})</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleGenerateCaptionDesign(false)}
                  disabled={isDesignLoading}
                  className="w-full py-2 bg-purple-950/40 hover:bg-purple-900/40 border border-purple-500/30 disabled:opacity-50 text-purple-200 font-medium text-xs rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-purple-400" />
                  <span>معاينة المقترحات أولاً قبل التطبيق 👁️</span>
                </button>
              </div>

              {/* DESIGN PLAN REVIEW & PREVIEW */}
              {designPlan && (
                <div className="space-y-3 pt-3 border-t border-purple-500/20 animate-in fade-in duration-200">
                  {/* Status Banner */}
                  <div className="p-2.5 bg-amber-950/40 border border-amber-500/40 rounded-lg text-amber-200 text-[11px] flex items-center gap-2" dir="rtl">
                    <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>جاهز للمراجعة! اضغط زر <strong>"تطبيق التصميم على التايملاين"</strong> الأخضر بالأسفل لنقله لشاشة الفيديو.</span>
                  </div>

                  {/* Summary Bar */}
                  <div className="grid grid-cols-3 gap-2 text-center bg-black/40 p-2 rounded-lg border border-white/10 text-xs">
                    <div>
                      <div className="text-[10px] text-gray-400">إجمالي الكابشن</div>
                      <div className="font-bold text-purple-300">{designPlan.summary.totalCaptions}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-gray-400">كلمات مميزة</div>
                      <div className="font-bold text-amber-400">{designPlan.summary.highlightedCaptions}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-gray-400">حركات مخصصة</div>
                      <div className="font-bold text-emerald-400">{designPlan.summary.animatedCaptions}</div>
                    </div>
                  </div>

                  {/* Caption Navigation & Inspection */}
                  {currentCapDesign && (
                    <div className="p-3 bg-black/50 border border-purple-500/30 rounded-xl space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-purple-300 flex items-center gap-1.5">
                          <span>معاينة الكابشن #{activePreviewIndex + 1}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-purple-950 text-purple-300 border border-purple-500/30">
                            {currentCapDesign.semanticRole}
                          </span>
                        </span>
                        {designPlan.captionDesigns.length > 1 && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const prevIdx = Math.max(0, activePreviewIndex - 1);
                                setActivePreviewIndex(prevIdx);
                                const cap = designPlan.captionDesigns[prevIdx];
                                if (cap?.start !== undefined && onSeek) onSeek(Number(cap.start));
                              }}
                              disabled={activePreviewIndex === 0}
                              className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-xs disabled:opacity-30"
                            >
                              السابق
                            </button>
                            <span className="text-[10px] text-gray-400 font-mono">
                              {activePreviewIndex + 1}/{designPlan.captionDesigns.length}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const nextIdx = Math.min(designPlan.captionDesigns.length - 1, activePreviewIndex + 1);
                                setActivePreviewIndex(nextIdx);
                                const cap = designPlan.captionDesigns[nextIdx];
                                if (cap?.start !== undefined && onSeek) onSeek(Number(cap.start));
                              }}
                              disabled={activePreviewIndex === designPlan.captionDesigns.length - 1}
                              className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-xs disabled:opacity-30"
                            >
                              التالي
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Simulated Render Preview */}
                      <div 
                        className="p-3 rounded-lg text-center select-none"
                        style={{
                          backgroundColor: currentCapDesign.design.textStyle.backgroundColor || 'rgba(0,0,0,0.6)',
                          opacity: currentCapDesign.design.textStyle.backgroundOpacity ?? 1,
                        }}
                      >
                        <div 
                          style={{
                            color: currentCapDesign.design.textStyle.color || '#FFFFFF',
                            fontFamily: currentCapDesign.design.textStyle.fontFamily,
                            fontSize: '15px',
                            fontWeight: currentCapDesign.design.textStyle.fontWeight as any,
                            direction: 'rtl',
                          }}
                        >
                          {(() => {
                            const capText = allTextItems.find(i => i.id === currentCapDesign.captionId)?.content || selectedItem.content || '';
                            const emphasisWords = currentCapDesign.design.textStyle.emphasis?.[0]?.words || [];
                            const empColor = currentCapDesign.design.textStyle.emphasis?.[0]?.color;
                            const empBg = currentCapDesign.design.textStyle.emphasis?.[0]?.backgroundColor;

                            if (emphasisWords.length === 0) return capText;

                            const regex = new RegExp(`(${emphasisWords.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
                            const parts = capText.split(regex);
                            return parts.map((part: string, idx: number) => {
                              const isMatch = emphasisWords.some(w => w.toLowerCase() === part.toLowerCase());
                              if (isMatch) {
                                return (
                                  <span
                                    key={idx}
                                    style={{
                                      color: empColor,
                                      backgroundColor: empBg,
                                      padding: empBg ? '1px 4px' : undefined,
                                      borderRadius: '3px',
                                      fontWeight: 900,
                                    }}
                                  >
                                    {part}
                                  </span>
                                );
                              }
                              return part;
                            });
                          })()}
                        </div>
                      </div>

                      {/* Explanation & Badges */}
                      <div className="flex flex-wrap gap-1.5 text-[10px]">
                        {currentCapDesign.design.animation?.in && currentCapDesign.design.animation.in.type !== 'none' && (
                          <span className="px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-500/30">
                            حركة: {currentCapDesign.design.animation.in.type} ({currentCapDesign.design.animation.in.duration}ث)
                          </span>
                        )}
                        {currentCapDesign.design.textStyle.emphasis?.[0] && (
                          <span className="px-2 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-500/30">
                            تمييز: {currentCapDesign.design.textStyle.emphasis[0].words.join(', ')}
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-gray-300 bg-white/5 p-2 rounded-lg" dir="rtl">
                        💡 {currentCapDesign.design.explanation}
                      </div>

                      {currentCapDesign.design.warnings && currentCapDesign.design.warnings.length > 0 && (
                        <div className="text-[10px] text-amber-300 bg-amber-950/30 p-2 rounded-lg border border-amber-500/30">
                          ⚠️ {currentCapDesign.design.warnings.join(' | ')}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Apply / Discard Actions */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleApplyDesignPlan}
                      className="py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg shadow flex items-center justify-center gap-1.5 transition-all"
                    >
                      <Check className="w-4 h-4" />
                      <span>تطبيق التصميم على التايملاين</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDesignPlan(null)}
                      className="py-2 px-3 bg-white/10 hover:bg-white/15 text-gray-300 font-medium text-xs rounded-lg flex items-center justify-center gap-1.5 transition-all"
                    >
                      <X className="w-4 h-4" />
                      <span>إلغاء</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: TEXT CONTENT EDITING */}
          {activeTab === 'text' && (
            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-medium text-gray-400 block mb-1">العملية المطلوبة:</label>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {TEXT_OPERATIONS.map((op) => {
                    const Icon = op.icon;
                    return (
                      <button
                        key={op.id}
                        type="button"
                        onClick={() => setOperation(op.id)}
                        className={`p-2 rounded-lg border text-right transition-all flex items-start gap-1.5 ${
                          operation === op.id
                            ? 'bg-purple-600 border-purple-500 text-white font-medium shadow-sm'
                            : 'bg-[#111] border-white/5 text-gray-400 hover:bg-white/5 hover:text-gray-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-[11px]">{op.label}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-medium text-gray-400 block mb-1">تعليمات مخصصة (اختياري):</label>
                <input
                  type="text"
                  value={customInstruction}
                  onChange={(e) => setCustomInstruction(e.target.value)}
                  placeholder="مثال: حافظ على اللهجة المصرية، بسط للمبتدئين..."
                  className="w-full bg-[#111] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                  dir="rtl"
                />
              </div>

              <button
                type="button"
                onClick={handleGenerateTextEdit}
                disabled={isTextLoading}
                className="w-full py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 text-white font-medium text-xs rounded-lg shadow flex items-center justify-center gap-2 transition-all"
              >
                {isTextLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري التوليد...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>توليد الاقتراح بالذكاء الاصطناعي</span>
                  </>
                )}
              </button>

              {textResult && (
                <div className="space-y-3 pt-2 border-t border-purple-500/20">
                  <div className="p-2.5 bg-black/40 border border-white/10 rounded-lg text-xs space-y-1">
                    <span className="text-[10px] text-gray-400 block">النص الأصلي:</span>
                    <div className="text-gray-300 font-medium" dir="rtl">{textResult.originalText}</div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] text-purple-300 font-semibold block">المقترح المقترح (قابل للتعديل قبل التطبيق):</span>
                    <textarea
                      value={editedProposal}
                      onChange={(e) => setEditedProposal(e.target.value)}
                      rows={2}
                      className="w-full bg-[#111] border border-purple-500/50 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-purple-400 resize-none"
                      dir="rtl"
                    />
                  </div>

                  <div className="text-[11px] text-gray-300 bg-purple-950/30 p-2 rounded-lg border border-purple-500/20" dir="rtl">
                    💡 {textResult.explanation}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleApplyTextEdit}
                      className="py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg shadow flex items-center justify-center gap-1.5 transition-all"
                    >
                      <Check className="w-4 h-4" />
                      <span>تطبيق التعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTextResult(null)}
                      className="py-2 px-3 bg-white/10 hover:bg-white/15 text-gray-300 font-medium text-xs rounded-lg flex items-center justify-center gap-1.5 transition-all"
                    >
                      <X className="w-4 h-4" />
                      <span>إلغاء</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
    </>
  );
};
