'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download, Image as ImageIcon, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { getProjectsByUserId } from '@/lib/graphql';
import type { AiToolGenerationRecord } from '@/server/tools/tool-generations-db';
import { AIToolLayout } from './AIToolLayout';
import {
  AIToolContextPanel,
  AIToolEmptyState,
  AIToolHero,
  AIToolInputCard,
  AIToolPrimaryButton,
  AIToolResultPanel,
  AIToolSectionLabel,
  type AIToolPreset,
} from './AIToolPrimitives';

const STYLES = [
  { id: 'photorealistic', labelAr: 'واقعي', labelEn: 'Photorealistic' },
  { id: 'cinematic', labelAr: 'سينمائي', labelEn: 'Cinematic' },
  { id: '3d-render', labelAr: 'ثلاثي الأبعاد', labelEn: '3D Render' },
  { id: 'illustration', labelAr: 'رسم توضيحي', labelEn: 'Illustration' },
  { id: 'minimalist', labelAr: 'بسيط وعصري', labelEn: 'Minimalist' },
  { id: 'raw', labelAr: 'مباشر / Raw', labelEn: 'Raw / Direct' },
] as const;

const RATIOS = [
  { id: '16:9', label: '16:9', dims: '1344 × 768' },
  { id: '9:16', label: '9:16', dims: '768 × 1344' },
  { id: '1:1', label: '1:1', dims: '1024 × 1024' },
  { id: '4:3', label: '4:3', dims: '1152 × 896' },
  { id: '21:9', label: '21:9', dims: '1536 × 640' },
] as const;

/**
 * Private Wasabi S3 URLs must pass through /api/asset-proxy so browser <img> loads cleanly.
 */
function toDisplayImageUrl(raw: string): string {
  if (!raw) return '';
  if (raw.startsWith('data:') || raw.startsWith('blob:') || raw.startsWith('/')) return raw;
  if (raw.includes('wasabisys.com') || raw.includes('amazonaws.com')) {
    return `/api/asset-proxy?url=${encodeURIComponent(raw)}`;
  }
  return raw;
}

export const ImageGeneratorToolPage: React.FC<{
  locale: 'ar' | 'en';
  currentProjectId?: string | null;
  devLedgerBanner?: React.ReactNode;
}> = ({ locale, currentProjectId, devLedgerBanner }) => {
  const isAr = locale === 'ar';
  const auth = useAuth();
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<string>('photorealistic');
  const [aspectRatio, setAspectRatio] = useState<string>('16:9');
  const [projectId, setProjectId] = useState<string>(currentProjectId || '');
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [costUsd, setCostUsd] = useState<number | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gallery, setGallery] = useState<Array<{ id: string; rawUrl: string; displayUrl: string; prompt: string }>>([]);

  useEffect(() => {
    fetch(`/api/ai/editing/generate-image?aspectRatio=${encodeURIComponent(aspectRatio)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.resolved?.expectedCostUsd) setCostUsd(Number(d.resolved.expectedCostUsd));
      })
      .catch(() => {});
  }, [aspectRatio]);

  useEffect(() => {
    if (!auth?.user?.id || !auth?.token) return;
    getProjectsByUserId(auth.user.id, auth.token)
      .then((rows) => {
        const list = (rows || []).map((r) => ({ id: r.id, name: r.name }));
        setProjects(list);
        if (!projectId && list.length > 0) setProjectId(list[0].id);
      })
      .catch(() => {});
  }, [auth?.user?.id, auth?.token, projectId]);

  // Load persisted PostgreSQL image history
  useEffect(() => {
    fetch('/api/tools/generations?toolId=ai-image&limit=16')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.ok || !Array.isArray(d.generations)) return;
        const rows = (d.generations as AiToolGenerationRecord[])
          .filter((g) => g.assetUrls && g.assetUrls.length > 0)
          .map((g) => ({
            id: g.id,
            rawUrl: g.assetUrls[0],
            displayUrl: toDisplayImageUrl(g.assetUrls[0]),
            prompt: g.title || String(g.inputJson?.prompt || ''),
          }));
        setGallery(rows);
      })
      .catch(() => {});
  }, []);

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setError(isAr ? 'اكتب وصف الصورة أولاً.' : 'Enter an image prompt first.');
      return;
    }
    if (!projectId) {
      setError(
        isAr
          ? 'اختر مشروعاً لحفظ الصورة المولدة فيه.'
          : 'Select a destination project to save the generated image.'
      );
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/editing/generate-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
        },
        body: JSON.stringify({ projectId, prompt: prompt.trim(), style, aspectRatio }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      const rawUrl = String(data.asset?.url || data.url || '');
      if (rawUrl) {
        const displayUrl = toDisplayImageUrl(rawUrl);
        const saveRes = await fetch('/api/tools/generations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            toolId: 'ai-image',
            projectId,
            title: prompt.trim().slice(0, 120),
            inputJson: { prompt: prompt.trim(), style, aspectRatio },
            outputJson: { width: data.width, height: data.height, assetId: data.asset?.id },
            assetUrls: [rawUrl],
            creditsUsed: Number(data.creditsUsed || 0),
            provider: 'deepinfra',
            model: 'FLUX.2 Klein 4B',
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);

        setGallery((prev) => [
          {
            id: saveRes?.generation?.id || `img_${Date.now()}`,
            rawUrl,
            displayUrl,
            prompt: prompt.trim(),
          },
          ...prev,
        ]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  };

  const presets: AIToolPreset[] = [
    {
      id: 'desk',
      label: isAr ? 'مكتب مونتاج سينمائي' : 'Cinematic Editing Desk',
      onSelect: () => {
        setStyle('cinematic');
        setAspectRatio('16:9');
        setPrompt('Sleek dark-navy video editing desk with ultrawide monitor, electric blue ambient lighting, minimalist studio, photorealistic');
      },
    },
    {
      id: 'product',
      label: isAr ? 'تصوير منتج احترافي' : 'Studio Product Shot',
      onSelect: () => {
        setStyle('photorealistic');
        setAspectRatio('1:1');
        setPrompt('Premium minimal product photography on dark slate surface with crisp cyan rim lighting and soft reflection');
      },
    },
  ];

  return (
    <AIToolLayout
      locale={locale}
      activeToolId="ai-image"
      devLedgerBanner={devLedgerBanner}
      contextPanel={
        <AIToolContextPanel
          locale={locale}
          aboutText={
            isAr
              ? 'توليد صور عالية الدقة عبر DeepInfra FLUX.2 Klein 4B وحفظها تلقائياً في Wasabi S3 وأصول مشروعك.'
              : 'Generate high-resolution visual plates via DeepInfra FLUX.2 Klein 4B and persist automatically to Wasabi S3 and your project.'
          }
          presets={presets}
          tips={
            isAr
              ? [
                  'صف الإضاءة، الزاوية، والمكان للحصول على نتيجة أدق.',
                  'الوصف بالإنجليزية يعطي تفاصيل بصرية أوضح مع نموذج FLUX.',
                  'جميع الصور المحفوظة تبقى متاحة في معرضك بعد إعادة تحميل الصفحة.',
                ]
              : [
                  'Describe lighting, camera angle, and subject mood clearly.',
                  'Choose 9:16 for vertical reels and 16:9 for YouTube.',
                  'Generated images persist in your account gallery across refreshes.',
                ]
          }
        />
      }
    >
      <div data-testid="tool-page-ai-image" className="space-y-5">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? 'مولّد الصور بالذكاء الاصطناعي' : 'AI Image Generator'}
          toolDescription={
            isAr
              ? 'صمّم مشاهد بصرية عالية الدقة عبر FLUX.2 Klein 4B جاهزة للتركيب في فيديوهاتك.'
              : 'Create crisp visual scenes via FLUX.2 Klein 4B ready for your videos.'
          }
          icon={<ImageIcon className="w-6 h-6" />}
          badge={
            costUsd !== null ? (
              <span className="rounded-full border border-sky-400/25 bg-[#0A223E] px-2.5 py-0.5 text-[11px] font-mono text-cyan-300">
                FLUX.2 Klein 4B · ~${costUsd.toFixed(4)}
              </span>
            ) : null
          }
        />

        <AIToolInputCard>
          <div className="space-y-2">
            <AIToolSectionLabel icon={<Sparkles className="w-4 h-4" />}>
              {isAr ? '1. وصف الصورة' : '1. Image Prompt'}
            </AIToolSectionLabel>
            <textarea
              rows={3}
              value={prompt}
              data-testid="ai-image-prompt-input"
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                isAr
                  ? 'مثال: A cinematic developer workspace with electric blue rim lighting...'
                  : 'e.g. A cinematic developer workspace with electric blue rim lighting...'
              }
              className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none leading-relaxed"
            />
          </div>

          <div className="space-y-2">
            <span className="text-xs font-bold text-slate-200">{isAr ? '2. النمط الفني' : '2. Style'}</span>
            <div className="flex flex-wrap gap-2">
              {STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStyle(s.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition border ${
                    style === s.id
                      ? 'bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] text-white border-sky-400/50'
                      : 'border-sky-400/18 bg-[#061326] text-slate-300 hover:border-sky-400/40'
                  }`}
                >
                  {isAr ? s.labelAr : s.labelEn}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-200">{isAr ? '3. نسبة الأبعاد' : '3. Aspect Ratio'}</span>
              <div className="flex flex-wrap gap-2">
                {RATIOS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    title={r.dims}
                    onClick={() => setAspectRatio(r.id)}
                    className={`rounded-xl px-3 py-2 text-xs font-mono font-bold transition border ${
                      aspectRatio === r.id
                        ? 'bg-[#0E4D82] text-white border-cyan-400/60'
                        : 'border-sky-400/18 bg-[#061326] text-slate-300'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-2">
              <span className="text-xs font-bold text-slate-200">{isAr ? '4. المشروع المستهدف' : '4. Destination Project'}</span>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-[#061326] px-3 py-2.5 text-xs text-white focus:border-cyan-400/70 focus:outline-none"
              >
                <option value="">{isAr ? 'اختر مشروعاً...' : 'Select a project...'}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          </div>

          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <AIToolPrimaryButton
            type="button"
            data-testid="ai-image-generate-btn"
            loading={generating}
            disabled={!prompt.trim()}
            onClick={() => void handleGenerate()}
          >
            {!generating && <ImageIcon className="w-4 h-4 shrink-0" />}
            <span>
              {generating
                ? isAr ? 'جارٍ توليد الصورة...' : 'Generating image...'
                : isAr ? 'توليد الصورة' : 'Generate Image'}
            </span>
          </AIToolPrimaryButton>
        </AIToolInputCard>

        {gallery.length > 0 ? (
          <AIToolResultPanel
            testId="ai-image-gallery"
            title={
              <>
                <ImageIcon className="w-4 h-4 text-cyan-400" />
                <span>{isAr ? `معرض الصور المولّدة (${gallery.length})` : `Generated Gallery (${gallery.length})`}</span>
              </>
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {gallery.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl overflow-hidden border border-sky-400/15 bg-[#061326]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.displayUrl}
                    alt={item.prompt}
                    className="w-full aspect-video object-cover bg-[#040B16]"
                  />
                  <div className="flex items-center justify-between gap-2 p-3 text-xs">
                    <span className="text-slate-300 truncate" title={item.prompt}>{item.prompt}</span>
                    <a
                      href={item.displayUrl}
                      download={`muejam-image-${item.id.slice(0, 8)}.png`}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-400/20 px-2.5 py-1 text-cyan-300 hover:bg-[#0E2646] shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isAr ? 'تحميل' : 'Save'}</span>
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </AIToolResultPanel>
        ) : (
          <AIToolEmptyState
            icon={<ImageIcon className="w-7 h-7" />}
            title={isAr ? 'ستظهر الصور المولّدة والمحفوظة هنا.' : 'Generated & saved images will appear here.'}
          />
        )}
      </div>
    </AIToolLayout>
  );
};
