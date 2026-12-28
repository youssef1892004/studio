'use client';

import React, { MouseEvent, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Edit,
  Folder,
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type { Project } from '@/lib/types';
import {
  resolveExistingProjectHref,
  STUDIO_DESKTOP_MIN_WIDTH_PX,
} from '@/lib/creation-chat/landing-helpers';
import { isActualMediaUrl } from '@/lib/media-streaming';
import type { ViewMode } from '../types';

function resolvePreviewUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('blob:')) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('/api/') || trimmed.startsWith('/')) {
    return trimmed;
  }
  if (trimmed.includes('wasabisys.com') || trimmed.includes('amazonaws.com') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return `/api/asset-proxy?url=${encodeURIComponent(trimmed)}`;
  }
  if (
    trimmed.startsWith('voicestudio/') ||
    trimmed.startsWith('studio-uploads/') ||
    trimmed.startsWith('uploads/')
  ) {
    const full = `https://s3.eu-south-1.wasabisys.com/voicestudio/${trimmed.replace(/^\/+/, '')}`;
    return `/api/asset-proxy?url=${encodeURIComponent(full)}`;
  }
  return '';
}

export type ProjectFilterTab = 'all' | 'in_progress' | 'completed' | 'starred';

function deriveProjectStatus(project: Project): 'in_progress' | 'completed' {
  const blocks = Array.isArray(project.blocks_json) ? project.blocks_json : null;
  if (blocks && blocks.length > 0) return 'completed';
  if (project.status === 'completed') return 'completed';
  return 'in_progress';
}

interface ProjectPreviewMedia {
  url: string;
  kind: 'image' | 'video';
}

function collectCandidateItems(raw: unknown): any[] {
  if (!raw) return [];
  if (typeof raw === 'string') {
    try {
      return collectCandidateItems(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'object') {
    const obj = raw as Record<string, any>;
    const lists: any[] = [];
    for (const key of ['timelineItems', 'videoTrackItems', 'items', 'blocks', 'scenes', 'cards']) {
      if (Array.isArray(obj[key])) lists.push(...obj[key]);
    }
    return lists;
  }
  return [];
}

function extractProjectMediaPreview(project: Project): ProjectPreviewMedia {
  if (typeof project.image_url === 'string' && project.image_url.trim()) {
    const resolved = resolvePreviewUrl(project.image_url) || project.image_url.trim();
    return { url: resolved, kind: 'image' };
  }

  const candidates = collectCandidateItems((project as any).blocks_json);
  const visuals = candidates
    .filter((item) => item && typeof item === 'object')
    .filter((item) => {
      const t = String(item.type || '').toLowerCase();
      return t === 'image' || t === 'video' || t === 'scene';
    })
    .sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));

  for (const item of visuals) {
    const rawUrl = item.thumbnailUrl || item.poster || item.url || item.src || (typeof item.content === 'string' ? item.content : '');
    if (!rawUrl || typeof rawUrl !== 'string') continue;
    // Skip ephemeral blob: URLs saved from another session/browser
    if (rawUrl.startsWith('blob:')) continue;
    if (!isActualMediaUrl(rawUrl) && !rawUrl.startsWith('/')) continue;

    const cleanUrl = resolvePreviewUrl(rawUrl) || rawUrl;
    const isVideoExt = /\.(mp4|webm|mov|mkv|m4v|avi)($|\?)/i.test(rawUrl.split('#')[0]);
    const isImageThumb = Boolean(item.thumbnailUrl || item.poster) && !/\.(mp4|webm|mov|mkv|m4v|avi)($|\?)/i.test(String(item.thumbnailUrl || item.poster));
    const kind: 'image' | 'video' =
      isImageThumb ? 'image' : isVideoExt || item.type === 'video' ? 'video' : 'image';

    return { url: cleanUrl, kind };
  }

  return { url: '/assets/project_thumb.png', kind: 'image' };
}

const ProjectThumbnail: React.FC<{ project: Project }> = ({ project }) => {
  const preview = useMemo(() => extractProjectMediaPreview(project), [project]);
  const [failed, setFailed] = useState(false);

  if (failed || preview.url === '/assets/project_thumb.png') {
    return (
      <Image
        fill
        src="/assets/project_thumb.png"
        alt={project.name}
        className="object-cover opacity-90 group-hover:opacity-100 group-hover:scale-[1.03] transition duration-300"
      />
    );
  }

  if (preview.kind === 'video') {
    return (
      <video
        src={`${preview.url}#t=0.2`}
        muted
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => {
          try {
            const v = e.currentTarget;
            if (v.duration > 0.5 && v.currentTime === 0) {
              v.currentTime = Math.min(0.5, v.duration * 0.1);
            }
          } catch {}
        }}
        onError={() => setFailed(true)}
        className="w-full h-full object-cover opacity-90 group-hover:opacity-100 group-hover:scale-[1.03] transition duration-300"
      />
    );
  }

  return (
    <img
      src={preview.url}
      alt={project.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover opacity-90 group-hover:opacity-100 group-hover:scale-[1.03] transition duration-300"
    />
  );
};

function formatDuration(raw: unknown): string | null {
  const sec = Number(raw);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export interface RecentProjectsSectionProps {
  locale: 'ar' | 'en';
  userId?: string;
  projects: Project[];
  searchQuery: string;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onCreateClick: () => void;
  onEditProject: (project: Project, e: MouseEvent) => void;
  onDeleteProject: (project: Project, e: MouseEvent) => void;
}

export const RecentProjectsSection: React.FC<RecentProjectsSectionProps> = ({
  locale,
  userId,
  projects,
  searchQuery,
  viewMode,
  onViewModeChange,
  onCreateClick,
  onEditProject,
  onDeleteProject,
}) => {
  const isAr = locale === 'ar';
  const DirArrow = isAr ? ArrowLeft : ArrowRight;
  const [filterTab, setFilterTab] = useState<ProjectFilterTab>('all');
  const [visibleCount, setVisibleCount] = useState(4);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(STUDIO_DESKTOP_MIN_WIDTH_PX);
  const [starredIds, setStarredIds] = useState<string[]>([]);

  const starStorageKey = userId ? `muejam_starred_projects_${userId}` : '';

  useEffect(() => {
    if (typeof window === 'undefined' || !starStorageKey) return;
    try {
      const saved = JSON.parse(localStorage.getItem(starStorageKey) || '[]');
      if (Array.isArray(saved)) setStarredIds(saved.map(String));
    } catch {}
  }, [starStorageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setViewportWidth(window.innerWidth);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = () => setOpenMenuId(null);
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [openMenuId]);

  const toggleStar = (projectId: string, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setStarredIds((prev) => {
      const next = prev.includes(projectId)
        ? prev.filter((id) => id !== projectId)
        : [...prev, projectId];
      if (typeof window !== 'undefined' && starStorageKey) {
        try {
          localStorage.setItem(starStorageKey, JSON.stringify(next));
        } catch {}
      }
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((proj) => {
      if (q && !proj.name.toLowerCase().includes(q) && !(proj.description || '').toLowerCase().includes(q)) {
        return false;
      }
      const status = deriveProjectStatus(proj);
      if (filterTab === 'in_progress') return status === 'in_progress';
      if (filterTab === 'completed') return status === 'completed';
      if (filterTab === 'starred') return starredIds.includes(proj.id);
      return true;
    });
  }, [filterTab, projects, searchQuery, starredIds]);

  const tabs: Array<{ id: ProjectFilterTab; label: string; withStar?: boolean }> = [
    { id: 'all', label: isAr ? 'كل المشاريع' : 'All Projects' },
    { id: 'in_progress', label: isAr ? 'قيد التنفيذ' : 'In Progress' },
    { id: 'completed', label: isAr ? 'مكتملة' : 'Completed' },
    { id: 'starred', label: isAr ? 'المميزة' : 'Starred', withStar: true },
  ];

  return (
    <section id="recent-projects-section" className="space-y-4" data-testid="dashboard-recent-projects">
      {/* Title Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-white">
          {isAr ? 'المشاريع الأخيرة' : 'Recent Projects'}
        </h2>
        <button
          type="button"
          onClick={onCreateClick}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] px-5 py-2.5 text-sm font-bold text-white shadow-[0_6px_20px_rgba(14,165,233,0.35)] hover:shadow-[0_8px_26px_rgba(14,165,233,0.45)] hover:scale-[1.02] transition-all shrink-0"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>{isAr ? 'إنشاء مشروع جديد' : 'New Project'}</span>
        </button>
      </div>

      {/* Filters + View Toggle + See All */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`project-filter-${tab.id}`}
                onClick={() => setFilterTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] text-white shadow-[0_4px_14px_rgba(14,165,233,0.28)]'
                    : 'border border-sky-400/18 bg-[#0A1A30]/80 text-slate-300 hover:text-white hover:border-sky-400/35'
                }`}
              >
                {tab.withStar && <Star className="w-3.5 h-3.5 shrink-0" />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-xl border border-sky-400/18 bg-[#0A1A30]/80 p-0.5">
            <button
              type="button"
              onClick={() => onViewModeChange('grid')}
              aria-label={isAr ? 'عرض شبكة' : 'Grid view'}
              className={`p-1.5 rounded-lg transition ${
                viewMode === 'grid' ? 'bg-[#0EA5E9] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('list')}
              aria-label={isAr ? 'عرض قائمة' : 'List view'}
              className={`p-1.5 rounded-lg transition ${
                viewMode === 'list' ? 'bg-[#0EA5E9] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>

          {filtered.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount(filtered.length)}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-400/18 bg-[#0A1A30]/80 hover:bg-[#102746] px-3 py-1.5 text-xs font-medium text-slate-200 transition"
            >
              <span>{isAr ? 'عرض الكل' : 'See All'}</span>
              <DirArrow className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Cards / List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-sky-400/20 bg-[#08172B]/60 py-14 px-6 text-center space-y-3">
          <Folder className="w-10 h-10 text-sky-400/50 mx-auto" />
          <p className="text-sm font-semibold text-slate-300">
            {isAr ? 'لا توجد مشاريع مطابقة حالياً.' : 'No matching projects found.'}
          </p>
          <button
            type="button"
            onClick={onCreateClick}
            className="text-xs font-bold text-cyan-400 hover:text-cyan-300 hover:underline"
          >
            {isAr ? 'ابدأ أول مشروع لك الآن' : 'Create your first project'}
          </button>
        </div>
      ) : (
        <div
          className={
            viewMode === 'grid'
              ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4'
              : 'flex flex-col gap-3'
          }
        >
          {filtered.slice(0, visibleCount).map((project) => {
            const href = resolveExistingProjectHref({
              projectId: project.id,
              locale,
              viewportWidthPx: viewportWidth,
            });
            const status = deriveProjectStatus(project);
            const durationLabel = formatDuration(project.duration_sec ?? project.duration);
            const isStarred = starredIds.includes(project.id);
            const menuOpen = openMenuId === project.id;
            const dateStr = new Date(project.updated_at || project.created_at).toLocaleDateString(
              isAr ? 'ar-EG' : 'en-US',
              { month: 'short', day: 'numeric', year: 'numeric' }
            );

            return (
              <article
                key={project.id}
                data-testid={`project-card-link-${project.id}`}
                className={`group relative rounded-2xl border border-sky-400/15 bg-gradient-to-b from-[#0C1F38]/90 to-[#071426]/95 hover:border-cyan-400/45 transition-all shadow-[0_8px_24px_rgba(2,8,20,0.45)] ${
                  viewMode === 'grid'
                    ? 'flex flex-col overflow-visible'
                    : 'flex flex-row items-center gap-4 p-2.5 overflow-visible'
                }`}
              >
                {/* Thumbnail */}
                <Link
                  href={href}
                  className={`relative block overflow-hidden bg-[#061224] shrink-0 ${
                    viewMode === 'grid'
                      ? 'aspect-[16/10] w-full rounded-t-2xl'
                      : 'w-32 sm:w-44 aspect-video rounded-xl'
                  }`}
                >
                  <ProjectThumbnail project={project} />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#061224]/70 via-transparent to-transparent" />
                  {durationLabel && (
                    <span className="absolute bottom-2 end-2 rounded-md bg-black/75 border border-white/10 px-1.5 py-0.5 text-[10px] font-mono text-white tabular-nums">
                      {durationLabel}
                    </span>
                  )}
                  {isStarred && (
                    <span className="absolute top-2 start-2 rounded-full bg-black/60 p-1 text-amber-300">
                      <Star className="w-3 h-3 fill-amber-300" />
                    </span>
                  )}
                </Link>

                {/* Info */}
                <div
                  className={`flex-1 min-w-0 flex items-center justify-between gap-2 ${
                    viewMode === 'grid' ? 'p-3.5' : 'px-2'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <Link
                      href={href}
                      title={project.name}
                      className="block text-sm font-bold text-white truncate hover:text-cyan-300 transition"
                    >
                      {project.name}
                    </Link>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                      <span className="truncate">{dateStr}</span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            status === 'completed' ? 'bg-emerald-400' : 'bg-sky-400'
                          }`}
                        />
                        <span className={status === 'completed' ? 'text-emerald-300' : 'text-sky-300'}>
                          {status === 'completed'
                            ? isAr
                              ? 'مكتمل'
                              : 'Completed'
                            : isAr
                              ? 'قيد التنفيذ'
                              : 'In Progress'}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Context menu button */}
                  <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-label={isAr ? 'خيارات المشروع' : 'Project actions'}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setOpenMenuId((prev) => (prev === project.id ? null : project.id));
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#132E52] transition"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>

                    {menuOpen && (
                      <div
                        dir={isAr ? 'rtl' : 'ltr'}
                        className={`absolute bottom-8 z-30 w-44 rounded-xl border border-sky-400/20 bg-[#08172B] p-1.5 shadow-2xl space-y-0.5 ${
                          isAr ? 'left-0' : 'right-0'
                        }`}
                      >
                        <Link
                          href={`/${locale}/projects/${project.id}/create`}
                          data-testid={`project-create-chat-${project.id}`}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-cyan-200 hover:bg-[#0E2440]"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{isAr ? 'المخرج الذكي' : 'AI Director'}</span>
                        </Link>
                        <button
                          type="button"
                          onClick={(e) => {
                            toggleStar(project.id, e);
                            setOpenMenuId(null);
                          }}
                          className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-200 hover:bg-[#0E2440]"
                        >
                          <Star className={`w-3.5 h-3.5 ${isStarred ? 'fill-amber-300 text-amber-300' : ''}`} />
                          <span>
                            {isStarred ? (isAr ? 'إزالة التمييز' : 'Unstar') : isAr ? 'تمييز بنجمة' : 'Star'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            onEditProject(project, e);
                            setOpenMenuId(null);
                          }}
                          className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-200 hover:bg-[#0E2440]"
                        >
                          <Edit className="w-3.5 h-3.5" />
                          <span>{isAr ? 'تعديل' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            onDeleteProject(project, e);
                            setOpenMenuId(null);
                          }}
                          className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-rose-300 hover:bg-rose-500/15"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{isAr ? 'حذف' : 'Delete'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {filtered.length > visibleCount && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + 4)}
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/20 bg-[#0A1A30] hover:bg-[#102746] px-5 py-2 text-xs font-semibold text-slate-200 transition"
          >
            <span>{isAr ? 'عرض المزيد' : 'Show more'}</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </section>
  );
};
