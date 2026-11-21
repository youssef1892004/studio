'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  Layers,
  Mic,
  Volume2,
} from 'lucide-react';
import type { CompiledCreativeProject } from '@/lib/creative-brain/compiler/types';
import { RemotionPlayerBridge } from '@/remotion/components/RemotionPlayerBridge';
import { RemotionWebExportCard } from '@/remotion/components/RemotionWebExportCard';

export interface ProductionPreviewCardProps {
  uiLocale: 'ar' | 'en';
  projectId: string;
  compiledProject: CompiledCreativeProject;
}

export const ProductionPreviewCard: React.FC<ProductionPreviewCardProps> = ({
  uiLocale,
  projectId,
  compiledProject,
}) => {
  const isAr = uiLocale === 'ar';
  const [selectedTarget, setSelectedTarget] = useState<'master' | string>('master');
  const [showExportDrawer, setShowExportDrawer] = useState(false);

  const activeDoc = useMemo(() => {
    if (selectedTarget === 'master') return compiledProject.masterDocument;
    return (
      compiledProject.scenes.find((s) => s.sceneId === selectedTarget)?.document ||
      compiledProject.masterDocument
    );
  }, [compiledProject, selectedTarget]);

  const activeTimelineItems = useMemo(() => {
    if (selectedTarget === 'master') return compiledProject.masterTimelineItems || [];
    return (
      compiledProject.scenes.find((s) => s.sceneId === selectedTarget)?.timelineItems ||
      []
    );
  }, [compiledProject, selectedTarget]);

  const stats = useMemo(() => {
    const allBindings = (compiledProject.scenes || []).flatMap((s) => s.assetBindings || []);
    const boundVisuals = allBindings.filter((b) => Boolean(b.resolvedUrl)).length;
    const voiceTracks = (compiledProject.masterTimelineItems || []).filter((i) => i.type === 'voice').length;
    const sfxTracks = (compiledProject.masterTimelineItems || []).filter((i) => i.type === 'sfx').length;
    return { boundVisuals, voiceTracks, sfxTracks };
  }, [compiledProject]);

  return (
    <div
      data-testid="production-preview-card"
      className="rounded-2xl bg-[#0B1524] border border-emerald-400/30 shadow-xl shadow-black/40 overflow-hidden space-y-4 p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-300" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">
              {isAr ? 'الفيديو جاهز للمعاينة والتصدير' : 'Your Video Is Ready to Preview & Export'}
            </div>
            <div className="text-[11px] text-gray-400 flex flex-wrap items-center gap-2 mt-0.5">
              <span className="inline-flex items-center gap-1">
                <Film className="w-3 h-3 text-cyan-400" />
                {compiledProject.scenes.length} {isAr ? 'مشاهد' : 'scenes'} ({compiledProject.totalDurationSec}
                {isAr ? ' ث' : 's'})
              </span>
              {stats.boundVisuals > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Layers className="w-3 h-3 text-violet-300" />
                  {stats.boundVisuals} {isAr ? 'وسائط بصرية' : 'media visuals'}
                </span>
              )}
              {stats.voiceTracks > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Mic className="w-3 h-3 text-emerald-300" />
                  {stats.voiceTracks} {isAr ? 'تعليق صوتي' : 'voiceovers'}
                </span>
              )}
              {stats.sfxTracks > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="w-3 h-3 text-amber-300" />
                  {stats.sfxTracks} {isAr ? 'مؤثر صوتي' : 'SFX'}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Target Selector (Full Video or Per-Scene Preview) */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedTarget('master')}
          className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
            selectedTarget === 'master'
              ? 'bg-cyan-500 text-slate-950 border-cyan-400'
              : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10'
          }`}
        >
          {isAr
            ? `الفيديو الكامل (${compiledProject.totalDurationSec}ث)`
            : `Full Video (${compiledProject.totalDurationSec}s)`}
        </button>
        {compiledProject.scenes.map((sc) => (
          <button
            key={sc.sceneId}
            type="button"
            onClick={() => setSelectedTarget(sc.sceneId)}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
              selectedTarget === sc.sceneId
                ? 'bg-violet-500 text-white border-violet-400'
                : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10'
            }`}
          >
            #{sc.sceneNumber} ({sc.durationSec}
            {isAr ? ' ث' : 's'})
          </button>
        ))}
      </div>

      {/* Real Remotion Preview Stage (Explicit LTR isolation for accurate coordinates) */}
      <div dir="ltr" className="rounded-xl overflow-hidden border border-white/10 bg-black">
        <RemotionPlayerBridge
          key={`chat_preview_${activeDoc.id}_${activeTimelineItems.length}`}
          document={activeDoc}
          timelineItems={activeTimelineItems}
          uiLocale={uiLocale}
          showCustomControls
        />
      </div>

      {/* Primary Actions: Direct Export & Open in Professional Studio */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <button
          type="button"
          data-testid="toggle-chat-export-btn"
          onClick={() => setShowExportDrawer((v) => !v)}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs sm:text-sm font-bold flex items-center gap-2 shadow-lg shadow-cyan-950/50 transition-all"
        >
          <Download className="w-4 h-4" />
          <span>
            {showExportDrawer
              ? isAr
                ? 'إخفاء نافذة التصدير'
                : 'Hide Export Panel'
              : isAr
                ? 'تصدير MP4 داخل المتصفح'
                : 'Export MP4 in Browser'}
          </span>
        </button>

        <Link
          href={`/${uiLocale}/studio/${projectId}?tool=ai_director&mode=creative_brain`}
          data-testid="open-in-studio-link"
          className="hidden md:flex px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-gray-100 text-xs sm:text-sm font-semibold items-center gap-2 transition-colors"
        >
          <ExternalLink className="w-4 h-4 text-cyan-400" />
          <span>{isAr ? 'فتح في الاستوديو الاحترافي' : 'Open in Studio'}</span>
        </Link>
      </div>

      {/* Direct In-Browser Remotion WebCodecs Exporter */}
      {showExportDrawer && (
        <div className="pt-2 border-t border-white/10">
          <RemotionWebExportCard
            key={`chat_export_${activeDoc.id}_${activeTimelineItems.length}`}
            document={activeDoc}
            timelineItems={activeTimelineItems}
            title={activeDoc.name}
            uiLocale={uiLocale}
          />
        </div>
      )}
    </div>
  );
};
