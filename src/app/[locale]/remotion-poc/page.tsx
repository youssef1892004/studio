'use client';

/**
 * Muejam Studio — Isolated Remotion POC Test Bench
 *
 * Dedicated standalone verification page for Remotion Composition & Rendering Backend.
 * Renders the representative canonical 10-second Arabic Explainer Scene
 * through Remotion without modifying project data or the Native Timeline.
 */

import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { createArabicExplainer10sScene } from '@/lib/motion-graphics/code-authored/sample-scenes/arabic-explainer-10s';
import { RemotionPlayerBridge } from '@/remotion/components/RemotionPlayerBridge';
import { RemotionWebExportCard } from '@/remotion/components/RemotionWebExportCard';
import { PlayCircle, ShieldCheck, Cpu, Code2, RefreshCw, Loader2 } from 'lucide-react';

export default function RemotionPocPage() {
  // Input form draft values
  const [headline, setHeadline] = useState('تحكّم برمجي كامل في كل حركة وإطار');
  const [primaryColor, setPrimaryColor] = useState('#0062A8');
  const [accentColor, setAccentColor] = useState('#0084D6');

  // Loading feedback & committed scene state
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [sceneContract, setSceneContract] = useState(() =>
    createArabicExplainer10sScene({
      sceneId: `code_scene_ar_10s_init`,
      headline: 'تحكّم برمجي كامل في كل حركة وإطار',
      primaryColor: '#0062A8',
      accentColor: '#0084D6',
      duration: 10.0,
    })
  );
  const [generationId, setGenerationId] = useState('init');

  // Real scene regeneration handler
  const handleRegenerateScene = async () => {
    if (isRegenerating) return;

    setIsRegenerating(true);
    console.log('[RemotionPOC] Regenerating scene with:', {
      headline,
      primaryColor,
      accentColor,
    });

    try {
      // Yield briefly so React renders the disabled loading button immediately
      await new Promise((resolve) => setTimeout(resolve, 60));

      const newSceneId = `code_scene_ar_10s_${Date.now()}`;
      const newScene = createArabicExplainer10sScene({
        sceneId: newSceneId,
        headline: headline.trim() || 'تحكّم برمجي كامل في كل حركة وإطار',
        primaryColor,
        accentColor,
        duration: 10.0,
      });

      // Immutable state update: pass new document to Remotion preview and reset to frame 0
      setSceneContract(newScene);
      setGenerationId(newSceneId);

      toast.success('تمت إعادة توليد المشهد وتحديث المعاينة بنجاح!');
    } catch (err: any) {
      console.error('[RemotionPOC] Scene regeneration failed:', err);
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
              <span>Muejam Studio — Remotion Architecture POC</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-white">
              محرك الرندرة والتركيب البصري عبر Remotion
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              إثبات توافق وتشغيل وثيقة MotionGraphicsDocument كاملة بمعدل 30 إطار/ثانية دون استبدال التايملاين
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs px-3 py-1.5 rounded-full flex items-center gap-1.5 font-medium">
              <ShieldCheck className="w-4 h-4" />
              Native Timeline Protected
            </span>
            <span className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 text-xs px-3 py-1.5 rounded-full flex items-center gap-1.5 font-medium">
              <Cpu className="w-4 h-4" />
              Frame-Based Architecture
            </span>
          </div>
        </div>

        {/* Dynamic Controls Bar */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-900/60 border border-slate-800 text-xs">
          <div className="flex flex-col gap-1.5 md:col-span-2">
            <label className="text-slate-400 font-medium">العنوان الرئيسي للمشهد (Dynamic Title):</label>
            <input
              type="text"
              value={headline}
              disabled={isRegenerating}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="اكتب عنوان المشهد هنا..."
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white outline-none focus:border-cyan-500 transition-colors"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-slate-400 font-medium">اللون الرئيسي (Primary):</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={primaryColor}
                disabled={isRegenerating}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="w-9 h-9 rounded cursor-pointer bg-transparent border-0"
              />
              <span className="font-mono text-slate-300">{primaryColor}</span>
            </div>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={handleRegenerateScene}
              disabled={isRegenerating}
              className={`w-full py-2.5 rounded-lg transition-all flex items-center justify-center gap-2 font-medium text-xs shadow-md ${
                isRegenerating
                  ? 'bg-slate-800 text-slate-400 cursor-wait border border-slate-700'
                  : 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white cursor-pointer active:scale-95 shadow-cyan-950/40'
              }`}
            >
              {isRegenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
                  <span>جاري إعادة توليد المشهد...</span>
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

        {/* Remotion Player Container (Forced LTR viewport boundary, keyed by generationId to reset frame to 0) */}
        <div className="flex flex-col gap-4" dir="ltr">
          <RemotionPlayerBridge
            key={generationId}
            document={sceneContract.nativeDocument}
            autoPlay={false}
          />
        </div>

        {/* Browser-Side In-Memory Export Card (@remotion/web-renderer) */}
        <RemotionWebExportCard
          key={generationId}
          document={sceneContract.nativeDocument}
          title={headline || sceneContract.nativeDocument.name}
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

