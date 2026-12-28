'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Film,
  Image as ImageIcon,
  Music,
  Search,
  Volume2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { getProjectsByUserId } from '@/lib/graphql';
import { AIToolLayout } from './AIToolLayout';
import {
  AIToolContextPanel,
  AIToolEmptyState,
  AIToolHero,
  AIToolInputCard,
  AIToolPrimaryButton,
  AIToolResultPanel,
  type AIToolPreset,
} from './AIToolPrimitives';

type MediaTab = 'image' | 'video' | 'sfx';

interface StockItem {
  id: string;
  title?: string;
  previewUrl?: string;
  thumbnailUrl?: string;
  url?: string;
  downloadUrl?: string;
  duration?: number;
  width?: number;
  height?: number;
  tags?: string[];
  pageUrl?: string;
}

interface SfxCandidate {
  id: string;
  title?: string;
  name?: string;
  previewUrl?: string;
  audioUrl?: string;
  durationSec?: number;
  duration?: number;
  license?: string;
}

export const StockSfxToolPage: React.FC<{
  locale: 'ar' | 'en';
  currentProjectId?: string | null;
  devLedgerBanner?: React.ReactNode;
}> = ({ locale, currentProjectId, devLedgerBanner }) => {
  const isAr = locale === 'ar';
  const auth = useAuth();
  const [tab, setTab] = useState<MediaTab>('image');
  const [query, setQuery] = useState('');
  const [orientation, setOrientation] = useState<'all' | 'horizontal' | 'vertical'>('all');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stockResults, setStockResults] = useState<StockItem[]>([]);
  const [sfxResults, setSfxResults] = useState<SfxCandidate[]>([]);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [projectId, setProjectId] = useState(currentProjectId || '');

  useEffect(() => {
    if (!auth?.user?.id || !auth?.token) return;
    getProjectsByUserId(auth.user.id, auth.token)
      .then((rows) => {
        const list = (rows || []).map((p) => ({ id: p.id, name: p.name }));
        setProjects(list);
        if (!projectId && list.length > 0) setProjectId(list[0].id);
      })
      .catch(() => {});
  }, [auth?.user?.id, auth?.token, projectId]);

  const handleSearch = async (overrideQuery?: string, overrideTab?: MediaTab) => {
    const q = (overrideQuery ?? query).trim();
    const activeTab = overrideTab ?? tab;
    if (!q) return;
    if (overrideQuery) setQuery(overrideQuery);
    if (overrideTab) setTab(overrideTab);

    setSearching(true);
    setError(null);
    try {
      if (activeTab === 'sfx') {
        const res = await fetch('/api/ai/editing/search-sfx', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ intent: q, maxCandidates: 8 }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) throw new Error(data?.error || `HTTP ${res.status}`);
        setSfxResults(Array.isArray(data.candidates) ? data.candidates : []);
      } else {
        const res = await fetch(
          `/api/tools/stock-search?q=${encodeURIComponent(q)}&type=${activeTab}&orientation=${orientation}&perPage=12`
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        setStockResults(Array.isArray(data.items) ? data.items : []);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleSaveToAccount = async (itemId: string, title: string, assetUrl: string, kind: MediaTab) => {
    setSavedIds((prev) => ({ ...prev, [itemId]: true }));
    await fetch('/api/tools/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'stock-sfx',
        projectId: projectId || null,
        title,
        inputJson: { query, kind },
        outputJson: { providerAssetId: itemId, kind },
        assetUrls: assetUrl ? [assetUrl] : [],
        provider: kind === 'sfx' ? 'sfxmint' : 'pixabay',
      }),
    }).catch(() => {});
  };

  const presets: AIToolPreset[] = [
    { id: 'tech-img', label: isAr ? 'صور: مكاتب وتقنية' : 'Images: Tech Workspace', onSelect: () => void handleSearch('modern tech office', 'image') },
    { id: 'city-vid', label: isAr ? 'فيديو: مدينة ليلية' : 'Videos: Night City', onSelect: () => void handleSearch('city night lights', 'video') },
    { id: 'whoosh', label: isAr ? 'مؤثر: انتقال Whoosh' : 'SFX: Whoosh Transition', onSelect: () => void handleSearch('whoosh transition', 'sfx') },
    { id: 'click', label: isAr ? 'مؤثر: نقرة واجهة' : 'SFX: UI Click', onSelect: () => void handleSearch('ui button click', 'sfx') },
  ];

  return (
    <AIToolLayout
      locale={locale}
      activeToolId="stock-sfx"
      devLedgerBanner={devLedgerBanner}
      contextPanel={
        <AIToolContextPanel
          locale={locale}
          aboutText={
            isAr
              ? 'اكتشف صوراً وفيديوهات مرخّصة من Pixabay ومؤثرات صوتية احترافية، عاينها مباشرةً واحفظها في مشروعك.'
              : 'Discover license-safe Pixabay images & videos alongside sound effects, preview them live, and save to your project.'
          }
          presets={presets}
          tips={
            isAr
              ? [
                  'استخدم كلمات إنجليزية قصيرة لأوسع نتائج من Pixabay.',
                  'بدّل بين الصور والفيديوهات والمؤثرات الصوتية من الأعلى.',
                ]
              : [
                  'Short English keywords return the richest Pixabay catalog.',
                  'Switch between Images, Videos, and SFX at the top of the card.',
                ]
          }
        />
      }
    >
      <div data-testid="tool-page-stock-sfx" className="space-y-5">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? 'الوسائط والمؤثرات (Pixabay & SFX)' : 'Stock Media & SFX'}
          toolDescription={
            isAr
              ? 'ابحث في صور وفيديوهات Pixabay والمؤثرات الصوتية المرخّصة مع معاينة فورية.'
              : 'Search Pixabay images, videos, and license-safe sound effects with instant previews.'
          }
          icon={<Music className="w-6 h-6" />}
        />

        <AIToolInputCard>
          {/* Media Type Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-sky-400/20 bg-[#061326] p-1 gap-1">
              {(
                [
                  { id: 'image', icon: ImageIcon, ar: 'صور Pixabay', en: 'Pixabay Images' },
                  { id: 'video', icon: Film, ar: 'فيديوهات Pixabay', en: 'Pixabay Videos' },
                  { id: 'sfx', icon: Volume2, ar: 'مؤثرات صوتية', en: 'Sound Effects' },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{isAr ? t.ar : t.en}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              {tab !== 'sfx' && (
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as 'all' | 'horizontal' | 'vertical')}
                  className="rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-1.5 text-xs text-white focus:outline-none"
                >
                  <option value="all">{isAr ? 'كل الأبعاد' : 'All orientations'}</option>
                  <option value="horizontal">{isAr ? 'أفقي 16:9' : 'Horizontal'}</option>
                  <option value="vertical">{isAr ? 'عمودي 9:16' : 'Vertical'}</option>
                </select>
              )}
              {projects.length > 0 && (
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-1.5 text-xs text-white focus:outline-none"
                >
                  <option value="">{isAr ? 'حفظ بالحساب' : 'Account only'}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSearch();
            }}
            className="flex flex-col sm:flex-row gap-3"
          >
            <div className="relative flex-1 min-w-0">
              <Search className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 ${isAr ? 'right-3.5' : 'left-3.5'}`} />
              <input
                type="text"
                value={query}
                data-testid="stock-sfx-search-input"
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  tab === 'sfx'
                    ? isAr ? 'مثال: whoosh, click, riser...' : 'e.g. whoosh, click, riser...'
                    : isAr ? 'ابحث في Pixabay (مثال: technology, office)...' : 'Search Pixabay (e.g. technology, office)...'
                }
                className={`w-full rounded-xl border border-sky-400/20 bg-[#061326] ${isAr ? 'pr-10 pl-4' : 'pl-10 pr-4'} py-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none`}
              />
            </div>
            <AIToolPrimaryButton
              type="submit"
              loading={searching}
              disabled={!query.trim()}
              className="sm:w-auto sm:px-6"
            >
              <span>{isAr ? 'بحث' : 'Search'}</span>
            </AIToolPrimaryButton>
          </form>

          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </AIToolInputCard>

        {tab === 'sfx' ? (
          sfxResults.length > 0 ? (
            <AIToolResultPanel title={<span>{isAr ? `مؤثرات صوتية (${sfxResults.length})` : `Sound Effects (${sfxResults.length})`}</span>}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sfxResults.map((item, idx) => {
                  const src = item.previewUrl || item.audioUrl || '';
                  const title = item.title || item.name || `SFX #${idx + 1}`;
                  const id = item.id || `sfx_${idx}`;
                  return (
                    <div key={id} className="rounded-xl border border-sky-400/15 bg-[#061326] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">{title}</span>
                        <button
                          type="button"
                          onClick={() => void handleSaveToAccount(id, title, src, 'sfx')}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 px-2 py-1 text-[11px] text-cyan-300 shrink-0"
                        >
                          {savedIds[id] ? <Check className="w-3 h-3 text-emerald-400" /> : <Bookmark className="w-3 h-3" />}
                          <span>{savedIds[id] ? (isAr ? 'محفوظ' : 'Saved') : isAr ? 'حفظ' : 'Save'}</span>
                        </button>
                      </div>
                      {src && <audio controls src={src} className="w-full h-9" />}
                    </div>
                  );
                })}
              </div>
            </AIToolResultPanel>
          ) : (
            <AIToolEmptyState
              icon={<Music className="w-7 h-7" />}
              title={isAr ? 'ابحث عن مؤثر صوتي أو اختر قالباً جاهزاً.' : 'Search for sound effects or pick a preset.'}
            />
          )
        ) : stockResults.length > 0 ? (
          <AIToolResultPanel title={<span>{isAr ? `نتائج Pixabay (${stockResults.length})` : `Pixabay Results (${stockResults.length})`}</span>}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {stockResults.map((item) => {
                const thumb = item.thumbnailUrl || item.previewUrl || item.url || '';
                const mediaUrl = item.downloadUrl || item.url || thumb;
                const title = item.title || (item.tags || []).slice(0, 3).join(', ') || item.id;
                return (
                  <div key={item.id} className="rounded-xl overflow-hidden border border-sky-400/15 bg-[#061326] flex flex-col">
                    <div className="relative aspect-video bg-[#040B16]">
                      {thumb && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumb} alt={title} className="w-full h-full object-cover" />
                      )}
                      {item.duration ? (
                        <span className="absolute bottom-2 end-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono text-white">
                          {Math.round(item.duration)}s
                        </span>
                      ) : null}
                    </div>
                    <div className="p-3 flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-200 truncate" title={title}>{title}</span>
                      <button
                        type="button"
                        onClick={() => void handleSaveToAccount(item.id, title, mediaUrl, tab)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-[#0A1F3A] hover:bg-[#112B4E] px-2.5 py-1 text-[11px] font-semibold text-cyan-200 shrink-0"
                      >
                        {savedIds[item.id] ? <Check className="w-3 h-3 text-emerald-400" /> : <Bookmark className="w-3 h-3" />}
                        <span>{savedIds[item.id] ? (isAr ? 'محفوظ' : 'Saved') : isAr ? 'حفظ للمشروع' : 'Save'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </AIToolResultPanel>
        ) : (
          <AIToolEmptyState
            icon={tab === 'video' ? <Film className="w-7 h-7" /> : <ImageIcon className="w-7 h-7" />}
            title={isAr ? 'ابحث في مكتبة Pixabay للصور والفيديوهات المرخّصة.' : 'Search Pixabay for license-safe images and videos.'}
          />
        )}
      </div>
    </AIToolLayout>
  );
};
