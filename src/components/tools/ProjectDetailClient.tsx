'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, ExternalLink, Folder, Loader2, Sparkles } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { getProjectById } from '@/lib/graphql';
import { buildToolHref, getToolById } from '@/lib/tools/registry';
import type { ProjectAddedJobItem, ProjectFolder } from '@/lib/tools/types';
import type { Project } from '@/lib/types';
import { GlobalToolsRail } from './GlobalToolsRail';

export interface ProjectDetailClientProps {
  locale: 'ar' | 'en';
  projectId: string;
}

export const ProjectDetailClient: React.FC<ProjectDetailClientProps> = ({
  locale,
  projectId,
}) => {
  const isAr = locale === 'ar';
  const { t } = useLanguage();
  const p = t?.toolsShell?.projects || {};
  const d = p.detail || {};
  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  const [project, setProject] = useState<Project | null>(null);
  const [items, setItems] = useState<ProjectAddedJobItem[]>([]);
  const [folders, setFolders] = useState<ProjectFolder[]>([]);
  const [folderId, setFolderId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      getProjectById(projectId).catch(() => null),
      fetch(`/api/tools/projects/${encodeURIComponent(projectId)}/items`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('/api/tools/projects')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([proj, itemsRes, metaRes]) => {
        if (!active) return;
        setProject(proj);
        setItems(Array.isArray(itemsRes?.items) ? itemsRes.items : []);
        setFolders(Array.isArray(metaRes?.folders) ? metaRes.folders : []);
        const map = metaRes?.projectFolderMap || {};
        setFolderId(map[projectId] || '');
        if (!proj) {
          setError(String(d.notFound || ''));
        }
      })
      .catch(() => {
        if (active) setError(String(d.loadError || ''));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, d.notFound, d.loadError]);

  const handleFolderChange = async (nextFolderId: string) => {
    setFolderId(nextFolderId);
    await fetch(`/api/tools/projects/${encodeURIComponent(projectId)}/folder`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderId: nextFolderId || null }),
    }).catch(() => {});
  };

  return (
    <div className="flex min-h-screen bg-[#070B13] text-slate-100">
      <GlobalToolsRail
        locale={locale}
        activeNav="projects"
        currentProjectId={projectId}
      />
      <main className="flex-1 min-w-0 p-6 sm:p-8" dir={isAr ? 'rtl' : 'ltr'}>
        <div className="max-w-5xl mx-auto space-y-6">
          <Link
            href={`/${locale}/projects`}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition"
          >
            <BackArrow className="w-3.5 h-3.5" />
            <span>{d.backToProjects}</span>
          </Link>

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-slate-400 py-8">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{p.loading}</span>
            </div>
          ) : error && !project ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-200">
              {error}
            </div>
          ) : (
            <>
              <header className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center gap-2">
                    <Folder className="w-5 h-5 text-cyan-400 shrink-0" />
                    <h1 className="text-2xl font-bold text-white break-words">
                      {project?.name || projectId}
                    </h1>
                  </div>
                  {folders.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span>{d.folderLabel}</span>
                      <select
                        value={folderId}
                        onChange={(e) => void handleFolderChange(e.target.value)}
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                      >
                        <option value="">{p.noFolder}</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name} ({f.scope === 'team' ? p.folderScopeTeam : p.folderScopePrivate})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 shrink-0">
                  <Link
                    href={`/${locale}/tools?projectId=${encodeURIComponent(projectId)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{d.startToolCta}</span>
                  </Link>
                  <Link
                    href={`/${locale}/studio/${projectId}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400"
                  >
                    <span>{d.openInEditor}</span>
                  </Link>
                </div>
              </header>

              {/* Added Jobs with link back to the exact producing job */}
              <section className="space-y-3" data-testid="project-detail-added-jobs">
                <h2 className="text-lg font-bold text-white">{d.addedJobsTitle}</h2>
                {items.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-xs text-slate-400">
                    {d.addedJobsEmpty}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {items.map((item) => {
                      const tool = getToolById(item.toolId);
                      const toolLabel = tool
                        ? isAr
                          ? tool.labelAr
                          : tool.labelEn
                        : item.toolId;
                      return (
                        <div
                          key={item.id}
                          data-testid={`project-added-job-${item.jobId}`}
                          className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2 min-w-0"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              title={item.title}
                              className="text-sm font-bold text-white break-words"
                            >
                              {item.title}
                            </span>
                            <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 shrink-0">
                              {toolLabel}
                            </span>
                          </div>
                          {item.summary && (
                            <p className="text-xs text-slate-400 leading-relaxed break-words">
                              {item.summary}
                            </p>
                          )}
                          <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
                            <Link
                              href={buildToolHref({
                                locale,
                                toolId: item.toolId,
                                projectId,
                                jobId: item.jobId,
                              })}
                              data-testid={`project-open-source-job-${item.jobId}`}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              <span>{d.openSourceJob}</span>
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
