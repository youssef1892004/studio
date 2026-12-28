'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Layers, X } from 'lucide-react';
import { buildToolHref, getToolById } from '@/lib/tools/registry';
import type { ProjectAddedJobItem } from '@/lib/tools/types';

export interface ProjectAddedJobsPanelProps {
  locale: 'ar' | 'en';
  projectId: string;
}

/**
 * Inside a project (/studio/[id]), displays every tool job output added to this project
 * with a direct link back to the producing job page.
 */
export const ProjectAddedJobsPanel: React.FC<ProjectAddedJobsPanelProps> = ({
  locale,
  projectId,
}) => {
  const isAr = locale === 'ar';
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ProjectAddedJobItem[]>([]);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    fetch(`/api/tools/projects/${encodeURIComponent(projectId)}/items`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.ok || !Array.isArray(data.items)) return;
        setItems(data.items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [projectId, open]);

  return (
    <div className="relative" data-testid="project-added-jobs-widget">
      <button
        type="button"
        data-testid="project-added-jobs-toggle"
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-4 end-4 z-40 inline-flex items-center gap-2 rounded-full border border-cyan-500/40 bg-slate-900/95 px-3.5 py-2 text-xs font-semibold text-cyan-200 shadow-lg hover:bg-slate-800 transition"
      >
        <Layers className="w-3.5 h-3.5 text-cyan-400" />
        <span>
          {isAr ? `مخرجات الأدوات (${items.length})` : `Added Outputs (${items.length})`}
        </span>
      </button>

      {open && (
        <div
          dir={isAr ? 'rtl' : 'ltr'}
          data-testid="project-added-jobs-panel"
          className="fixed bottom-16 end-4 z-50 w-80 max-h-96 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-3.5 shadow-2xl space-y-2.5"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h3 className="text-xs font-bold text-white">
              {isAr ? 'العناصر المضافة لهذا المشروع' : 'Added to this project'}
            </h3>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {items.length === 0 ? (
            <div className="text-[11px] text-slate-400 py-4 text-center">
              {isAr
                ? 'لم تتم إضافة مخرجات من صفحات الأدوات بعد. شغّل أي أداة من الشريط الجانبي وأضفها هنا.'
                : 'No tool outputs added yet. Run any tool from the global rail and click "Add to current project".'}
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((item) => {
                const tool = getToolById(item.toolId);
                const jobHref = buildToolHref({
                  locale,
                  toolId: item.toolId,
                  projectId,
                  jobId: item.jobId,
                });
                return (
                  <div
                    key={item.id}
                    data-testid={`project-added-item-${item.jobId}`}
                    className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">
                        {item.title}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-mono text-cyan-300 shrink-0">
                        {isAr ? tool?.labelAr || item.toolId : tool?.labelEn || item.toolId}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-2">{item.summary}</p>
                    <Link
                      href={jobHref}
                      className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline pt-0.5"
                    >
                      <ExternalLink className="w-3 h-3" />
                      {isAr ? `الوظيفة: ${item.jobId.slice(-8)}` : `Job: ${item.jobId.slice(-8)}`}
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
