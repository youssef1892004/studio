'use client';

import React, { useState, useEffect } from 'react';
import { Sparkles, Plus, Play, Pause, Check, Code2, Film, Layers, Sliders, ExternalLink, Search, X, Filter, Terminal, ShieldCheck, Palette, Type, RefreshCw, Zap } from 'lucide-react';
import { BUILTIN_MOTION_TEMPLATES, BuiltinMotionTemplate } from '@/lib/motion-graphics/templates';
import { MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import { compileMotionGraphicsDocument } from '@/lib/motion-graphics/compiler';
import { MotionGraphicsPreviewFrame } from '../motion-graphics/MotionGraphicsPreviewFrame';
import { MotionGraphicsGeneratorModal } from '../motion-graphics/MotionGraphicsGeneratorModal';
import { TimelineItem } from '@/lib/types';
import { createDefaultRemotionScene } from '@/lib/remotion/templates';
import { RemotionSceneDocument } from '@/lib/remotion/types';
import { RemotionPlayer } from '../remotion/RemotionPlayer';
import { CodeAuthoredPreviewFrame } from '../motion-graphics/CodeAuthoredPreviewFrame';
import { createArabicExplainer10sScene } from '@/lib/motion-graphics/code-authored/sample-scenes/arabic-explainer-10s';
import { CodeSceneAuthoringEngine } from '@/lib/motion-graphics/code-authored/authoring-engine';
import { CodeAuthoredSceneContract } from '@/lib/motion-graphics/code-authored/types';
import { v4 as uuidv4 } from 'uuid';

export interface MotionGraphicsPanelProps {
  onInsertScene: (item: TimelineItem) => void;
  aspectRatio?: '16:9' | '9:16' | '1:1';
}

export const MotionGraphicsPanel: React.FC<MotionGraphicsPanelProps> = ({
  onInsertScene,
  aspectRatio = '16:9',
}) => {
  // Engine Switcher Tab: 'html_css' (Default), 'code_authored' (Phase 7D Prototype), or 'remotion' (Phase 7A PoC)
  const [engineTab, setEngineTab] = useState<'html_css' | 'code_authored' | 'remotion'>('html_css');

  // Existing HTML/CSS state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [addedTemplateId, setAddedTemplateId] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Phase 7D: Code-Authored Prototype state
  const [codeHeadline, setCodeHeadline] = useState('تحكّم برمجي كامل في كل حركة وإطار');
  const [codePrimaryColor, setCodePrimaryColor] = useState('#00B4D8');
  const [codeContract, setCodeContract] = useState<CodeAuthoredSceneContract>(() =>
    createArabicExplainer10sScene({
      headline: 'تحكّم برمجي كامل في كل حركة وإطار',
      duration: 10.0,
      primaryColor: '#00B4D8',
    })
  );
  const [codePlayTime, setCodePlayTime] = useState(0);
  const [isCodePlaying, setIsCodePlaying] = useState(false);
  const [codeAdded, setCodeAdded] = useState(false);

  // Remotion PoC state
  const [remotionDoc, setRemotionDoc] = useState<RemotionSceneDocument>(() => createDefaultRemotionScene());
  const [remotionAdded, setRemotionAdded] = useState(false);

  // Playback timer for code-authored preview
  useEffect(() => {
    if (engineTab !== 'code_authored' || !isCodePlaying) return;
    const interval = setInterval(() => {
      setCodePlayTime((prev) => {
        const next = prev + 0.05;
        return next >= codeContract.duration ? 0 : next;
      });
    }, 50);
    return () => clearInterval(interval);
  }, [engineTab, isCodePlaying, codeContract.duration]);

  const handleUpdateCodeScene = (newHeadline: string, newColor: string) => {
    setCodeHeadline(newHeadline);
    setCodePrimaryColor(newColor);
    const updated = CodeSceneAuthoringEngine.authorScene({
      prompt: newHeadline,
      headline: newHeadline,
      duration: 10.0,
      primaryColor: newColor,
    });
    setCodeContract(updated);
  };

  const handleInsertCodeScene = () => {
    const newItem = CodeSceneAuthoringEngine.createTimelineItem(codeContract, 0);
    onInsertScene(newItem);
    setCodeAdded(true);
    setTimeout(() => setCodeAdded(false), 2500);
  };

  const CATEGORIES = [
    { id: 'all', label: 'الكل', count: BUILTIN_MOTION_TEMPLATES.length },
    { id: 'titles', label: 'نصوص وتيبوجرافي', count: BUILTIN_MOTION_TEMPLATES.filter(t => t.category === 'titles').length },
    { id: 'split_screen', label: 'شاشات مقسمة', count: BUILTIN_MOTION_TEMPLATES.filter(t => t.category === 'split_screen' || t.category === 'branding').length },
    { id: 'product', label: 'عرض المنتجات', count: BUILTIN_MOTION_TEMPLATES.filter(t => t.category === 'product' || t.category === 'saas').length },
    { id: 'infographics', label: 'بيانات ومخططات', count: BUILTIN_MOTION_TEMPLATES.filter(t => t.category === 'infographics' || t.category === 'data' || t.category === 'outros').length },
  ];

  const filteredTemplates = BUILTIN_MOTION_TEMPLATES.filter((tmpl) => {
    const matchesCategory =
      selectedCategory === 'all' ||
      (selectedCategory === 'titles' && tmpl.category === 'titles') ||
      (selectedCategory === 'split_screen' && (tmpl.category === 'split_screen' || tmpl.category === 'branding')) ||
      (selectedCategory === 'product' && (tmpl.category === 'product' || tmpl.category === 'saas')) ||
      (selectedCategory === 'infographics' && (tmpl.category === 'infographics' || tmpl.category === 'data' || tmpl.category === 'outros'));

    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      tmpl.name.toLowerCase().includes(q) ||
      tmpl.description.toLowerCase().includes(q);

    return matchesCategory && matchesSearch;
  });

  const handleInsertTemplate = (template: BuiltinMotionTemplate) => {
    const docCopy: MotionGraphicsDocument = JSON.parse(JSON.stringify(template.defaultDoc));
    docCopy.id = uuidv4();

    const newItem: TimelineItem = {
      id: uuidv4(),
      type: 'scene',
      start: 0,
      duration: docCopy.duration || template.duration,
      content: docCopy.name || template.name,
      motionGraphics: docCopy,
      visible: true,
      transform: {
        x: (docCopy.width || 1920) / 2,
        y: (docCopy.height || 1080) / 2,
        scale: 1,
        rotation: 0,
      },
    };

    onInsertScene(newItem);
    setAddedTemplateId(template.id);
    setTimeout(() => {
      setAddedTemplateId((curr) => (curr === template.id ? null : curr));
    }, 2200);
  };

  const handleInsertRemotionScene = () => {
    const docCopy: RemotionSceneDocument = JSON.parse(JSON.stringify(remotionDoc));
    docCopy.id = uuidv4();
    const fps = docCopy.fps || 30;
    const durSec = docCopy.durationInFrames / fps;

    const newItem: TimelineItem = {
      id: uuidv4(),
      type: 'scene',
      start: 0,
      duration: durSec,
      content: docCopy.title || 'Remotion Composition',
      remotionScene: docCopy,
      visible: true,
      transform: {
        x: (docCopy.width || 1920) / 2,
        y: (docCopy.height || 1080) / 2,
        scale: 1,
        rotation: 0,
      },
    };

    onInsertScene(newItem);
    setRemotionAdded(true);
    setTimeout(() => setRemotionAdded(false), 2500);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col p-4 space-y-4 overflow-y-auto custom-scrollbar bg-studio-panel" dir="rtl">
      {/* 0. Top Engine Switcher Tabs */}
      <div className="grid grid-cols-3 gap-1.5 p-1 bg-black/40 rounded-xl border border-white/10 select-none">
        <button
          onClick={() => setEngineTab('html_css')}
          className={`py-2 px-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            engineTab === 'html_css'
              ? 'bg-gradient-to-r from-[#00B4D8] to-[#0077B6] text-white shadow-md shadow-[#00B4D8]/20'
              : 'text-white/60 hover:text-white hover:bg-white/5'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>القوالب (32)</span>
        </button>

        <button
          onClick={() => setEngineTab('code_authored')}
          className={`py-2 px-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            engineTab === 'code_authored'
              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-500/20'
              : 'text-white/60 hover:text-white hover:bg-white/5'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>المشهد البرمجي (7D)</span>
          <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-400/20 text-emerald-300 font-mono">جديد</span>
        </button>

        <button
          onClick={() => setEngineTab('remotion')}
          className={`py-2 px-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            engineTab === 'remotion'
              ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-md shadow-sky-500/20'
              : 'text-white/60 hover:text-white hover:bg-white/5'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          <span>Remotion</span>
          <span className="text-[9px] px-1 py-0.2 rounded bg-sky-400/20 text-sky-300 font-mono">PoC</span>
        </button>
      </div>

      {/* =========================================================================
          TAB 1: EXISTING HTML/CSS MOTION GRAPHICS ENGINE (100% Intact & Untouched)
         ========================================================================= */}
      {engineTab === 'html_css' && (
        <>
          {/* Banner & AI Generator Trigger */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-[#00B4D8]/20 via-[#07162C] to-[#0A1826] border border-[#00B4D8]/30 shadow-lg shadow-[#00B4D8]/10 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#00B4D8] flex items-center justify-center text-black flex-shrink-0 shadow-md shadow-[#00B4D8]/30">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span>محرك الموشن جرافيك الذكي</span>
                  <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-[#00B4D8]/25 text-[#00B4D8] font-mono border border-[#00B4D8]/30">
                    HTML/CSS
                  </span>
                </h3>
                <p className="text-[11px] text-white/70">توليد نصوص حركية ومشاهد تفاعلية بجودة سينمائية فورية</p>
              </div>
            </div>

            <button
              onClick={() => setIsModalOpen(true)}
              className="w-full py-2.5 px-3 rounded-lg bg-gradient-to-r from-[#00B4D8] to-[#0077B6] hover:from-[#0096C7] hover:to-[#023E8A] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-[#00B4D8]/20 transition-all cursor-pointer active:scale-[0.98]"
            >
              <Sparkles className="w-4 h-4 text-white" />
              <span>توليد مشهد موشن بالذكاء الاصطناعي</span>
            </button>
          </div>

          {/* Built-in Templates Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-white/90">مكتبة التصاميم الحركية (32 نمطاً)</h4>
              <span className="text-[10px] text-[#00B4D8] font-medium bg-[#00B4D8]/10 px-2 py-0.5 rounded-full border border-[#00B4D8]/20">
                {filteredTemplates.length} متاح
              </span>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none select-none">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                    selectedCategory === cat.id
                      ? 'bg-[#00B4D8] text-black font-bold shadow-sm'
                      : 'bg-white/5 text-white/70 hover:bg-white/10 hover:text-white border border-white/5'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className={`text-[9px] px-1 rounded-full ${
                    selectedCategory === cat.id ? 'bg-black/20 text-black' : 'bg-white/10 text-white/60'
                  }`}>
                    {cat.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Search Input Bar */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/40 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="البحث في مكتبة الموشن جرافيك..."
                className="w-full pr-8 pl-8 py-1.5 rounded-lg bg-black/30 border border-white/10 text-xs text-white placeholder-white/30 focus:outline-none focus:border-[#00B4D8]/50 transition-colors"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Template Cards List */}
            <div className="space-y-3.5">
              {filteredTemplates.map((tmpl) => {
                const isPreviewing = activePreviewId === tmpl.id;
                const isAdded = addedTemplateId === tmpl.id;

                return (
                  <div
                    key={tmpl.id}
                    draggable
                    onDragStart={(e) => {
                      const payload = JSON.stringify({
                        action: 'add-motion',
                        type: 'scene',
                        templateId: tmpl.id,
                        name: tmpl.name,
                        duration: tmpl.defaultDoc.duration || tmpl.duration,
                      });
                      e.dataTransfer.setData('application/json', payload);
                      e.dataTransfer.setData('text/plain', payload);
                      e.dataTransfer.setData('application/x-muejam-media-visual', 'scene');
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    title="اسحب وأفلت في أي مكان على التايم لاين"
                    className="bg-white/[0.03] border border-white/10 hover:border-[#3b82f6]/50 rounded-xl overflow-hidden transition-all group shadow-sm cursor-grab active:cursor-grabbing"
                  >
                    {/* Mini Preview or Animated Thumb */}
                    <div className="w-full aspect-video bg-[#050A14] relative overflow-hidden flex items-center justify-center border-b border-white/5">
                      <MotionGraphicsPreviewFrame
                        document={tmpl.defaultDoc}
                        currentTime={isPreviewing ? 0 : 1.5}
                        isPlaying={isPreviewing}
                        className="w-full h-full pointer-events-none"
                      />

                      {/* Top Overlay Controls */}
                      <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-auto">
                        <span className="px-2 py-0.5 rounded bg-black/70 text-[#00B4D8] text-[9px] font-mono border border-white/10 backdrop-blur-sm">
                          {tmpl.duration}s
                        </span>

                        <button
                          onClick={() => setActivePreviewId(isPreviewing ? null : tmpl.id)}
                          className={`px-2.5 py-1 rounded-md text-[10px] font-medium backdrop-blur-md border flex items-center gap-1.5 transition-all cursor-pointer ${
                            isPreviewing
                              ? 'bg-red-500/80 hover:bg-red-600 text-white border-red-400/40 shadow-sm'
                              : 'bg-black/75 hover:bg-black/95 text-white border-white/15'
                          }`}
                        >
                          {isPreviewing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 text-[#00B4D8]" />}
                          <span>{isPreviewing ? 'إيقاف' : 'معاينة'}</span>
                        </button>
                      </div>

                      {/* Previewing Status Indicator */}
                      {isPreviewing && (
                        <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-[#00B4D8]/20 border border-[#00B4D8]/40 backdrop-blur-sm flex items-center gap-1.5 pointer-events-none">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#00B4D8] animate-ping" />
                          <span className="text-[9px] text-[#00B4D8] font-medium">جارٍ العرض الحركي</span>
                        </div>
                      )}
                    </div>

                    {/* Details & Insert Button */}
                    <div className="p-3 flex items-center justify-between gap-3">
                      <div className="space-y-0.5 flex-1 min-w-0">
                        <div className="text-xs font-bold text-white group-hover:text-[#00B4D8] transition-colors truncate">
                          {tmpl.name}
                        </div>
                        <div className="text-[10px] text-white/50 truncate">
                          {tmpl.description}
                        </div>
                      </div>

                      <button
                        onClick={() => handleInsertTemplate(tmpl)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all flex-shrink-0 cursor-pointer active:scale-95 ${
                          isAdded
                            ? 'bg-emerald-500 text-black shadow-md shadow-emerald-500/20'
                            : 'bg-[#00B4D8]/15 hover:bg-[#00B4D8] text-[#00B4D8] hover:text-black border border-[#00B4D8]/30'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                            <span>تمت الإضافة ✓</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>إضافة للتايم لاين</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Generator Modal */}
          {isModalOpen && (
            <MotionGraphicsGeneratorModal
              isOpen={isModalOpen}
              onClose={() => setIsModalOpen(false)}
              onInsertScene={onInsertScene}
              aspectRatio={aspectRatio}
            />
          )}
        </>
      )}

      {/* =========================================================================
          TAB 2: REMOTION REACT PROOF OF CONCEPT (Phase 7A Isolated PoC)
         ========================================================================= */}
      {engineTab === 'remotion' && (
        <div className="space-y-4">
          {/* Header Banner */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-sky-900/30 via-[#0C1020] to-[#0A0D18] border border-sky-500/30 shadow-lg shadow-sky-500/10 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-gradient-to-tr from-sky-500 to-indigo-500 flex items-center justify-center text-white flex-shrink-0 shadow-md">
                  <Code2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <span>Remotion Video Engine</span>
                    <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-sky-500/25 text-sky-300 font-mono border border-sky-500/30">
                      PoC v1.0
                    </span>
                  </h3>
                  <p className="text-[11px] text-white/70">رندرة برمجية عبر React مع تحكم إطار بإطار ودعم النصوص العربية</p>
                </div>
              </div>
            </div>

            {/* Feature Pills */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className="text-[10px] bg-white/5 border border-white/10 px-2 py-0.5 rounded text-white/80">
                Kinetic Arabic Typography
              </span>
              <span className="text-[10px] bg-white/5 border border-white/10 px-2 py-0.5 rounded text-white/80">
                3 Sequential Cards
              </span>
              <span className="text-[10px] bg-white/5 border border-white/10 px-2 py-0.5 rounded text-white/80">
                Animated Counter & Progress
              </span>
            </div>
          </div>

          {/* Interactive Remotion Player (Live Scrubbing & Frame-seeking) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-white/90">معاينة المشهد التفاعلي (Interactive Preview)</h4>
              <span className="text-[10px] text-sky-400 font-mono bg-sky-500/10 px-2 py-0.5 rounded border border-sky-500/20">
                {((remotionDoc.durationInFrames || 240) / (remotionDoc.fps || 30)).toFixed(1)}s • 30 FPS
              </span>
            </div>

            <RemotionPlayer document={remotionDoc} />
          </div>

          {/* Insert to Native Timeline Button */}
          <button
            onClick={handleInsertRemotionScene}
            className={`w-full py-3 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-xl transition-all cursor-pointer active:scale-[0.98] ${
              remotionAdded
                ? 'bg-emerald-500 text-black shadow-emerald-500/20'
                : 'bg-gradient-to-r from-sky-600 via-indigo-600 to-[#00B4D8] hover:from-sky-500 hover:to-[#0096C7] text-white shadow-sky-600/25'
            }`}
          >
            {remotionAdded ? (
              <>
                <Check className="w-4 h-4 stroke-[3]" />
                <span>تم إدراج مشهد Remotion في التايم لاين بنجاح ✓</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>إدراج المشهد في التايم لاين (Durable Timeline Scene)</span>
              </>
            )}
          </button>

          {/* Quick Info & Editable Notice */}
          <div className="p-3 rounded-xl bg-white/[0.03] border border-white/5 space-y-2 text-[11px] text-white/70 leading-relaxed">
            <div className="font-bold text-white flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-sky-400" />
              <span>التحكم وتعديل الخصائص:</span>
            </div>
            <p>
              عند إدراج المشهد وتحديده على التايم لاين، ستظهر لوحة الخصائص المخصصة (<span className="text-sky-300 font-mono">RemotionInspector</span>) على اليمين لتعديل النصوص، الألوان، العداد الرقمي، والمدة بشكل مباشر ومستمر.
            </p>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 3: PHASE 7D AI-AUTHORED HTML/CSS/JAVASCRIPT PROTOTYPE
         ========================================================================= */}
      {engineTab === 'code_authored' && (
        <div className="space-y-4">
          {/* Header Card */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-emerald-600/20 via-[#07162C] to-[#0A1826] border border-emerald-500/30 shadow-lg shadow-emerald-500/10 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-500 flex items-center justify-center text-black flex-shrink-0 shadow-md shadow-emerald-500/30">
                <Terminal className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span>المشهد البرمجي الذكي (Code-Authored)</span>
                  <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-400 font-mono border border-emerald-500/30">
                    Phase 7D Prototype
                  </span>
                </h3>
                <p className="text-[11px] text-white/70">مشهد توضيحي عربي مخصص (10 ثوانٍ) مولّد بالكامل عبر كود HTML/CSS/JS حتمي</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                ⏱️ مدة دقيقة: 10.0s (300 إطار @ 30 FPS)
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-medium">
                🎬 تحويل حركي من شاشة كاملة لثلثين
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 font-medium">
                📊 رسم تخطيطي من 3 مراحل
              </span>
            </div>
          </div>

          {/* Interactive Dual-Mode Preview Frame */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-white/90">معاينة المشهد الحتمي والتعديل المباشر (Interactive Canvas)</h4>
              <span className="text-[10px] text-emerald-400 font-mono bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                {codePlayTime.toFixed(2)}s / 10.0s
              </span>
            </div>

            <CodeAuthoredPreviewFrame
              contract={codeContract}
              currentTime={codePlayTime}
              isPlaying={isCodePlaying}
              onSeek={(t) => setCodePlayTime(t)}
              onTogglePlay={() => setIsCodePlaying(!isCodePlaying)}
              onUpdateDocument={(newDoc) => {
                const compiled = compileMotionGraphicsDocument(newDoc);
                setCodeContract((prev) => ({
                  ...prev,
                  duration: newDoc.duration || prev.duration,
                  nativeDocument: newDoc,
                  source: {
                    html: compiled.html,
                    css: compiled.css,
                    js: compiled.js,
                    fullDocument: compiled.fullDocument,
                  },
                }));
              }}
            />

            {/* Scrubber Controls */}
            <div className="p-3 bg-black/40 rounded-xl border border-white/10 space-y-2.5">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setIsCodePlaying(!isCodePlaying)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                    isCodePlaying
                      ? 'bg-amber-500 text-black'
                      : 'bg-[#00B4D8] text-black shadow-md shadow-[#00B4D8]/20'
                  }`}
                >
                  {isCodePlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-black" />}
                </button>

                <input
                  type="range"
                  min="0"
                  max="10.0"
                  step="0.05"
                  value={codePlayTime}
                  onChange={(e) => {
                    setIsCodePlaying(false);
                    setCodePlayTime(parseFloat(e.target.value));
                  }}
                  className="flex-1 accent-[#00B4D8] h-1.5 bg-white/10 rounded-lg cursor-pointer"
                />

                <span className="font-mono text-xs text-white/80 w-12 text-center">
                  {codePlayTime.toFixed(1)}s
                </span>
              </div>

              {/* Quick Jump Buttons across Phases */}
              <div className="flex items-center justify-between gap-1 pt-1 text-[10px]">
                <button
                  onClick={() => { setIsCodePlaying(false); setCodePlayTime(0.0); }}
                  className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                >
                  البداية (0s)
                </button>
                <button
                  onClick={() => { setIsCodePlaying(false); setCodePlayTime(1.8); }}
                  className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                >
                  الانتقال لثلثين (1.8s)
                </button>
                <button
                  onClick={() => { setIsCodePlaying(false); setCodePlayTime(3.8); }}
                  className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                >
                  الرسم التخطيطي (3.8s)
                </button>
                <button
                  onClick={() => { setIsCodePlaying(false); setCodePlayTime(7.5); }}
                  className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                >
                  التعليق التوضيحي (7.5s)
                </button>
                <button
                  onClick={() => { setIsCodePlaying(false); setCodePlayTime(9.6); }}
                  className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                >
                  الختام (9.6s)
                </button>
              </div>
            </div>
          </div>

          {/* Live Editable Properties */}
          <div className="p-3.5 bg-white/[0.03] border border-white/10 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                <span>تعديل خصائص المشهد البرمجي الحية:</span>
              </h4>
              <span className="text-[10px] text-white/50">تحديث فوري بالكود</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] text-white/70 flex items-center gap-1">
                <Type className="w-3 h-3 text-[#00B4D8]" />
                <span>عنوان المشهد الرئيسي (Headline Text):</span>
              </label>
              <input
                type="text"
                value={codeHeadline}
                onChange={(e) => handleUpdateCodeScene(e.target.value, codePrimaryColor)}
                className="w-full px-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-xs text-white placeholder-white/30 focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            <div className="flex items-center gap-3">
              <label className="text-[11px] text-white/70 flex items-center gap-1">
                <Palette className="w-3 h-3 text-[#00B4D8]" />
                <span>اللون الأساسي:</span>
              </label>
              <input
                type="color"
                value={codePrimaryColor}
                onChange={(e) => handleUpdateCodeScene(codeHeadline, e.target.value)}
                className="w-7 h-7 rounded border border-white/20 bg-transparent cursor-pointer"
              />
              <span className="font-mono text-xs text-white/70">{codePrimaryColor}</span>
            </div>
          </div>

          {/* Security & Isolation Status */}
          <div className="p-3 bg-emerald-500/10 border border-emerald-500/25 rounded-xl space-y-1.5 text-[11px]">
            <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
              <ShieldCheck className="w-4 h-4 stroke-[2.5]" />
              <span>فحص الأمان والعزل الحتمي (Security & Determinism Gate):</span>
            </div>
            <ul className="text-white/70 space-y-0.5 pr-4 list-disc text-[10px]">
              <li>صفر طلبات شبكة خارجية (Zero network requests / Zero eval)</li>
              <li>عزل كامل عن كوكيز ومفاتيح API الخاصة بالمنصة (Isolated Sandbox)</li>
              <li>واجهة تحكم زمنية حتمية (window.renderFrame / window.DURATION)</li>
              <li>تطابق 100% بين معاينة الكانفاس وتصدير GPU الفعلي</li>
            </ul>
          </div>

          {/* Insert to Timeline Button */}
          <button
            onClick={handleInsertCodeScene}
            className={`w-full py-3 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-xl transition-all cursor-pointer active:scale-[0.98] ${
              codeAdded
                ? 'bg-emerald-500 text-black shadow-emerald-500/20'
                : 'bg-gradient-to-r from-emerald-600 via-teal-600 to-[#00B4D8] hover:from-emerald-500 hover:to-[#0096C7] text-white shadow-emerald-600/25'
            }`}
          >
            {codeAdded ? (
              <>
                <Check className="w-4 h-4 stroke-[3]" />
                <span>تم إدراج المشهد البرمجي في التايم لاين بنجاح ✓</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>إدراج المشهد البرمجي في التايم لاين (Durable Native Scene)</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
