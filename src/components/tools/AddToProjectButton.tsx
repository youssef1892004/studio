'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, FolderPlus, Loader2, X } from 'lucide-react';
import { getProjectsByUserId } from '@/lib/graphql';
import { useAuth } from '@/contexts/AuthContext';

interface ProjectSummary {
  id: string;
  name: string;
}

export interface AddToProjectButtonProps {
  locale: 'ar' | 'en';
  jobId: string;
  currentProjectId?: string | null;
  title?: string;
  summary?: string;
  disabled?: boolean;
  onAdded?: (projectId: string) => void;
}

/**
 * Project-as-destination action:
 * - Inside a project context -> defaults to "Add to current project" (1 click, no picker).
 * - Outside a project context -> opens a picker listing the user's projects.
 */
export const AddToProjectButton: React.FC<AddToProjectButtonProps> = ({
  locale,
  jobId,
  currentProjectId,
  title,
  summary,
  disabled = false,
  onAdded,
}) => {
  const isAr = locale === 'ar';
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [manualProjectId, setManualProjectId] = useState('');
  const [saving, setSaving] = useState(false);
  const [addedToId, setAddedToId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const userId = auth?.user?.id;
    const token = auth?.token;
    if (!userId || !token) {
      setProjects([]);
      setLoadingProjects(false);
      return;
    }
    let active = true;
    setLoadingProjects(true);
    setError(null);
    getProjectsByUserId(userId, token)
      .then((list) => {
        if (!active) return;
        const rows = Array.isArray(list)
          ? list.map((p) => ({ id: String(p.id), name: String(p.name || p.id) }))
          : [];
        setProjects(rows);
      })
      .catch(() => {
        if (active) setProjects([]);
      })
      .finally(() => {
        if (active) setLoadingProjects(false);
      });
    return () => {
      active = false;
    };
  }, [open, auth?.user?.id, auth?.token]);

  const attach = async (targetProjectId: string) => {
    const cleanId = targetProjectId.trim();
    if (!cleanId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/tools/jobs/${encodeURIComponent(jobId)}/attach-project`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: cleanId, title, summary }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setAddedToId(cleanId);
      setOpen(false);
      onAdded?.(cleanId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (addedToId) {
    return (
      <Link
        href={`/${locale}/studio/${addedToId}`}
        data-testid="add-to-project-done"
        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition"
      >
        <CheckCircle2 className="w-3.5 h-3.5" />
        {isAr ? 'تمت الإضافة — افتح المشروع' : 'Added — Open Project'}
      </Link>
    );
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled || saving}
        data-testid={currentProjectId ? 'add-to-current-project-btn' : 'add-to-project-btn'}
        onClick={() => {
          if (currentProjectId) {
            void attach(currentProjectId);
          } else {
            setOpen(true);
          }
        }}
        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-45 transition"
      >
        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderPlus className="w-3.5 h-3.5" />}
        {currentProjectId
          ? isAr
            ? 'إضافة إلى المشروع الحالي'
            : 'Add to current project'
          : isAr
            ? 'إضافة إلى مشروع'
            : 'Add to project'}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          data-testid="add-to-project-modal"
        >
          <div
            dir={isAr ? 'rtl' : 'ltr'}
            className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3 text-slate-100 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {isAr ? 'اختر مشروعاً لإضافة النتيجة إليه' : 'Select destination project'}
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingProjects ? (
              <div className="flex items-center gap-2 text-xs text-slate-400 py-4 justify-center">
                <Loader2 className="w-4 h-4 animate-spin" />
                {isAr ? 'جاري تحميل المشاريع...' : 'Loading projects...'}
              </div>
            ) : projects.length > 0 ? (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={saving}
                    onClick={() => void attach(p.id)}
                    className="w-full flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-start hover:border-cyan-500/60 hover:bg-slate-800/70 transition"
                  >
                    <span className="font-medium text-white truncate">{p.name}</span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0 ms-2">
                      {p.id.slice(0, 8)}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-400 py-2">
                {isAr
                  ? 'لا توجد مشاريع متاحة حالياً أو يلزم تسجيل الدخول. يمكنك إدخال معرّف المشروع يدوياً:'
                  : 'No projects loaded (sign in to list projects), or enter a project ID manually:'}
              </div>
            )}

            <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
              <input
                type="text"
                value={manualProjectId}
                onChange={(e) => setManualProjectId(e.target.value)}
                placeholder={isAr ? 'معرّف المشروع (Project ID)' : 'Project ID'}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={saving || !manualProjectId.trim()}
                onClick={() => void attach(manualProjectId)}
                className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-45"
              >
                {isAr ? 'إضافة' : 'Add'}
              </button>
            </div>

            {error && <div className="text-xs text-rose-300">{error}</div>}
          </div>
        </div>
      )}
    </>
  );
};
