'use client';

import React, { useState, useRef, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  Sparkles,
  Play,
  RotateCcw,
  Check,
  Copy,
  Code2,
  Eye,
  Sliders,
  Layers,
  Clock,
  Palette,
  X,
  Upload,
  FolderOpen,
  Film,
  Zap,
  ArrowRight,
  Monitor,
  Smartphone,
  Square,
  FileCode,
  Cpu,
} from 'lucide-react';
import { MotionGraphicsDocument, MotionArtDirection } from '@/lib/motion-graphics/types';

export interface AIMotionSceneCreatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyToTimeline: (document: MotionGraphicsDocument, duration: number) => void;
  projectAssets?: Array<{ url: string; name?: string; type?: string }>;
  defaultAspectRatio?: '16:9' | '9:16' | '1:1';
}

const QUICK_PROMPTS = [
  {
    id: 'prompt_teal',
    title: 'مخطط تقني سيبراني (Dark Teal Technical)',
    prompt:
      'أنشئ مشهد موشن جرافيك 10 ثوانٍ يشرح كيفية معالجة الذكاء الاصطناعي للمعلومات المعقدة. بهوية تيل تقنية داكنة (Dark Teal Technical)، وعُقد متصلة تظهر تدريجياً، وعنوان مركزي مع تمييز الكلمات، وعداد دقة حي.',
    category: 'تقني / خوارزميات',
  },
  {
    id: 'prompt_warm',
    title: 'وثائقي سينمائي دافئ (Cinematic Warm)',
    prompt:
      'أنشئ مشهد وثائقي سينمائي دافئ 10 ثوانٍ عن اللحظات التاريخية الفاصلة. استخدم ألوان العنبر والبرتقالي الدافئ مع الأسود الكربوني، وإضاءة مسلطة درامية، وعنواناً غير متماثل عريض، وإحصائية تأثير قياسية.',
    category: 'سينمائي / تاريخي',
  },
  {
    id: 'prompt_minimal',
    title: 'تقرير تحريري بسيط (Editorial Minimal)',
    prompt:
      'أنشئ مشهد تحريري بسيط 10 ثوانٍ لتقرير استراتيجي مالي. استخدم خلفية بيضاء عاجية ناصعة مع خط فاصل قرمزي أنيق، وتيبوغرافي أسود متباين مع مساحات بيضاء واسعة، وأرقام إحصائية واضحة.',
    category: 'تحريري / استراتيجي',
  },
  {
    id: 'prompt_creative',
    title: 'استعراض وكالة إبداعية (Vibrant Creative)',
    prompt:
      'أنشئ استعراض أعمال راقٍ لوكالة إبداعية 10 ثوانٍ بتدرج لوني أرجواني ووردي نيون، مع إطار متصفح رقمي عائم، وهاتف ذكي، وبطاقات مشاريع متراكبة، وعداد مشاريع مكتملة.',
    category: 'إبداعي / شو ريل',
  },
  {
    id: 'prompt_data',
    title: 'مؤشرات وبيانات ذكية (Data Visualization)',
    prompt:
      'أنشئ لوحة بيانات ومؤشرات أداء حية 10 ثوانٍ بخلفية خضراء زمردية داكنة، وشارات تدفق بيانات، وعدادات نمو سنوي متسارعة، وشريط تقدم متزامن.',
    category: 'بيانات / إحصائيات',
  },
  {
    id: 'prompt_split',
    title: 'شاشة منقسمة لمنتج رقمي (Premium Product)',
    prompt:
      'أنشئ مشهد ترويجي 10 ثوانٍ لمنتج رقمي يتحول فيه الفيديو بنعومة من ملء الشاشة إلى الثلثين السفليين مع ظهور بطاقة شرح علوية خالية من التداخل وعناوين حركية متناسقة.',
    category: 'منتج / شاشة منقسمة',
  },
];

export const AIMotionSceneCreatorModal: React.FC<AIMotionSceneCreatorModalProps> = ({
  isOpen,
  onClose,
  onApplyToTimeline,
  projectAssets = [],
  defaultAspectRatio = '16:9',
}) => {
  const [prompt, setPrompt] = useState('');
  const [duration, setDuration] = useState<number>(10);
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1'>(defaultAspectRatio);
  const [language, setLanguage] = useState<'ar' | 'en'>('ar');
  const [selectedAssetUrl, setSelectedAssetUrl] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeViewTab, setActiveViewTab] = useState<'preview' | 'code'>('preview');
  const [codeSubTab, setCodeSubTab] = useState<'html' | 'css' | 'js' | 'full'>('full');
  const [copiedCode, setCopiedCode] = useState(false);

  // Result state with explicit art direction and provider attribution
  const [generatedResult, setGeneratedResult] = useState<{
    document: MotionGraphicsDocument;
    artDirection?: MotionArtDirection;
    html: string;
    css: string;
    js: string;
    compiledHtml: string;
    designConcept: string;
    capabilitiesUsed: string[];
    elementCount: number;
    providerUsed?: string;
    providerNote?: string;
  } | null>(null);

  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Set default prompt on open if empty
  useEffect(() => {
    if (isOpen && !prompt) {
      setPrompt(QUICK_PROMPTS[0].prompt);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast.error('يرجى كتابة وصف المشهد المطلوب أولاً');
      return;
    }

    setIsGenerating(true);
    const toastId = toast.loading('الذكاء الاصطناعي يحدد الهوية البصرية ويبرمج المشهد...');
    try {
      const res = await fetch('/api/ai/motion-graphics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          duration,
          aspectRatio,
          language,
          isCodeAuthored: true,
          assets: selectedAssetUrl
            ? [{ url: selectedAssetUrl, name: 'Selected Media' }]
            : projectAssets.slice(0, 3),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'فشل توليد المشهد');
      }

      const data = await res.json();
      if (!data.success || !data.document) {
        throw new Error('لم يتم استلام مستند مشهد صالح من الخادم');
      }

      setGeneratedResult({
        document: data.document,
        artDirection: data.artDirection || data.document.artDirection,
        html: data.html || '',
        css: data.css || '',
        js: data.js || '',
        compiledHtml: data.compiledHtml || '',
        designConcept: data.designConcept || 'تصميم موشن جرافيك مخصص مبني برمجياً عبر الذكاء الاصطناعي.',
        capabilitiesUsed: data.capabilitiesUsed || ['deterministic-seek', 'ambient-layered-bg'],
        elementCount: data.elementCount || data.document.elements?.length || 0,
        providerUsed: data.providerUsed,
        providerNote: data.providerNote,
      });

      toast.success('تم تصميم وبرمجة المشهد بالكامل بنجاح! 🎉', { id: toastId });
    } catch (err: any) {
      console.error('AI authoring error:', err);
      toast.error(err.message || 'حدث خطأ أثناء توليد المشهد', { id: toastId });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleApply = () => {
    if (!generatedResult) return;
    onApplyToTimeline(generatedResult.document, duration);
    onClose();
  };

  const handleCopyCode = () => {
    if (!generatedResult) return;
    let code = generatedResult.compiledHtml;
    if (codeSubTab === 'html') code = generatedResult.html;
    if (codeSubTab === 'css') code = generatedResult.css;
    if (codeSubTab === 'js') code = generatedResult.js;

    navigator.clipboard.writeText(code);
    setCopiedCode(true);
    toast.success('تم نسخ الكود المصدري إلى الحافظة');
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="bg-[#0B101B] border border-white/10 rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-right" dir="rtl">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#00B4D8] to-[#8B5CF6] flex items-center justify-center shadow-lg shadow-[#00B4D8]/20">
              <Sparkles className="w-5 h-5 text-black" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span>إنشاء مشهد موشن جرافيك بهوية بصرية مخصصة</span>
                <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-[#00B4D8]/15 text-[#00B4D8] border border-[#00B4D8]/30">
                  Phase 7E Art-Directed
                </span>
              </h2>
              <p className="text-xs text-white/50">
                توليد تكوين تفاعلي أصيل بهوية بصرية ولونية مستقلة مشتقة من موضوع المشهد، دون قوالب زرقاء مكررة.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white/50 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: Split 2 Columns */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT COLUMN: CONTROLS & PROMPTS (5 Cols) */}
          <div className="lg:col-span-5 space-y-4 flex flex-col">
            {/* Quick Prompts Archetypes */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-white/80 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-[#00B4D8]" />
                <span>نماذج الهويات البصرية المتاحة (Visual Art Directions)</span>
              </label>
              <div className="grid grid-cols-1 gap-2 max-h-56 overflow-y-auto custom-scrollbar p-0.5">
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp.id}
                    onClick={() => setPrompt(qp.prompt)}
                    className="text-right p-2.5 rounded-xl border border-white/5 bg-white/[0.02] hover:bg-white/[0.06] hover:border-[#00B4D8]/40 transition-all group"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-white/90 group-hover:text-[#00B4D8] transition-colors">
                        {qp.title}
                      </span>
                      <span className="text-[10px] text-white/40 font-mono">{qp.category}</span>
                    </div>
                    <p className="text-[11px] text-white/60 line-clamp-2 leading-relaxed">{qp.prompt}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Creative Brief Textarea */}
            <div className="space-y-1.5 flex-1 flex flex-col">
              <label className="text-xs font-semibold text-white/80 flex items-center justify-between">
                <span>وصف المشهد المطلوب (Creative Brief)</span>
                <span className="text-[10px] text-white/40">يدعم أي هوية أو أسلوب فني</span>
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                placeholder="صف تفاصيل المشهد، العناصر المرئية، الألوان، الحركة المطلوبة، وطريقة انتقال النصوص..."
                className="w-full flex-1 bg-black/40 border border-white/10 rounded-xl p-3 text-xs text-white placeholder-white/30 focus:outline-none focus:border-[#00B4D8] focus:ring-1 focus:ring-[#00B4D8] resize-none leading-relaxed"
              />
            </div>

            {/* Controls Bar: Duration, Aspect Ratio, Language */}
            <div className="grid grid-cols-3 gap-3 bg-white/[0.02] p-3 rounded-xl border border-white/5 text-xs">
              <div>
                <label className="text-[10px] text-white/50 block mb-1">المدة (ثوانٍ)</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={3}
                    max={30}
                    step={1}
                    value={duration}
                    onChange={(e) => setDuration(Math.max(3, Math.min(30, Number(e.target.value) || 10)))}
                    className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1.5 text-white text-center focus:outline-none focus:border-[#00B4D8]"
                  />
                  <span className="text-[10px] text-white/40">ث</span>
                </div>
              </div>

              <div>
                <label className="text-[10px] text-white/50 block mb-1">أبعاد العرض</label>
                <div className="flex bg-black/40 border border-white/10 rounded-lg p-0.5">
                  <button
                    onClick={() => setAspectRatio('16:9')}
                    className={`flex-1 py-1 rounded flex items-center justify-center transition-colors ${
                      aspectRatio === '16:9' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
                    }`}
                    title="16:9 عريض يوتيوب"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setAspectRatio('9:16')}
                    className={`flex-1 py-1 rounded flex items-center justify-center transition-colors ${
                      aspectRatio === '9:16' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
                    }`}
                    title="9:16 طولي ريلز"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setAspectRatio('1:1')}
                    className={`flex-1 py-1 rounded flex items-center justify-center transition-colors ${
                      aspectRatio === '1:1' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
                    }`}
                    title="1:1 مربع"
                  >
                    <Square className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[10px] text-white/50 block mb-1">اللغة الأساسية</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as any)}
                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-1.5 text-white focus:outline-none focus:border-[#00B4D8]"
                >
                  <option value="ar">العربية (RTL)</option>
                  <option value="en">English (LTR)</option>
                </select>
              </div>
            </div>

            {/* Optional Project Asset Selector */}
            {projectAssets && projectAssets.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[10px] text-white/50 block">صورة مرفقة من المشروع (اختياري)</label>
                <div className="flex items-center gap-2 overflow-x-auto pb-1 custom-scrollbar">
                  <button
                    onClick={() => setSelectedAssetUrl('')}
                    className={`px-2 py-1 rounded-lg border text-[10px] shrink-0 ${
                      !selectedAssetUrl ? 'border-[#00B4D8] bg-[#00B4D8]/10 text-white' : 'border-white/10 text-white/60'
                    }`}
                  >
                    بدون وسائط (تكوين رمزي)
                  </button>
                  {projectAssets.map((asset, i) => (
                    <button
                      key={i}
                      onClick={() => setSelectedAssetUrl(asset.url)}
                      className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] shrink-0 ${
                        selectedAssetUrl === asset.url
                          ? 'border-[#00B4D8] bg-[#00B4D8]/10 text-white'
                          : 'border-white/10 text-white/60 hover:text-white'
                      }`}
                    >
                      <Film className="w-3 h-3" />
                      <span className="truncate max-w-[100px]">{asset.name || 'وسائط'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Generate Button */}
            <button
              onClick={handleGenerate}
              disabled={isGenerating || !prompt.trim()}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#00B4D8] to-[#8B5CF6] hover:from-[#38BDF8] hover:to-[#A855F7] text-black font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-lg shadow-[#00B4D8]/20 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isGenerating ? (
                <>
                  <RotateCcw className="w-4 h-4 animate-spin" />
                  <span>جاري تحديد الهوية البصرية وبرمجة المشهد...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 fill-black" />
                  <span>إنشاء المشهد بالذكاء الاصطناعي</span>
                </>
              )}
            </button>
          </div>

          {/* RIGHT COLUMN: INTERACTIVE PREVIEW & CODE INSPECTOR (7 Cols) */}
          <div className="lg:col-span-7 flex flex-col space-y-3">
            {/* View Tabs Header with Explicit Art Direction and Provider Attribution */}
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setActiveViewTab('preview')}
                  className={`px-3 py-1 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors ${
                    activeViewTab === 'preview'
                      ? 'bg-[#00B4D8] text-black'
                      : 'text-white/60 hover:text-white bg-white/5'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>المعاينة التفاعلية الحية</span>
                </button>
                <button
                  onClick={() => setActiveViewTab('code')}
                  className={`px-3 py-1 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors ${
                    activeViewTab === 'code'
                      ? 'bg-[#00B4D8] text-black'
                      : 'text-white/60 hover:text-white bg-white/5'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>فحص الكود المصدري (HTML/CSS/JS)</span>
                </button>
              </div>

              {generatedResult && (
                <div className="flex items-center gap-2">
                  {/* Explicit Provider Attribution Badge */}
                  {generatedResult.providerUsed === 'deepseek-chat' ? (
                    <span
                      className="text-[10px] font-mono text-purple-300 bg-purple-500/15 px-2 py-0.5 rounded border border-purple-500/30 flex items-center gap-1"
                      title="تم التوليد بنجاح عبر نموذج DeepSeek Chat"
                    >
                      <Cpu className="w-3 h-3 text-purple-400" />
                      <span>DeepSeek LLM</span>
                    </span>
                  ) : generatedResult.providerUsed === 'builtin_template' ? (
                    <span
                      className="text-[10px] font-mono text-slate-300 bg-slate-500/15 px-2 py-0.5 rounded border border-slate-500/30 flex items-center gap-1"
                      title={generatedResult.providerNote || 'تم التوليد عبر قالب محلي مدمج'}
                    >
                      <Code2 className="w-3 h-3 text-slate-400" />
                      <span>Built-in Template</span>
                    </span>
                  ) : (
                    <span
                      className="text-[10px] font-mono text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30 flex items-center gap-1"
                      title={generatedResult.providerNote || 'تم التوليد عبر المحرك الدلالي البرمجي عالي الدقة'}
                    >
                      <Zap className="w-3 h-3 text-amber-400" />
                      <span>Semantic Motion Engine</span>
                    </span>
                  )}

                  <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                    {generatedResult.elementCount} عناصر
                  </span>
                  <span className="text-[10px] font-mono text-[#00B4D8] bg-[#00B4D8]/10 px-2 py-0.5 rounded border border-[#00B4D8]/20">
                    {duration}s
                  </span>
                </div>
              )}
            </div>

            {/* TAB 1: LIVE INTERACTIVE PREVIEW */}
            {activeViewTab === 'preview' && (
              <div className="flex-1 flex flex-col space-y-3">
                <div
                  className="w-full rounded-xl overflow-hidden border border-white/10 bg-black/60 relative flex items-center justify-center shadow-inner"
                  style={{ aspectRatio: aspectRatio === '9:16' ? '9/16' : aspectRatio === '1:1' ? '1/1' : '16/9', maxHeight: '420px' }}
                >
                  {generatedResult?.compiledHtml ? (
                    <iframe
                      ref={iframeRef}
                      title="AI Motion Scene Preview"
                      srcDoc={generatedResult.compiledHtml}
                      sandbox="allow-scripts"
                      className="w-full h-full border-0 block"
                    />
                  ) : (
                    <div className="text-center p-6 space-y-2 text-white/40">
                      <Film className="w-10 h-10 mx-auto text-white/20 animate-pulse" />
                      <p className="text-xs">المعاينة ستظهر هنا فور اكتمال التوليد.</p>
                      <p className="text-[10px] text-white/30">اختر أحد النماذج السريعة على اليمين واضغط إنشاء.</p>
                    </div>
                  )}
                </div>

                {/* Art Direction Visual Identity & Color Swatches Card */}
                {generatedResult?.artDirection && (
                  <div className="flex items-center justify-between px-3.5 py-2.5 bg-white/[0.04] border border-white/10 rounded-xl text-xs">
                    <div className="flex items-center gap-2">
                      <Palette className="w-4 h-4 text-[#00B4D8]" />
                      <span className="font-bold text-white/90">
                        الهوية البصرية: {generatedResult.artDirection.themeName}
                      </span>
                      <span className="text-[10px] text-white/40 font-mono">
                        ({generatedResult.artDirection.typographyDirection} / {generatedResult.artDirection.compositionLanguage})
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5" title="لوحة ألوان المشهد">
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/20 shadow-sm"
                        style={{ backgroundColor: generatedResult.artDirection.palette.primary }}
                        title={`Primary: ${generatedResult.artDirection.palette.primary}`}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/20 shadow-sm"
                        style={{ backgroundColor: generatedResult.artDirection.palette.accent }}
                        title={`Accent: ${generatedResult.artDirection.palette.accent}`}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/20 shadow-sm"
                        style={{ backgroundColor: generatedResult.artDirection.palette.surface }}
                        title={`Surface: ${generatedResult.artDirection.palette.surface}`}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/20 shadow-sm"
                        style={{ backgroundColor: generatedResult.artDirection.palette.background }}
                        title={`Background: ${generatedResult.artDirection.palette.background}`}
                      />
                    </div>
                  </div>
                )}

                {/* Design Concept & Capabilities Breakdown */}
                {generatedResult && (
                  <div className="p-3 bg-white/[0.03] border border-white/5 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[11px] text-white/90">مفهوم التصميم المولد (Design Concept)</span>
                      <span className="text-[9px] text-white/40 font-mono">100% كود أصيل</span>
                    </div>
                    <p className="text-[11px] text-white/70 leading-relaxed">{generatedResult.designConcept}</p>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {generatedResult.capabilitiesUsed.map((cap, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[9px] font-mono text-white/60"
                        >
                          ✦ {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: CODE INSPECTOR (HTML, CSS, JS, FULL DOCUMENT) */}
            {activeViewTab === 'code' && (
              <div className="flex-1 flex flex-col space-y-2">
                <div className="flex items-center justify-between">
                  {/* Code sub-tabs */}
                  <div className="flex items-center gap-1 bg-black/40 p-1 rounded-lg border border-white/5 text-[10px]">
                    <button
                      onClick={() => setCodeSubTab('full')}
                      className={`px-2.5 py-1 rounded font-medium ${
                        codeSubTab === 'full' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      المستند الكامل (Full)
                    </button>
                    <button
                      onClick={() => setCodeSubTab('html')}
                      className={`px-2.5 py-1 rounded font-medium ${
                        codeSubTab === 'html' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      HTML
                    </button>
                    <button
                      onClick={() => setCodeSubTab('css')}
                      className={`px-2.5 py-1 rounded font-medium ${
                        codeSubTab === 'css' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      CSS
                    </button>
                    <button
                      onClick={() => setCodeSubTab('js')}
                      className={`px-2.5 py-1 rounded font-medium ${
                        codeSubTab === 'js' ? 'bg-[#00B4D8] text-black font-bold' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      JavaScript
                    </button>
                  </div>

                  <button
                    onClick={handleCopyCode}
                    disabled={!generatedResult}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-white text-[10px] flex items-center gap-1 transition-colors"
                  >
                    {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCode ? 'تم النسخ!' : 'نسخ الكود'}</span>
                  </button>
                </div>

                <div className="flex-1 h-80 rounded-xl bg-black/70 border border-white/10 p-3 overflow-auto font-mono text-[11px] text-emerald-300 leading-relaxed custom-scrollbar">
                  <pre>
                    {generatedResult
                      ? codeSubTab === 'html'
                        ? generatedResult.html
                        : codeSubTab === 'css'
                        ? generatedResult.css
                        : codeSubTab === 'js'
                        ? generatedResult.js
                        : generatedResult.compiledHtml
                      : '// الكود المصدري سيظهر هنا بعد توليد المشهد...'}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-white/10 bg-white/[0.02]">
          <div className="text-[11px] text-white/40">
            {generatedResult
              ? 'المشهد جاهز للتحرير الكامل عبر التايم لاين والمفتش.'
              : 'يمكنك تجربة عدة أوصاف أو إعادة التوليد بأي وقت.'}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-white font-medium text-xs transition-colors"
            >
              إلغاء
            </button>

            {generatedResult && (
              <>
                <button
                  onClick={handleGenerate}
                  disabled={isGenerating}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium text-xs flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة التوليد</span>
                </button>

                <button
                  onClick={handleApply}
                  className="px-5 py-2 rounded-xl bg-[#00B4D8] hover:bg-[#38BDF8] text-black font-extrabold text-xs flex items-center gap-2 transition-colors shadow-lg shadow-[#00B4D8]/20"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>إدراج في التايم لاين (Apply to Timeline)</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AIMotionSceneCreatorModal;
