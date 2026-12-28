'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Captions,
  Clock,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Mic,
  Music,
  PenLine,
  Sparkles,
  Subtitles,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { getProjectsByUserId } from '@/lib/graphql';
import { TOOLS_REGISTRY, buildToolHref, getToolById, matchToolsForBrief } from '@/lib/tools/registry';
import type { ToolRegistryEntry } from '@/lib/tools/types';
import type { Project } from '@/lib/types';
import type { AiToolGenerationRecord } from '@/server/tools/tool-generations-db';
import { AIToolLayout } from './workspace/AIToolLayout';
import { AIToolHero, AIToolInputCard } from './workspace/AIToolPrimitives';

const WORKING_TOOL_IDS = new Set([
  'script-writer',
  'tts-voiceover',
  'stt-transcript',
  'ai-image',
  'motion-scenes',
  'auto-captions',
  'stock-sfx',
  'video-studio',
]);

function renderIcon(iconName: ToolRegistryEntry['iconName']) {
  switch (iconName) {
    case 'pen':
      return <PenLine className="w-5 h-5" />;
    case 'mic':
      return <Mic className="w-5 h-5" />;
    case 'captions':
      return <Subtitles className="w-5 h-5" />;
    case 'image':
      return <ImageIcon className="w-5 h-5" />;
    case 'layers':
      return <Layers className="w-5 h-5" />;
    case 'sparkles':
      return <Captions className="w-5 h-5" />;
    case 'music':
      return <Music className="w-5 h-5" />;
    case 'film':
      return <Film className="w-5 h-5" />;
    default:
      return <Wand2 className="w-5 h-5" />;
  }
}

export const ToolsHomeClient: React.FC<{
  locale: 'ar' | 'en';
  currentProjectId?: string | null;
}> = ({ locale, currentProjectId }) => {
  const isAr = locale === 'ar';
  const router = useRouter();
  const auth = useAuth();
  const DirArrow = isAr ? ArrowLeft : ArrowRight;

  const [prompt, setPrompt] = useState('');
  const [pickerCandidates, setPickerCandidates] = useState<ToolRegistryEntry[] | null>(null);
  const [recentGenerations, setRecentGenerations] = useState<AiToolGenerationRecord[]>([]);
  const [recentProjects, setRecentProjects] = useState<Project[]>([]);

  useEffect(() => {
    fetch('/api/tools/generations?limit=8')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && Array.isArray(d.generations)) setRecentGenerations(d.generations);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!auth?.user?.id || !auth?.token) return;
    getProjectsByUserId(auth.user.id, auth.token)
      .then((rows) => setRecentProjects(Array.isArray(rows) ? rows.slice(0, 6) : []))
      .catch(() => {});
  }, [auth?.user?.id, auth?.token]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const { bestMatch, candidates } = matchToolsForBrief(trimmed);
    if (bestMatch) {
      router.push(
        buildToolHref({
          locale,
          toolId: bestMatch.id,
          projectId: currentProjectId,
          brief: trimmed,
        })
      );
      return;
    }
    setPickerCandidates(candidates);
  };

  const activeTools = TOOLS_REGISTRY.filter((t) => WORKING_TOOL_IDS.has(t.id));

  return (
    <AIToolLayout locale={locale} activeToolId="">
      <div data-testid="tools-home-v2" className="space-y-6">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? 'أدوات الذكاء الاصطناعي' : 'AI Tools Workspace'}
          toolDescription={
            isAr
              ? 'ابدأ أي مهمة فوراً — كتابة السكربت، التعليق الصوتي، التفريغ، توليد الصور، مشاهد الحركة، الكابشن، والوسائط.'
              : 'Launch any creative tool directly — Script Writer, Voiceover, Transcription, AI Images, Motion Scenes, Captions, and Stock/SFX.'
          }
          icon={<Sparkles className="w-6 h-6" />}
        />

        <AIToolInputCard>
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              data-testid="tools-home-prompt-input"
              placeholder={
                isAr
                  ? 'صف ما تريد إنشاءه (مثال: اكتب سكربت إعلاني أو ولّد تعليقاً صوتياً)...'
                  : 'Describe what you want to make (e.g. write a promo script or generate voiceover)...'
              }
              className="flex-1 min-w-0 rounded-xl border border-sky-400/20 bg-[#061326] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none"
            />
            <button
              type="submit"
              data-testid="tools-home-prompt-submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] px-6 py-3 text-sm font-bold text-white shadow-[0_6px_20px_rgba(14,165,233,0.3)] transition shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isAr ? 'ابدأ' : 'Start'}</span>
            </button>
          </form>
        </AIToolInputCard>

        {/* Active Tools Grid */}
        <section className="space-y-3">
          <h2 className="text-base font-bold text-white">
            {isAr ? 'كل الأدوات المتاحة' : 'Available Tools'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {activeTools.map((tool) => {
              const label = isAr ? tool.labelAr : tool.labelEn;
              const desc = isAr ? tool.descriptionAr : tool.descriptionEn;
              return (
                <Link
                  key={tool.id}
                  href={buildToolHref({ locale, toolId: tool.id, projectId: currentProjectId })}
                  data-testid={`tools-home-card-${tool.id}`}
                  className="group rounded-2xl border border-sky-400/15 bg-gradient-to-b from-[#0C1F38]/90 to-[#081528]/95 p-4 hover:border-cyan-400/50 transition flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-400/25 text-cyan-300 group-hover:bg-[#0EA5E9] group-hover:text-white transition">
                      {renderIcon(tool.iconName)}
                    </div>
                    <h3 className="text-sm font-bold text-white">{label}</h3>
                    <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">{desc}</p>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-cyan-300 font-semibold pt-2 border-t border-sky-400/10">
                    <span>{isAr ? 'فتح الأداة' : 'Open tool'}</span>
                    <DirArrow className="w-3.5 h-3.5" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Recent Saved Generations (PostgreSQL) */}
        <section className="space-y-3">
          <h2 className="text-base font-bold text-white">
            {isAr ? 'آخر النتائج المحفوظة' : 'Recent Saved Generations'}
          </h2>
          {recentGenerations.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-sky-400/20 bg-[#08172B]/60 p-6 text-center text-xs text-slate-400">
              {isAr
                ? 'لا توجد نتائج محفوظة بعد. اختر أي أداة بالأعلى للبدء.'
                : 'No saved generations yet. Open any tool above to begin.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {recentGenerations.map((gen) => {
                const tool = getToolById(gen.toolId);
                const toolLabel = tool ? (isAr ? tool.labelAr : tool.labelEn) : gen.toolId;
                return (
                  <Link
                    key={gen.id}
                    href={buildToolHref({ locale, toolId: gen.toolId, projectId: gen.projectId })}
                    className="rounded-xl border border-sky-400/15 bg-[#091A31]/90 p-3.5 hover:border-cyan-400/45 transition space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] text-cyan-300 font-semibold">
                      <span className="truncate">{toolLabel}</span>
                      <span className="text-slate-400 shrink-0 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(gen.createdAt).toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-white truncate">{gen.title}</p>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Projects Row */}
        {recentProjects.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {isAr ? 'المشاريع الأخيرة' : 'Recent Projects'}
              </h2>
              <Link
                href={`/${locale}/projects`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
              >
                <span>{isAr ? 'كل المشاريع' : 'All Projects'}</span>
                <DirArrow className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {recentProjects.map((proj) => (
                <Link
                  key={proj.id}
                  href={`/${locale}/studio/${proj.id}`}
                  className="rounded-xl border border-sky-400/15 bg-[#091A31]/90 p-3.5 flex items-center justify-between gap-2 hover:border-cyan-400/45 transition"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <FolderOpen className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="text-xs font-semibold text-white truncate">{proj.name}</span>
                  </span>
                  <span className="text-[11px] text-cyan-300 shrink-0">
                    {isAr ? 'فتح' : 'Open'}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Tool Picker Modal */}
        {pickerCandidates && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-md rounded-2xl border border-sky-400/25 bg-[#08172B] p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">
                  {isAr ? 'اختر الأداة المناسبة' : 'Pick a tool'}
                </h3>
                <button
                  type="button"
                  onClick={() => setPickerCandidates(null)}
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2">
                {pickerCandidates.map((tool) => (
                  <Link
                    key={tool.id}
                    href={buildToolHref({
                      locale,
                      toolId: tool.id,
                      projectId: currentProjectId,
                      brief: prompt.trim(),
                    })}
                    className="flex items-center justify-between rounded-xl border border-sky-400/15 bg-[#061326] p-3 hover:border-cyan-400/50 transition"
                  >
                    <span className="text-xs font-bold text-white">
                      {isAr ? tool.labelAr : tool.labelEn}
                    </span>
                    <DirArrow className="w-4 h-4 text-cyan-400" />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </AIToolLayout>
  );
};
