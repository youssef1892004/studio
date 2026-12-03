'use client';

/**
 * Muejam Studio — Isolated Remotion POC Test Bench
 *
 * Dedicated standalone verification page for Remotion Composition & Rendering Backend.
 * Renders the representative canonical 10-second Arabic Explainer Scene
 * through Remotion without modifying project data or the Native Timeline.
 */

import React, { useState, useRef } from 'react';
import toast from 'react-hot-toast';
import {
  SceneGenerator,
  SCENE_STRATEGIES,
  SceneGenerationResult,
  SceneStrategyId,
} from '@/lib/motion-graphics/scene-engine';
import { RemotionPlayerBridge } from '@/remotion/components/RemotionPlayerBridge';
import { RemotionWebExportCard } from '@/remotion/components/RemotionWebExportCard';
import { PlayCircle, ShieldCheck, Cpu, Code2, RefreshCw, Loader2, Layers, Sparkles } from 'lucide-react';

export default function RemotionPocPage() {
  // Input form draft values
  const [headline, setHeadline] = useState('تحكّم برمجي كامل في كل حركة وإطار');
  const [contentText, setContentText] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#0062A8');
  const [secondaryColor, setSecondaryColor] = useState('#38BDF8');
  const [strategyFilter, setStrategyFilter] = useState<'auto' | SceneStrategyId>('auto');
  const [durationSec, setDurationSec] = useState(10);

  // Loading feedback & committed scene state
  const [isRegenerating, setIsRegenerating] = useState(false);
  const regenCountRef = useRef(0);

  const [sceneResult, setSceneResult] = useState<SceneGenerationResult>(() =>
    SceneGenerator.generate({
      title: 'تحكّم برمجي كامل في كل حركة وإطار',
      primaryColor: '#0062A8',
      secondaryColor: '#38BDF8',
      duration: 10.0,
      width: 1920,
      height: 1080,
      fps: 30,
      seed: 'initial_poc_seed_v1',
    })
  );
  const [generationId, setGenerationId] = useState('init_v1');
  const recentStrategiesRef = useRef<SceneStrategyId[]>([sceneResult.strategy]);

  // Real procedural scene regeneration handler
  const handleRegenerateScene = async (overrides?: {
    title?: string;
    primaryColor?: string;
    secondaryColor?: string;
    content?: string;
    strategy?: 'auto' | SceneStrategyId;
  }) => {
    if (isRegenerating) return;

    const targetHeadline = overrides?.title !== undefined ? overrides.title : headline;
    const targetPrimary = overrides?.primaryColor !== undefined ? overrides.primaryColor : primaryColor;
    const targetSecondary = overrides?.secondaryColor !== undefined ? overrides.secondaryColor : secondaryColor;
    const targetContent = overrides?.content !== undefined ? overrides.content : contentText;
    const targetStrategy = overrides?.strategy !== undefined ? overrides.strategy : strategyFilter;

    if (overrides?.title !== undefined) setHeadline(overrides.title);
    if (overrides?.primaryColor !== undefined) setPrimaryColor(overrides.primaryColor);
    if (overrides?.secondaryColor !== undefined) setSecondaryColor(overrides.secondaryColor);
    if (overrides?.content !== undefined) setContentText(overrides.content);
    if (overrides?.strategy !== undefined) setStrategyFilter(overrides.strategy);

    setIsRegenerating(true);
    regenCountRef.current += 1;
    const nextSeed = `poc_gen_${Date.now()}_${regenCountRef.current}`;

    console.log('[RemotionPOC] Requesting procedural scene generation:', {
      title: targetHeadline,
      primaryColor: targetPrimary,
      secondaryColor: targetSecondary,
      strategyMode: targetStrategy,
      previousStrategy: sceneResult.strategy,
      seed: nextSeed,
    });

    try {
      // Yield briefly so React renders the disabled loading button state immediately
      await new Promise((resolve) => setTimeout(resolve, 60));

      const nextResult = SceneGenerator.generate({
        title: (targetHeadline || '').trim() || 'تحكّم برمجي كامل في كل حركة وإطار',
        content: targetContent.trim() || undefined,
        primaryColor: targetPrimary,
        secondaryColor: targetSecondary,
        duration: durationSec,
        width: 1920,
        height: 1080,
        fps: 30,
        seed: nextSeed,
        previousStrategy: targetStrategy === 'auto' ? sceneResult.strategy : undefined,
        recentStrategies: targetStrategy === 'auto' ? recentStrategiesRef.current.slice(-5) : undefined,
        forceStrategy: targetStrategy === 'auto' ? undefined : targetStrategy,
      });

      if (!nextResult.validation.valid) {
        throw new Error(nextResult.validation.errors.join(' | '));
      }

      // Track recent strategies for balanced cycling
      recentStrategiesRef.current = [
        ...recentStrategiesRef.current.filter((s) => s !== nextResult.strategy).slice(-5),
        nextResult.strategy,
      ];

      // Immutable state update: pass validated document to Preview & Export, reset playback to frame 0
      setSceneResult(nextResult);
      setGenerationId(`${nextResult.document.id}_${regenCountRef.current}`);

      toast.success(`تم توليد مشهد جديد بنمط: ${nextResult.strategyLabelEn}`);
    } catch (err: any) {
      // Preserve previous valid sceneResult intact if generation or validation fails
      console.error('[RemotionPOC] Scene generation failed (preserving previous valid scene):', err);
      toast.error(`فشل توليد المشهد: ${err?.message || 'حدث خطأ غير متوقع'}`);
    } finally {
      setIsRegenerating(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070D18] text-white p-6 md:p-10 font-sans" dir="rtl">
      <div className="max-w-6xl mx-auto flex flex-col gap-8">
        {/* Page Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <div className="flex items-center gap-2 text-cyan-400 text-sm font-semibold mb-1">
              <PlayCircle className="w-5 h-5" />
              <span>Muejam Studio — Dynamic Scene Generation Engine v1 + Remotion POC</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-white">
              محرك التوليد البصري التوليدي والتركيب عبر Remotion
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              توليد تكوينات وبُنى حركية متنوعة برمجياً (6 استراتيجيات تكوين) من نفس النص مع معاينة وتصدير MP4 متطابقين
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs px-3 py-1.5 rounded-full flex items-center gap-1.5 font-medium">
              <ShieldCheck className="w-4 h-4" />
              Native Timeline Protected
            </span>
            <span className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 text-xs px-3 py-1.5 rounded-full flex items-center gap-1.5 font-medium">
              <Cpu className="w-4 h-4" />
              Deterministic Scene Engine v1
            </span>
          </div>
        </div>

        {/* Dynamic Controls Bar */}
        <div className="flex flex-col gap-4 p-5 rounded-2xl bg-slate-900/70 border border-slate-800 text-xs shadow-lg">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="flex flex-col gap-1.5 md:col-span-5">
              <label className="text-slate-400 font-medium">العنوان الرئيسي للمشهد (Dynamic Title):</label>
              <input
                type="text"
                value={headline}
                disabled={isRegenerating}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="اكتب عنوان المشهد هنا..."
                className="px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-lg text-white outline-none focus:border-cyan-500 transition-colors"
              />
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-3">
              <label className="text-slate-400 font-medium">استراتيجية التكوين (Composition Strategy):</label>
              <select
                value={strategyFilter}
                disabled={isRegenerating}
                onChange={(e) => setStrategyFilter(e.target.value as any)}
                className="px-3 py-2.5 bg-slate-950 border border-slate-800 rounded-lg text-white outline-none focus:border-cyan-500 transition-colors"
              >
                <option value="auto">تنويع تلقائي ذكي (Auto Variate)</option>
                {SCENE_STRATEGIES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.labelAr}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-2">
              <label className="text-slate-400 font-medium">الألوان (Primary / Accent):</label>
              <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
                <input
                  type="color"
                  value={primaryColor}
                  disabled={isRegenerating}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  title="Primary Color"
                  className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                />
                <input
                  type="color"
                  value={secondaryColor}
                  disabled={isRegenerating}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  title="Secondary Color"
                  className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                />
                <span className="font-mono text-[11px] text-slate-300">{primaryColor}</span>
              </div>
            </div>

            <div className="flex items-end md:col-span-2">
              <button
                type="button"
                onClick={() => handleRegenerateScene()}
                disabled={isRegenerating}
                className={`w-full py-2.5 px-3 rounded-lg transition-all flex items-center justify-center gap-2 font-semibold text-xs shadow-md ${
                  isRegenerating
                    ? 'bg-slate-800 text-slate-400 cursor-wait border border-slate-700'
                    : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white cursor-pointer active:scale-95 shadow-cyan-950/40'
                }`}
              >
                {isRegenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
                    <span>جاري التوليد...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4 shrink-0" />
                    <span>إعادة توليد المشهد</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Optional Custom Bullet Points / Content Input & Duration */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="flex flex-col gap-1.5 md:col-span-10">
              <label className="text-slate-400 font-medium">محاور المحتوى الاختيارية (مفصولة بـ | أو سطر جديد للبطاقات والخط الزمني):</label>
              <input
                type="text"
                value={contentText}
                disabled={isRegenerating}
                onChange={(e) => setContentText(e.target.value)}
                placeholder="مثال: سرعة المعالجة: تصدير فوري في المتصفح | جودة سينمائية: دعم 1080p و 60fps | مرونة كاملة: قوالب حركية متعددة"
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-200 outline-none focus:border-cyan-500 transition-colors"
              />
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-2">
              <label className="text-slate-400 font-medium">المدة (Duration):</label>
              <select
                value={durationSec}
                disabled={isRegenerating}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white outline-none focus:border-cyan-500 transition-colors"
              >
                <option value={5}>5 ثوانٍ</option>
                <option value={10}>10 ثوانٍ</option>
                <option value={15}>15 ثانية</option>
              </select>
            </div>
          </div>

          {/* Verification Presets & Active Scene Metadata Status */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-slate-400 text-[11px] font-medium">سيناريوهات التحقق:</span>
              <button
                type="button"
                disabled={isRegenerating}
                onClick={() => handleRegenerateScene({ title: 'Muejam Studio — AI Video Editor', primaryColor: '#0062A8', strategy: 'auto' })}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-[11px] transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-[#0062A8] inline-block" />
                Test A (#0062A8)
              </button>
              <button
                type="button"
                disabled={isRegenerating}
                onClick={() => handleRegenerateScene({ title: 'Create Professional Videos with Remotion', primaryColor: '#E63946', strategy: 'auto' })}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-700 text-[11px] transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-[#E63946] inline-block" />
                Test B (#E63946)
              </button>
              <button
                type="button"
                disabled={isRegenerating}
                onClick={() => handleRegenerateScene({ title: 'مستقبل صناعة الفيديو بالذكاء الاصطناعي', primaryColor: '#16A085', strategy: 'auto' })}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 text-[11px] transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <span className="w-2 h-2 rounded-full bg-[#16A085] inline-block" />
                Test C (#16A085)
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap text-[11px]">
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-cyan-950/60 border border-cyan-800/50 text-cyan-300 font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                النمط النشط: {sceneResult.strategyLabelAr} ({sceneResult.variantName})
              </span>
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 text-slate-300 font-mono">
                <Layers className="w-3.5 h-3.5 text-emerald-400" />
                {sceneResult.validation.stats.elementCount} عناصر
              </span>
            </div>
          </div>
        </div>

        {/* Remotion Player Container (Forced LTR viewport boundary, keyed by generationId to reset frame to 0) */}
        <div className="flex flex-col gap-4" dir="ltr">
          <RemotionPlayerBridge
            key={generationId}
            document={sceneResult.document}
            autoPlay={false}
          />
        </div>

        {/* Browser-Side In-Memory Export Card (@remotion/web-renderer) */}
        <RemotionWebExportCard
          key={generationId}
          document={sceneResult.document}
          title={headline || sceneResult.document.name}
        />

        {/* Architecture Diagnostics */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-5 rounded-2xl bg-slate-900/40 border border-slate-800/80 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-cyan-400 font-semibold text-sm">
              <Code2 className="w-4 h-4" />
              <span>مسار رندرة المتصفح (Client-Side Pipeline)</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Native Timeline ← MotionGraphicsDocument ← ProjectToRemotionAdapter ← MuejamRemotionComposition ← renderMediaOnWeb() ← WebCodecs MP4
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/40 border border-slate-800/80 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
              <ShieldCheck className="w-4 h-4" />
              <span>حماية التايملاين الأصلي (Zero Regressions)</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              التايملاين الأصلي، الـ Export الحقيقي عبر FFmpeg، ونظام الذكاء الاصطناعي ومكتبة الصوت تعمل بنسبة 100% كما هي دون أي مساس.
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/40 border border-slate-800/80 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-purple-400 font-semibold text-sm">
              <Cpu className="w-4 h-4" />
              <span>فاحص التوافق المسبق (Compatibility Preflight)</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              فحص شامل لتوافق WebCodecs وH.264 وAAC، مع تحليل قيود CSS Canvas لضمان عدم تصدير أي فيديو ناقص أو تالف بصمت.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

