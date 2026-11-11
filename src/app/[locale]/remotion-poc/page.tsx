'use client';

/**
 * Muejam Studio — Isolated Remotion POC Test Bench
 *
 * Dedicated standalone verification page for Remotion Composition & Rendering Backend.
 * Renders the representative canonical 10-second Arabic Explainer Scene
 * through Remotion without modifying project data or the Native Timeline.
 */

import React, { useState } from 'react';
import { createArabicExplainer10sScene } from '@/lib/motion-graphics/code-authored/sample-scenes/arabic-explainer-10s';
import { RemotionPlayerBridge } from '@/remotion/components/RemotionPlayerBridge';
import { RemotionWebExportCard } from '@/remotion/components/RemotionWebExportCard';
import { PlayCircle, ShieldCheck, Cpu, Code2, RefreshCw } from 'lucide-react';

export default function RemotionPocPage() {
  const [headline, setHeadline] = useState('تحكّم برمجي كامل في كل حركة وإطار');
  const [primaryColor, setPrimaryColor] = useState('#0062A8');
  const [accentColor, setAccentColor] = useState('#0084D6');
  const [sceneKey, setSceneKey] = useState(0);

  // Generate canonical document deterministically
  const sample = React.useMemo(() => {
    return createArabicExplainer10sScene({
      headline,
      primaryColor,
      accentColor,
      duration: 10.0,
    });
  }, [headline, primaryColor, accentColor, sceneKey]);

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
              onChange={(e) => setHeadline(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white outline-none focus:border-cyan-500"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-slate-400 font-medium">اللون الرئيسي (Primary):</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="w-9 h-9 rounded cursor-pointer bg-transparent border-0"
              />
              <span className="font-mono text-slate-300">{primaryColor}</span>
            </div>
          </div>

          <div className="flex items-end">
            <button
              onClick={() => setSceneKey((k) => k + 1)}
              className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-colors flex items-center justify-center gap-1.5 font-medium"
            >
              <RefreshCw className="w-4 h-4" />
              إعادة توليد المشهد
            </button>
          </div>
        </div>

        {/* Remotion Player Container (Forced LTR viewport boundary) */}
        <div className="flex flex-col gap-4" dir="ltr">
          <RemotionPlayerBridge document={sample.nativeDocument} autoPlay={false} />
        </div>

        {/* Browser-Side In-Memory Export Card (@remotion/web-renderer) */}
        <RemotionWebExportCard document={sample.nativeDocument} title="arabic-explainer-10s" />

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

