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
import type { ClassicDirectorProductionSnapshot, CreationAIEngine } from '@/lib/types';
import { buildClassicPreviewDocument } from '@/lib/creation-chat/classic-director-adapter';
import { RemotionPlayerBridge } from '@/remotion/components/RemotionPlayerBridge';
import { RemotionWebExportCard } from '@/remotion/components/RemotionWebExportCard';
import { getEngineDisplayLabel } from './AIEngineSelector';

export interface ProductionPreviewCardProps {
  uiLocale: 'ar' | 'en';
  projectId: string;
  engine?: CreationAIEngine;
  compiledProject?: CompiledCreativeProject | null;
  classicDirectorProduction?: ClassicDirectorProductionSnapshot | null;
}

export const ProductionPreviewCard: React.FC<ProductionPreviewCardProps> = ({
  uiLocale,
  projectId,
  engine = 'creative_brain',
  compiledProject,
  classicDirectorProduction,
}) => {
  const isAr = uiLocale === 'ar';
  const [selectedTarget, setSelectedTarget] = useState<'master' | string>('master');
  const [showExportDrawer, setShowExportDrawer] = useState(false);

  const effectiveEngine: CreationAIEngine =
    engine === 'classic_director' && classicDirectorProduction ? 'classic_director' : 'creative_brain';
  const isClassic = effectiveEngine === 'classic_director' && Boolean(classicDirectorProduction);
  const engineLabel = getEngineDisplayLabel(effectiveEngine, uiLocale);

  const classicRootDoc = useMemo(() => {
    if (!classicDirectorProduction) return null;
    return buildClassicPreviewDocument(classicDirectorProduction);
  }, [classicDirectorProduction]);

  const activeDoc = useMemo(() => {
    if (isClassic && classicDirectorProduction && classicRootDoc) {
      if (selectedTarget === 'master') return classicRootDoc;
      const targetScene = (classicDirectorProduction.scenes || []).find(
        (s) => (s.sceneId || s.id) === selectedTarget
      );
      if (!targetScene) return classicRootDoc;
      return buildClassicPreviewDocument({
        ...classicDirectorProduction,
        planId: `${classicDirectorProduction.planId}_${targetScene.sceneId}`,
        title: targetScene.name || classicDirectorProduction.title,
        totalDuration: Math.max(0.5, Number(targetScene.duration) || 5),
      });
    }

    if (!compiledProject) return null;
    if (selectedTarget === 'master') return compiledProject.masterDocument;
    return (
      compiledProject.scenes.find((s) => s.sceneId === selectedTarget)?.document ||
      compiledProject.masterDocument
    );
  }, [isClassic, classicDirectorProduction, classicRootDoc, compiledProject, selectedTarget]);

  const activeTimelineItems = useMemo(() => {
    if (isClassic && classicDirectorProduction) {
      const allItems = classicDirectorProduction.timelineItems || [];
      if (selectedTarget === 'master') return allItems;
      const targetScene = (classicDirectorProduction.scenes || []).find(
        (s) => (s.sceneId || s.id) === selectedTarget
      );
      if (!targetScene) return allItems;
      const scStart = Number(targetScene.start) || 0;
      const scEnd = scStart + (Number(targetScene.duration) || 0);
      return allItems
        .filter((it) => it.start < scEnd && it.start + it.duration > scStart)
        .map((it) => {
          const clippedStart = Math.max(scStart, it.start);
          const clippedEnd = Math.min(scEnd, it.start + it.duration);
          const extraTrim = Math.max(0, clippedStart - it.start);
          return {
            ...it,
            start: Number((clippedStart - scStart).toFixed(3)),
            duration: Number(Math.max(0.1, clippedEnd - clippedStart).toFixed(3)),
            mediaStartOffset: (it.mediaStartOffset ?? it.trimStart ?? 0) + extraTrim,
          };
        });
    }

    if (!compiledProject) return [];
    if (selectedTarget === 'master') return compiledProject.masterTimelineItems || [];
    return (
      compiledProject.scenes.find((s) => s.sceneId === selectedTarget)?.timelineItems || []
    );
  }, [isClassic, classicDirectorProduction, compiledProject, selectedTarget]);

  const summary = useMemo(() => {
    if (isClassic && classicDirectorProduction) {
      const items = classicDirectorProduction.timelineItems || [];
      return {
        sceneCount: classicDirectorProduction.scenes?.length || 0,
        totalDurationSec: classicDirectorProduction.totalDuration || 0,
        boundVisuals: items.filter((i) => i.type === 'image' || i.type === 'video' || i.type === 'scene').length,
        voiceTracks: items.filter((i) => i.type === 'voice').length,
        sfxTracks: items.filter((i) => i.type === 'sfx').length,
        sceneButtons: (classicDirectorProduction.scenes || []).map((sc, idx) => ({
          id: String(sc.sceneId || sc.id || `classic_scene_${idx + 1}`),
          number: idx + 1,
          durationSec: Number((Number(sc.duration) || 5).toFixed(1)),
        })),
      };
    }

    const allBindings = (compiledProject?.scenes || []).flatMap((s) => s.assetBindings || []);
    return {
      sceneCount: compiledProject?.scenes?.length || 0,
      totalDurationSec: compiledProject?.totalDurationSec || 0,
      boundVisuals: allBindings.filter((b) => Boolean(b.resolvedUrl)).length,
      voiceTracks: (compiledProject?.masterTimelineItems || []).filter((i) => i.type === 'voice').length,
      sfxTracks: (compiledProject?.masterTimelineItems || []).filter((i) => i.type === 'sfx').length,
      sceneButtons: (compiledProject?.scenes || []).map((sc) => ({
        id: String(sc.sceneId || `scene_${sc.sceneNumber}`),
        number: sc.sceneNumber,
        durationSec: sc.durationSec,
      })),
    };
  }, [isClassic, classicDirectorProduction, compiledProject]);

  if (!activeDoc) return null;

  const studioHref =
    effectiveEngine === 'classic_director'
      ? `/${uiLocale}/studio/${projectId}?tool=ai_director`
      : `/${uiLocale}/studio/${projectId}?tool=ai_director&mode=creative_brain`;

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
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-sm font-bold text-white truncate">
                {isAr ? 'الفيديو جاهز للمعاينة والتصدير' : 'Your Video Is Ready to Preview & Export'}
              </div>
              <span
                data-testid="preview-engine-badge"
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                  effectiveEngine === 'classic_director'
                    ? 'bg-violet-500/15 text-violet-200 border-violet-400/30'
                    : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30'
                }`}
              >
                {engineLabel}
              </span>
            </div>
            <div className="text-[11px] text-gray-400 flex flex-wrap items-center gap-2 mt-0.5">
              <span className="inline-flex items-center gap-1">
                <Film className="w-3 h-3 text-cyan-400" />
                {summary.sceneCount} {isAr ? 'مشاهد' : 'scenes'} ({summary.totalDurationSec}
                {isAr ? ' ث' : 's'})
              </span>
              {summary.boundVisuals > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Layers className="w-3 h-3 text-violet-300" />
                  {summary.boundVisuals} {isAr ? 'وسائط بصرية' : 'media visuals'}
                </span>
              )}
              {summary.voiceTracks > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Mic className="w-3 h-3 text-emerald-300" />
                  {summary.voiceTracks} {isAr ? 'تعليق صوتي' : 'voiceovers'}
                </span>
              )}
              {summary.sfxTracks > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="w-3 h-3 text-amber-300" />
                  {summary.sfxTracks} {isAr ? 'مؤثر صوتي' : 'SFX'}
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
            ? `الفيديو الكامل (${summary.totalDurationSec}ث)`
            : `Full Video (${summary.totalDurationSec}s)`}
        </button>
        {summary.sceneButtons.map((sc) => (
          <button
            key={sc.id}
            type="button"
            onClick={() => setSelectedTarget(sc.id)}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
              selectedTarget === sc.id
                ? 'bg-violet-500 text-white border-violet-400'
                : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10'
            }`}
          >
            #{sc.number} ({sc.durationSec}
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
          href={studioHref}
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
