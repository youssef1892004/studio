'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  Copy,
  Film,
  History,
  Layers,
  Pause,
  Play,
  Save,
  Search,
  Sparkles,
} from 'lucide-react';
import { buildToolHref } from '@/lib/tools/registry';
import {
  BUILTIN_MOTION_TEMPLATES,
  type BuiltinMotionTemplate,
  type MotionTemplateCategory,
} from '@/lib/motion-graphics/templates';
import {
  CompositionLayoutBuilders,
  type LayoutBuilderContext,
} from '@/lib/motion-graphics/composition-builders';
import type { MotionElement, MotionGraphicsDocument } from '@/lib/motion-graphics/types';
import { MotionGraphicsPreviewFrame } from '@/components/studio/motion-graphics/MotionGraphicsPreviewFrame';
import { AIToolLayout } from './AIToolLayout';
import {
  AIToolContextPanel,
  AIToolHero,
  AIToolInputCard,
  AIToolResultPanel,
  AIToolSectionLabel,
  type AIToolPreset,
} from './AIToolPrimitives';

const CATEGORY_LABELS: Array<{ id: 'all' | MotionTemplateCategory; labelAr: string; labelEn: string }> = [
  { id: 'all', labelAr: 'الكل', labelEn: 'All' },
  { id: 'titles', labelAr: 'نصوص وتيبوجرافي', labelEn: 'Titles' },
  { id: 'split_screen', labelAr: 'شاشات مقسمة', labelEn: 'Split Screen' },
  { id: 'product', labelAr: 'عرض المنتجات', labelEn: 'Product UI' },
  { id: 'infographics', labelAr: 'إنفوجرافيك', labelEn: 'Infographics' },
  { id: 'data', labelAr: 'بيانات وإحصاء', labelEn: 'Data' },
  { id: 'saas', labelAr: 'تطبيقات SaaS', labelEn: 'SaaS' },
  { id: 'branding', labelAr: 'هوية وبصمة', labelEn: 'Branding' },
  { id: 'outros', labelAr: 'خاتمة وCTA', labelEn: 'Outros' },
];

const PALETTES = [
  {
    id: 'electric_blue',
    labelAr: 'أزرق كهربائي',
    labelEn: 'Electric Blue',
    bg: '#070D18',
    primary: '#0EA5E9',
    secondary: '#07152D',
    accent: '#22D3EE',
  },
  {
    id: 'navy_gold',
    labelAr: 'كحلي وذهبي',
    labelEn: 'Navy & Gold',
    bg: '#0A1228',
    primary: '#F5B800',
    secondary: '#111C38',
    accent: '#FFD166',
  },
  {
    id: 'slate_emerald',
    labelAr: 'داكن وزمردي',
    labelEn: 'Slate Emerald',
    bg: '#061515',
    primary: '#10B981',
    secondary: '#0A2524',
    accent: '#34D399',
  },
] as const;

interface SavedMotionSceneRecord {
  id: string;
  title: string;
  templateId: string;
  headline: string;
  subtitle: string;
  badge: string;
  paletteId: string;
  aspect: '16:9' | '9:16' | '1:1';
  createdAt: string;
}

function buildLiveMotionDocument(params: {
  template: BuiltinMotionTemplate;
  headline: string;
  subtitle: string;
  badge: string;
  palette: (typeof PALETTES)[number];
  aspect: '16:9' | '9:16' | '1:1';
  isArabic: boolean;
}): MotionGraphicsDocument {
  const { template, headline, subtitle, badge, palette, aspect, isArabic } = params;
  const width = aspect === '9:16' ? 1080 : aspect === '1:1' ? 1080 : 1920;
  const height = aspect === '9:16' ? 1920 : aspect === '1:1' ? 1080 : 1080;
  const layoutId = template.defaultDoc.layoutId || 'kinetic_centered_headline';

  const elements: MotionElement[] = [];
  const ctx: LayoutBuilderContext = {
    elements,
    width,
    height,
    isPortrait: aspect === '9:16',
    isSquare: aspect === '1:1',
    isLight: false,
    headline: headline.trim() || template.name,
    subtitle: subtitle.trim() || template.description,
    badge: badge.trim() || 'MUEJAM STUDIO',
    primaryColor: palette.primary,
    secondaryColor: palette.secondary,
    accentColor: palette.accent,
    headlineTextColor: '#FFFFFF',
    subHeadlineTextColor: '#94A3B8',
    badgeBg: `${palette.primary}1F`,
    badgeBorder: `${palette.primary}66`,
    isArabic,
    duration: template.duration,
    brandName: 'Muejam Studio',
  };

  try {
    CompositionLayoutBuilders.build(layoutId, ctx);
  } catch {
    return template.defaultDoc;
  }

  return {
    ...template.defaultDoc,
    id: `custom-${template.id}`,
    name: headline.trim() || template.name,
    width,
    height,
    aspectRatio: aspect,
    backgroundColor: palette.bg,
    backgroundGradient: `radial-gradient(ellipse at 50% 20%, ${palette.secondary} 0%, ${palette.bg} 82%)`,
    styleTokens: {
      primaryColor: palette.primary,
      accentColor: palette.accent,
      backgroundColor: palette.bg,
      textColor: '#FFFFFF',
      fontFamily: isArabic ? 'Cairo' : 'Inter',
      borderRadius: 16,
    },
    elements: elements.length > 0 ? elements : template.defaultDoc.elements,
  };
}

export const MotionScenesToolPage: React.FC<{
  locale: 'ar' | 'en';
  currentProjectId?: string | null;
  devLedgerBanner?: React.ReactNode;
}> = ({ locale, currentProjectId, devLedgerBanner }) => {
  const isAr = locale === 'ar';

  const [category, setCategory] = useState<'all' | MotionTemplateCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(BUILTIN_MOTION_TEMPLATES[0]?.id || 'kinetic-title');

  const [headline, setHeadline] = useState(
    isAr ? 'أفكارك تتحوّل إلى حركة سينمائية' : 'Your ideas in cinematic motion'
  );
  const [subtitle, setSubtitle] = useState(
    isAr ? 'محرك الموشن جرافيك الحقيقي من معجم ستوديو' : 'Powered by Muejam Studio deterministic Canvas engine'
  );
  const [badge, setBadge] = useState(isAr ? 'معجم ستوديو' : 'MUEJAM STUDIO');
  const [paletteId, setPaletteId] = useState<string>('electric_blue');
  const [aspect, setAspect] = useState<'16:9' | '9:16' | '1:1'>('16:9');

  const [isPlaying, setIsPlaying] = useState(true);
  const [scrubTime, setScrubTime] = useState(1.2);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<SavedMotionSceneRecord[]>([]);

  const selectedTemplate = useMemo(
    () => BUILTIN_MOTION_TEMPLATES.find((t) => t.id === selectedTemplateId) || BUILTIN_MOTION_TEMPLATES[0],
    [selectedTemplateId]
  );

  const palette = useMemo(
    () => PALETTES.find((p) => p.id === paletteId) || PALETTES[0],
    [paletteId]
  );

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return BUILTIN_MOTION_TEMPLATES.filter((t) => {
      if (category !== 'all' && t.category !== category) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [category, searchQuery]);

  const liveDocument = useMemo(
    () =>
      buildLiveMotionDocument({
        template: selectedTemplate,
        headline,
        subtitle,
        badge,
        palette,
        aspect,
        isArabic: isAr,
      }),
    [selectedTemplate, headline, subtitle, badge, palette, aspect, isAr]
  );

  const loadHistory = async () => {
    try {
      const res = await fetch('/api/tools/generations?toolId=motion-scenes&limit=12');
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data?.generations)) {
        setHistory(
          data.generations.map((item: any) => ({
            id: String(item.id),
            title: String(item.title || 'Motion Scene'),
            templateId: String(item.inputJson?.templateId || BUILTIN_MOTION_TEMPLATES[0]?.id || 'kinetic-title'),
            headline: String(item.inputJson?.headline || item.title || ''),
            subtitle: String(item.inputJson?.subtitle || ''),
            badge: String(item.inputJson?.badge || ''),
            paletteId: String(item.inputJson?.paletteId || 'electric_blue'),
            aspect: (item.inputJson?.aspect as '16:9' | '9:16' | '1:1') || '16:9',
            createdAt: String(item.createdAt || ''),
          }))
        );
      }
    } catch {
      // ignore on mount
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const handleCopyConfig = async () => {
    await navigator.clipboard.writeText(JSON.stringify(liveDocument, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSaveToDatabase = async () => {
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const res = await fetch('/api/tools/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'motion-scenes',
          projectId: currentProjectId || null,
          title: `${selectedTemplate.name} — ${headline.trim().slice(0, 42)}`,
          inputJson: {
            templateId: selectedTemplate.id,
            layoutId: selectedTemplate.defaultDoc.layoutId,
            headline: headline.trim(),
            subtitle: subtitle.trim(),
            badge: badge.trim(),
            paletteId,
            aspect,
          },
          outputJson: {
            templateName: selectedTemplate.name,
            duration: selectedTemplate.duration,
            elementCount: liveDocument.elements.length,
          },
          assetUrls: [],
          creditsUsed: 0,
          provider: 'studio-motion-canvas-engine',
          status: 'completed',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setSavedNotice(isAr ? 'تم حفظ مشهد الموشن في قاعدة البيانات.' : 'Motion scene saved to database.');
      void loadHistory();
      setTimeout(() => setSavedNotice(null), 2600);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const presets: AIToolPreset[] = [
    {
      id: 'opener',
      label: isAr ? 'افتتاحية SaaS' : 'SaaS Opener',
      onSelect: () => {
        setSelectedTemplateId('kinetic-title');
        setPaletteId('electric_blue');
        setHeadline(isAr ? 'أطلق حملتك الإعلانية في دقائق' : 'Launch Your Campaign In Minutes');
        setSubtitle(isAr ? 'مونتاج وموشن جرافيك احترافي بدون تعقيد' : 'Deterministic motion graphics built for speed.');
      },
    },
    {
      id: 'metric',
      label: isAr ? 'إحصائية بارزة' : 'Metric Callout',
      onSelect: () => {
        const statTpl = BUILTIN_MOTION_TEMPLATES.find((t) => t.category === 'data' || t.category === 'infographics');
        if (statTpl) setSelectedTemplateId(statTpl.id);
        setPaletteId('navy_gold');
        setHeadline(isAr ? 'أسرع 10 مرات في الإنتاج' : '10× Faster Production');
        setSubtitle(isAr ? 'من الفكرة إلى التصدير النهائي بجودة 4K' : 'From brief to broadcast-ready export.');
      },
    },
  ];

  const contextPanel = (
    <AIToolContextPanel
      locale={locale}
      aboutText={
        isAr
          ? `يعرض نفس مكتبة الموشن جرافيك الرسمية داخل استوديو الفيديو (${BUILTIN_MOTION_TEMPLATES.length} قالباً حياً على محرك Canvas) مع تخصيص النصوص والألوان وحفظ الإعدادات.`
          : `Reuses the official Video Studio motion library (${BUILTIN_MOTION_TEMPLATES.length} live Canvas templates) with real-time text/palette customization and database persistence.`
      }
      presets={presets}
      tips={
        isAr
          ? [
              'تصفح 32 قالباً حقيقياً مقسمة حسب التصنيف (نصوص، منتجات، شاشات مقسمة، بيانات).',
              'اسحب شريط الزمن لمعاينة الإطار الدقيق في أي لحظة.',
              'اضغط «فتح في استوديو الفيديو» لإضافة المشهد إلى التايم لاين.',
            ]
          : [
              'Browse all 32 Studio templates across Titles, Product UI, Split Screen, and Data.',
              'Scrub the timeline slider to inspect any exact animation frame.',
              'Open in Video Studio to combine with voiceover and export.',
            ]
      }
    />
  );

  return (
    <AIToolLayout
      locale={locale}
      activeToolId="motion-scenes"
      contextPanel={contextPanel}
      devLedgerBanner={devLedgerBanner}
    >
      <div data-testid="tool-page-motion-scenes" className="space-y-5">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? 'مكتبة مشاهد الحركة (Motion Scenes)' : 'Motion Scenes Studio Library'}
          toolDescription={
            isAr
              ? `تصفّح ${BUILTIN_MOTION_TEMPLATES.length} قالب موشن جرافيك حياً من استوديو الفيديو وعدّل النصوص والألوان بمعاينة Canvas فورية.`
              : `Browse ${BUILTIN_MOTION_TEMPLATES.length} live Studio motion templates and customize text & colors with real Canvas preview.`
          }
          icon={<Layers className="w-6 h-6" />}
          badge={`${BUILTIN_MOTION_TEMPLATES.length} ${isAr ? 'قالباً حياً' : 'Live Templates'}`}
        />

        {/* Live Canvas Preview Stage */}
        <AIToolResultPanel
          title={
            <span className="flex items-center gap-2">
              <span>{selectedTemplate.name}</span>
              <span className="rounded-md bg-sky-500/15 border border-sky-400/25 px-2 py-0.5 text-[11px] font-mono text-cyan-300">
                {selectedTemplate.duration}s · {aspect}
              </span>
            </span>
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] px-2.5 py-1.5 text-xs text-slate-200"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5 text-cyan-300" /> : <Play className="w-3.5 h-3.5 text-cyan-300" />}
                <span>{isPlaying ? (isAr ? 'إيقاف' : 'Pause') : isAr ? 'تشغيل' : 'Play'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveToDatabase()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-[#0A2542] px-2.5 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-[#0D325A] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ' : 'Save'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyConfig()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 bg-[#08182E] px-2.5 py-1.5 text-xs text-slate-200"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? (isAr ? 'تم النسخ' : 'Copied') : 'JSON'}</span>
              </button>
              <Link
                href={buildToolHref({
                  locale,
                  toolId: 'video-studio',
                  projectId: currentProjectId,
                  brief: headline,
                })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-3 py-1.5 text-xs font-bold text-white"
              >
                <Film className="w-3.5 h-3.5" />
                <span>{isAr ? 'استوديو الفيديو' : 'Video Studio'}</span>
              </Link>
            </>
          }
        >
          <div className="flex flex-col items-center gap-3">
            <div
              className={`relative overflow-hidden rounded-2xl border border-sky-400/25 bg-[#040B16] shadow-2xl ${
                aspect === '9:16'
                  ? 'w-64 aspect-[9/16]'
                  : aspect === '1:1'
                    ? 'w-80 aspect-square'
                    : 'w-full max-w-2xl aspect-video'
              }`}
            >
              <MotionGraphicsPreviewFrame
                document={liveDocument}
                currentTime={scrubTime}
                isPlaying={isPlaying}
                className="w-full h-full"
              />
            </div>

            {/* Scrubber when paused */}
            <div className="w-full max-w-2xl flex items-center gap-3 text-xs">
              <span className="font-mono text-cyan-300 tabular-nums w-12">
                {scrubTime.toFixed(1)}s
              </span>
              <input
                type="range"
                min={0}
                max={selectedTemplate.duration}
                step={0.1}
                value={scrubTime}
                onChange={(e) => {
                  setIsPlaying(false);
                  setScrubTime(Number(e.target.value));
                }}
                className="flex-1 accent-[#0EA5E9]"
              />
              <span className="font-mono text-slate-400 tabular-nums w-10 text-end">
                {selectedTemplate.duration.toFixed(1)}s
              </span>
            </div>
          </div>
        </AIToolResultPanel>

        {/* Customization Controls */}
        <AIToolInputCard>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <AIToolSectionLabel icon={<Sparkles className="w-4 h-4" />}>
                {isAr ? 'العنوان الرئيسي' : 'Headline'}
              </AIToolSectionLabel>
              <input
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3.5 py-2.5 text-sm text-white focus:border-cyan-400/70 focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200 block">{isAr ? 'النص الفرعي' : 'Subtitle'}</span>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3.5 py-2.5 text-sm text-white focus:border-cyan-400/70 focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-200 block">{isAr ? 'الشارة العلوية' : 'Top Badge'}</span>
              <input
                type="text"
                value={badge}
                onChange={(e) => setBadge(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3.5 py-2.5 text-sm text-white focus:border-cyan-400/70 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-200 me-1">{isAr ? 'الألوان:' : 'Palette:'}</span>
              {PALETTES.map((pal) => (
                <button
                  key={pal.id}
                  type="button"
                  onClick={() => setPaletteId(pal.id)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs transition ${
                    paletteId === pal.id
                      ? 'border-cyan-400/60 bg-[#0E2646] text-white'
                      : 'border-sky-400/15 bg-[#061326] text-slate-300'
                  }`}
                >
                  <span className="h-3 w-3 rounded-full shrink-0" style={{ background: pal.primary }} />
                  <span>{isAr ? pal.labelAr : pal.labelEn}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {(['16:9', '9:16', '1:1'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setAspect(r)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-mono font-bold transition ${
                    aspect === r
                      ? 'bg-[#0E4D82] border-cyan-400/60 text-white'
                      : 'border-sky-400/20 bg-[#061326] text-slate-300'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {savedNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              <Check className="w-4 h-4 shrink-0" />
              <span>{savedNotice}</span>
            </div>
          )}
        </AIToolInputCard>

        {/* Official 32 Studio Motion Templates Library */}
        <AIToolInputCard>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <AIToolSectionLabel icon={<Layers className="w-4 h-4" />}>
              {isAr
                ? `مكتبة التصاميم الحركية (${filteredTemplates.length} من ${BUILTIN_MOTION_TEMPLATES.length})`
                : `Studio Motion Templates (${filteredTemplates.length} / ${BUILTIN_MOTION_TEMPLATES.length})`}
            </AIToolSectionLabel>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isAr ? 'ابحث في القوالب...' : 'Search templates...'}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] ps-8 pe-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none"
              />
            </div>
          </div>

          {/* Category Filter Chips */}
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_LABELS.map((cat) => {
              const count =
                cat.id === 'all'
                  ? BUILTIN_MOTION_TEMPLATES.length
                  : BUILTIN_MOTION_TEMPLATES.filter((t) => t.category === cat.id).length;
              if (cat.id !== 'all' && count === 0) return null;
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] text-white border-sky-400/50'
                      : 'border-sky-400/15 bg-[#061326] text-slate-300 hover:border-sky-400/35'
                  }`}
                >
                  {isAr ? cat.labelAr : cat.labelEn}{' '}
                  <span className="opacity-75 font-mono text-[10px]">({count})</span>
                </button>
              );
            })}
          </div>

          {/* Template Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[420px] overflow-y-auto pe-1">
            {filteredTemplates.map((tpl) => {
              const active = tpl.id === selectedTemplateId;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedTemplateId(tpl.id)}
                  className={`text-start rounded-xl border p-3 transition space-y-2 ${
                    active
                      ? 'border-cyan-400/75 bg-gradient-to-br from-[#0E3A66]/90 to-[#081D38] shadow-[0_0_20px_rgba(14,165,233,0.25)]'
                      : 'border-sky-400/15 bg-[#061326] hover:border-sky-400/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white truncate">{tpl.name}</span>
                    <span className="rounded bg-sky-500/15 border border-sky-400/25 px-1.5 py-0.5 text-[10px] font-mono text-cyan-300 shrink-0">
                      {tpl.duration}s
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                    {tpl.description}
                  </p>
                </button>
              );
            })}
          </div>
        </AIToolInputCard>

        {/* Persisted Database History */}
        {history.length > 0 && (
          <AIToolResultPanel
            title={
              <span className="flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-400" />
                <span>{isAr ? 'مشاهد الموشن المحفوظة' : 'Saved Motion Scenes'}</span>
              </span>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedTemplateId(item.templateId);
                    setHeadline(item.headline);
                    setSubtitle(item.subtitle);
                    setBadge(item.badge);
                    setPaletteId(item.paletteId);
                    setAspect(item.aspect);
                  }}
                  className="text-start rounded-xl border border-sky-400/15 bg-[#061326] hover:border-cyan-400/50 p-3 transition space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white truncate">{item.title}</span>
                    <span className="text-[10px] font-mono text-cyan-300 shrink-0">{item.aspect}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-1">{item.headline}</p>
                </button>
              ))}
            </div>
          </AIToolResultPanel>
        )}
      </div>
    </AIToolLayout>
  );
};
