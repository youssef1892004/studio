'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Captions,
  Clock,
  Film,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Loader2,
  Lock,
  Mic,
  MoreVertical,
  Music,
  PenLine,
  Plus,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { getProjectsByUserId, insertProject } from '@/lib/graphql';
import { formatRelativeTime, formatToolsText } from '@/lib/tools/i18n';
import { resolveProjectPlanCap } from '@/lib/tools/project-caps';
import { getToolById } from '@/lib/tools/registry';
import type {
  ProjectCardSummary,
  ProjectFolder,
  ProjectFolderScope,
  ToolRegistryEntry,
} from '@/lib/tools/types';
import type { Project } from '@/lib/types';
import { GlobalToolsRail } from './GlobalToolsRail';

type ActiveFilter =
  | { kind: 'all' }
  | { kind: 'shared' }
  | { kind: 'unfiled' }
  | { kind: 'folder'; folderId: string };

export interface ProjectsShellClientProps {
  locale: 'ar' | 'en';
}

function renderCardToolIcon(
  iconName: ToolRegistryEntry['iconName'] | undefined,
  className = 'w-8 h-8 text-cyan-300/80'
) {
  switch (iconName) {
    case 'film':
      return <Film className={className} />;
    case 'pen':
      return <PenLine className={className} />;
    case 'mic':
      return <Mic className={className} />;
    case 'captions':
      return <Captions className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    case 'layout':
      return <LayoutTemplate className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'music':
      return <Music className={className} />;
    case 'wand':
      return <Wand2 className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    default:
      return <Folder className={className} />;
  }
}

function formatItemCount(count: number, p: Record<string, string>): string {
  if (count <= 0) return String(p.itemCountZero || '');
  if (count === 1) return String(p.itemCountOne || '');
  if (count === 2) return String(p.itemCountTwo || '');
  if (count <= 10) return formatToolsText(p.itemCountMany, { count });
  return formatToolsText(p.itemCountOther, { count });
}

export const ProjectsShellClient: React.FC<ProjectsShellClientProps> = ({ locale }) => {
  const isAr = locale === 'ar';
  const auth = useAuth();
  const { t } = useLanguage();
  const p = (t?.toolsShell?.projects || {}) as Record<string, any>;
  const localizedPlans = (t?.toolsShell?.plans || {}) as Record<string, string>;

  const [projects, setProjects] = useState<Project[]>([]);
  const [folders, setFolders] = useState<ProjectFolder[]>([]);
  const [projectFolderMap, setProjectFolderMap] = useState<Record<string, string | null>>({});
  const [sharedProjectIds, setSharedProjectIds] = useState<string[]>([]);
  const [projectSummaries, setProjectSummaries] = useState<Record<string, ProjectCardSummary>>({});
  const [loading, setLoading] = useState(true);

  const [filter, setFilter] = useState<ActiveFilter>({ kind: 'all' });
  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);

  // Create project sheet (name ONLY)
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Upgrade sheet (only opened when user clicks New Project while at cap)
  const [showUpgradeSheet, setShowUpgradeSheet] = useState(false);

  // Create folder (private or team)
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderScope, setFolderScope] = useState<ProjectFolderScope>('private');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  const loadAll = async () => {
    const userId = auth?.user?.id;
    const token = auth?.token;
    if (!userId || !token) {
      setProjects([]);
      setFolders([]);
      setProjectFolderMap({});
      setSharedProjectIds([]);
      setProjectSummaries({});
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [projList, metaRes] = await Promise.all([
        getProjectsByUserId(userId, token),
        fetch('/api/tools/projects').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      const rows = Array.isArray(projList) ? projList : [];
      const fMap: Record<string, string | null> = metaRes?.projectFolderMap || {};
      setProjectFolderMap(fMap);
      setFolders(Array.isArray(metaRes?.folders) ? metaRes.folders : []);
      setSharedProjectIds(Array.isArray(metaRes?.sharedProjectIds) ? metaRes.sharedProjectIds : []);
      setProjectSummaries(
        metaRes?.projectSummaries && typeof metaRes.projectSummaries === 'object'
          ? metaRes.projectSummaries
          : {}
      );
      setProjects(
        rows.map((row) => ({
          ...row,
          folderId: fMap[row.id] ?? null,
        }))
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!auth.isLoading) {
      void loadAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.isLoading, auth.user?.id, auth.token]);

  useEffect(() => {
    if (!openMenuProjectId) return;
    const onDocClick = () => setOpenMenuProjectId(null);
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [openMenuProjectId]);

  const currentUserId = auth?.user?.id || '';
  const ownedProjects = useMemo(
    () => projects.filter((proj) => !currentUserId || proj.user_id === currentUserId),
    [projects, currentUserId]
  );

  // Membership-based "Shared with me" filter (NOT a separate project store)
  const sharedProjects = useMemo(() => {
    const sharedSet = new Set(sharedProjectIds);
    return projects.filter(
      (proj) =>
        (currentUserId && proj.user_id !== currentUserId) || sharedSet.has(proj.id)
    );
  }, [projects, sharedProjectIds, currentUserId]);

  const capInfo = useMemo(
    () => resolveProjectPlanCap(auth?.subscription?.plan?.name),
    [auth?.subscription?.plan?.name]
  );
  const currentPlanLabel = localizedPlans[capInfo.currentPlanId] || '';
  const nextPlanLabel = capInfo.nextPlanId ? localizedPlans[capInfo.nextPlanId] || '' : '';
  const capReached = capInfo.currentCap !== null && ownedProjects.length >= capInfo.currentCap;
  const formattedUpgradePrice = formatToolsText(p.upgradeSheetPrice, {
    egp: capInfo.nextPlanPriceEGP ?? 0,
    usd: capInfo.nextPlanPriceUSD ?? 0,
  });

  const privateFolders = useMemo(
    () => folders.filter((f) => f.scope === 'private'),
    [folders]
  );
  const teamFolders = useMemo(
    () => folders.filter((f) => f.scope === 'team'),
    [folders]
  );

  const visibleProjects = useMemo(() => {
    if (filter.kind === 'shared') return sharedProjects;
    if (filter.kind === 'unfiled') {
      return ownedProjects.filter((proj) => !(projectFolderMap[proj.id] ?? proj.folderId));
    }
    if (filter.kind === 'folder') {
      return ownedProjects.filter(
        (proj) => (projectFolderMap[proj.id] ?? proj.folderId) === filter.folderId
      );
    }
    return projects;
  }, [filter, projects, ownedProjects, sharedProjects, projectFolderMap]);

  const handleNewProjectClick = () => {
    if (capReached) {
      setShowUpgradeSheet(true);
      return;
    }
    setCreateError(null);
    setShowCreateSheet(true);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) {
      setCreateError(String(p.createNameRequired || ''));
      return;
    }
    if (!auth?.user?.id) return;
    if (capReached) {
      setShowCreateSheet(false);
      setShowUpgradeSheet(true);
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await insertProject(clean, '', auth.user.id);
      if (filter.kind === 'folder') {
        await fetch(`/api/tools/projects/${encodeURIComponent(created.id)}/folder`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folderId: filter.folderId }),
        }).catch(() => {});
      }
      setNewName('');
      setShowCreateSheet(false);
      await loadAll();
    } catch {
      setCreateError(String(p.createFailed || ''));
    } finally {
      setCreating(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = folderName.trim();
    if (!clean) return;
    setCreatingFolder(true);
    setFolderError(null);
    try {
      const res = await fetch('/api/tools/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: clean, scope: folderScope }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error('folder_create_failed');
      setFolderName('');
      setShowNewFolder(false);
      await loadAll();
    } catch {
      setFolderError(String(p.folderCreateFailed || ''));
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleAssignFolder = async (projectId: string, folderId: string | null) => {
    setProjectFolderMap((prev) => ({ ...prev, [projectId]: folderId }));
    const res = await fetch(`/api/tools/projects/${encodeURIComponent(projectId)}/folder`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderId }),
    }).catch(() => null);
    if (!res || !res.ok) {
      setFolderError(String(p.folderAssignFailed || ''));
      await loadAll();
    }
  };

  const hasAnyProjects = projects.length > 0;
  const emptyFilterMessage =
    filter.kind === 'shared' ? p.emptyShared : p.emptyFolder;

  return (
    <div className="flex min-h-screen bg-[#070B13] text-slate-100">
      <GlobalToolsRail locale={locale} activeNav="projects" />
      <main className="flex-1 min-w-0 p-6 sm:p-8" dir={isAr ? 'rtl' : 'ltr'}>
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Header — clean, no plan-limit banner cluttering the workspace */}
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-bold text-white break-words">
                {p.title}
              </h1>
              {hasAnyProjects && (
                <p className="text-sm text-slate-400 break-words">{p.subtitle}</p>
              )}
            </div>
            {auth?.user?.id && hasAnyProjects && (
              <button
                type="button"
                data-testid="projects-new-btn"
                onClick={handleNewProjectClick}
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-400 transition shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{p.createButton}</span>
              </button>
            )}
          </header>

          {!auth?.user?.id && !auth.isLoading ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-center space-y-4">
              <p className="text-sm text-slate-300">{p.signInPrompt}</p>
              <Link
                href={`/${locale}/login`}
                className="inline-block rounded-xl bg-cyan-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-400"
              >
                {p.signInCta}
              </Link>
            </div>
          ) : loading ? (
            <div className="flex items-center gap-2 text-xs text-slate-400 py-10">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{p.loading}</span>
            </div>
          ) : !hasAnyProjects ? (
            /* First-run state: one sentence + one create action, NO empty grid */
            <section
              data-testid="projects-first-run"
              className="rounded-2xl border border-slate-800 bg-slate-900/60 px-6 py-16 text-center max-w-2xl mx-auto mt-8 space-y-5"
            >
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/10">
                <Folder className="h-7 w-7 text-cyan-300" />
              </div>
              <p className="text-base text-slate-200 leading-relaxed max-w-lg mx-auto">
                {p.firstRunSentence}
              </p>
              <button
                type="button"
                data-testid="projects-first-run-cta"
                onClick={handleNewProjectClick}
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-6 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-400 transition"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{p.firstRunCta}</span>
              </button>
            </section>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-6">
              {/* Folder & Membership Filters */}
              <aside className="space-y-4">
                <div className="space-y-1">
                  <button
                    type="button"
                    data-testid="projects-filter-all"
                    onClick={() => setFilter({ kind: 'all' })}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
                      filter.kind === 'all'
                        ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                        : 'text-slate-300 border border-transparent hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Folder className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate" title={String(p.allProjects || '')}>
                        {p.allProjects}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{projects.length}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="projects-filter-shared"
                    onClick={() => setFilter({ kind: 'shared' })}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
                      filter.kind === 'shared'
                        ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                        : 'text-slate-300 border border-transparent hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Share2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate" title={String(p.sharedWithMe || '')}>
                        {p.sharedWithMe}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {sharedProjects.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="projects-filter-unfiled"
                    onClick={() => setFilter({ kind: 'unfiled' })}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
                      filter.kind === 'unfiled'
                        ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                        : 'text-slate-300 border border-transparent hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="truncate" title={String(p.unfiled || '')}>
                      {p.unfiled}
                    </span>
                  </button>
                </div>

                {/* Private Folders Group */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 px-2 text-[10px] font-bold text-slate-400">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span className="truncate" title={String(p.privateFolders || '')}>
                      {p.privateFolders}
                    </span>
                  </div>
                  {privateFolders.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => setFilter({ kind: 'folder', folderId: folder.id })}
                      className={`w-full flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs transition ${
                        filter.kind === 'folder' && filter.folderId === folder.id
                          ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                          : 'text-slate-300 border border-transparent hover:bg-slate-800/70'
                      }`}
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      <span className="truncate" title={folder.name}>
                        {folder.name}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Team Folders Group */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 px-2 text-[10px] font-bold text-slate-400">
                    <Users className="w-3 h-3 shrink-0" />
                    <span className="truncate" title={String(p.teamFolders || '')}>
                      {p.teamFolders}
                    </span>
                  </div>
                  {teamFolders.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => setFilter({ kind: 'folder', folderId: folder.id })}
                      className={`w-full flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs transition ${
                        filter.kind === 'folder' && filter.folderId === folder.id
                          ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                          : 'text-slate-300 border border-transparent hover:bg-slate-800/70'
                      }`}
                    >
                      <Folder className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                      <span className="truncate" title={folder.name}>
                        {folder.name}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Add Folder Control */}
                <div className="pt-2 border-t border-slate-800">
                  {!showNewFolder ? (
                    <button
                      type="button"
                      data-testid="projects-new-folder-btn"
                      onClick={() => setShowNewFolder(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:border-cyan-500/50 transition"
                    >
                      <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>{p.newFolder}</span>
                    </button>
                  ) : (
                    <form onSubmit={handleCreateFolder} className="space-y-2">
                      <input
                        type="text"
                        value={folderName}
                        onChange={(e) => setFolderName(e.target.value)}
                        data-testid="projects-folder-name-input"
                        placeholder={String(p.folderNamePlaceholder || '')}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                      />
                      <div className="flex gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setFolderScope('private')}
                          className={`flex-1 rounded-md border px-2 py-1 ${
                            folderScope === 'private'
                              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                              : 'border-slate-700 text-slate-400'
                          }`}
                        >
                          {p.folderScopePrivate}
                        </button>
                        <button
                          type="button"
                          onClick={() => setFolderScope('team')}
                          className={`flex-1 rounded-md border px-2 py-1 ${
                            folderScope === 'team'
                              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                              : 'border-slate-700 text-slate-400'
                          }`}
                        >
                          {p.folderScopeTeam}
                        </button>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="submit"
                          disabled={creatingFolder || !folderName.trim()}
                          data-testid="projects-folder-submit"
                          className="flex-1 rounded-lg bg-cyan-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-45"
                        >
                          {p.folderCreate}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowNewFolder(false)}
                          className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300"
                        >
                          {p.createCancel}
                        </button>
                      </div>
                    </form>
                  )}
                  {folderError && <p className="mt-2 text-[11px] text-rose-300">{folderError}</p>}
                </div>
              </aside>

              {/* Project Cards Grid */}
              <div className="min-w-0">
                {visibleProjects.length === 0 ? (
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
                    {emptyFilterMessage}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                    {visibleProjects.map((project) => {
                      const summary = projectSummaries[project.id];
                      const itemCount = summary?.itemCount ?? 0;
                      const toolIds = summary?.toolIds ?? [];
                      const latestTool = summary?.latestToolId
                        ? getToolById(summary.latestToolId)
                        : undefined;
                      const lastUpdatedIso =
                        summary?.latestUpdatedAt || project.updated_at || project.created_at;
                      const relativeTime = formatRelativeTime(lastUpdatedIso, locale);
                      const activeFolderId = projectFolderMap[project.id] ?? project.folderId ?? '';
                      const isMenuOpen = openMenuProjectId === project.id;

                      return (
                        <article
                          key={project.id}
                          data-testid={`project-card-${project.id}`}
                          className="group relative rounded-2xl border border-slate-800 bg-slate-900/75 overflow-visible flex flex-col hover:border-cyan-500/45 transition min-w-0"
                        >
                          {/* 16:9 Thumbnail: Image -> Video Frame -> Tool Icon */}
                          <Link
                            href={`/${locale}/projects/${project.id}`}
                            className="block relative aspect-video w-full overflow-hidden rounded-t-2xl bg-gradient-to-br from-slate-800 via-slate-900 to-[#0B172A]"
                          >
                            {summary?.latestThumbnailUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={summary.latestThumbnailUrl}
                                alt={project.name}
                                className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                              />
                            ) : summary?.latestVideoFrameUrl ? (
                              <video
                                src={summary.latestVideoFrameUrl}
                                muted
                                playsInline
                                preload="metadata"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center">
                                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-700/80 bg-slate-950/60">
                                  {renderCardToolIcon(latestTool?.iconName)}
                                </div>
                              </div>
                            )}
                          </Link>

                          {/* Card Body */}
                          <div className="flex flex-1 flex-col justify-between gap-3 p-4 min-w-0">
                            <div className="space-y-2.5 min-w-0">
                              <Link
                                href={`/${locale}/projects/${project.id}`}
                                title={project.name}
                                className="block font-bold text-base text-white hover:text-cyan-300 transition leading-snug break-words"
                              >
                                {project.name}
                              </Link>

                              {/* Item count + relative last-updated time */}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                                <span data-testid={`project-card-count-${project.id}`}>
                                  {formatItemCount(itemCount, p)}
                                </span>
                                {relativeTime && (
                                  <span
                                    className="inline-flex items-center gap-1"
                                    title={lastUpdatedIso}
                                  >
                                    <Clock className="w-3 h-3 shrink-0" />
                                    <span>{relativeTime}</span>
                                  </span>
                                )}
                              </div>

                              {/* Tool badges */}
                              <div className="flex flex-wrap items-center gap-1.5 min-h-[22px]">
                                {toolIds.length === 0 ? (
                                  <span className="text-[11px] text-slate-500">
                                    {p.noToolsYet}
                                  </span>
                                ) : (
                                  <>
                                    {toolIds.slice(0, 3).map((tid) => {
                                      const tool = getToolById(tid);
                                      const label = tool
                                        ? isAr
                                          ? tool.labelAr
                                          : tool.labelEn
                                        : tid;
                                      return (
                                        <span
                                          key={tid}
                                          title={label}
                                          className="rounded-md border border-slate-700 bg-slate-950/80 px-2 py-0.5 text-[10px] font-medium text-slate-200 truncate max-w-[140px]"
                                        >
                                          {label}
                                        </span>
                                      );
                                    })}
                                    {toolIds.length > 3 && (
                                      <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                                        {formatToolsText(p.moreTools, {
                                          count: toolIds.length - 3,
                                        })}
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Single primary action ("Open") + overflow menu ("Open in editor") */}
                            <div className="relative flex items-center justify-between gap-2 pt-3 border-t border-slate-800">
                              <Link
                                href={`/${locale}/projects/${project.id}`}
                                data-testid={`project-card-open-${project.id}`}
                                className="flex-1 text-center rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 transition"
                              >
                                {p.open}
                              </Link>

                              <button
                                type="button"
                                data-testid={`project-card-menu-btn-${project.id}`}
                                aria-label={String(p.cardMenu || '')}
                                title={String(p.cardMenu || '')}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuProjectId((prev) =>
                                    prev === project.id ? null : project.id
                                  );
                                }}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500 hover:text-white transition shrink-0"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>

                              {isMenuOpen && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  data-testid={`project-card-menu-${project.id}`}
                                  className={`absolute bottom-11 z-30 w-52 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl space-y-1 ${
                                    isAr ? 'left-0' : 'right-0'
                                  }`}
                                >
                                  <Link
                                    href={`/${locale}/studio/${project.id}`}
                                    data-testid={`project-card-editor-link-${project.id}`}
                                    className="block w-full rounded-lg px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 transition"
                                  >
                                    {p.openInEditor}
                                  </Link>

                                  {folders.length > 0 && (
                                    <label className="block px-2 pt-1.5 pb-1 border-t border-slate-800 space-y-1 text-[11px] text-slate-400">
                                      <span>{p.moveToFolder}</span>
                                      <select
                                        value={activeFolderId}
                                        onChange={(e) => {
                                          void handleAssignFolder(
                                            project.id,
                                            e.target.value ? e.target.value : null
                                          );
                                          setOpenMenuProjectId(null);
                                        }}
                                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
                                      >
                                        <option value="">{p.noFolder}</option>
                                        {folders.map((f) => (
                                          <option key={f.id} value={f.id}>
                                            {f.name} (
                                            {f.scope === 'team'
                                              ? p.folderScopeTeam
                                              : p.folderScopePrivate}
                                            )
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Create Project Sheet (Name ONLY) */}
      {showCreateSheet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          data-testid="projects-create-sheet"
        >
          <form
            dir={isAr ? 'rtl' : 'ltr'}
            onSubmit={handleCreateProject}
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-white">{p.createTitle}</h2>
              <button
                type="button"
                aria-label={String(p.createCancel || '')}
                onClick={() => {
                  setShowCreateSheet(false);
                  setCreateError(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block space-y-1.5 text-xs text-slate-300">
              <span>{p.createNameLabel}</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                data-testid="projects-create-name-input"
                placeholder={String(p.createNamePlaceholder || '')}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                autoFocus
              />
            </label>
            {createError && <p className="text-xs text-rose-300">{createError}</p>}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowCreateSheet(false);
                  setCreateError(null);
                }}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                {p.createCancel}
              </button>
              <button
                type="submit"
                disabled={creating}
                data-testid="projects-create-submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-45"
              >
                {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{p.createSubmit}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upgrade Path Sheet (ONLY opens when clicking New Project at cap) */}
      {showUpgradeSheet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          data-testid="projects-upgrade-sheet"
        >
          <div
            dir={isAr ? 'rtl' : 'ltr'}
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-bold text-white leading-snug">
                {p.upgradeSheetTitle}
              </h2>
              <button
                type="button"
                aria-label={String(p.upgradeSheetClose || '')}
                onClick={() => setShowUpgradeSheet(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed break-words">
              {capInfo.nextPlanCap === null
                ? formatToolsText(p.upgradeSheetBodyUnlimited, {
                    cap: capInfo.currentCap ?? 0,
                    plan: currentPlanLabel,
                    nextPlan: nextPlanLabel,
                    price: formattedUpgradePrice,
                  })
                : formatToolsText(p.upgradeSheetBody, {
                    cap: capInfo.currentCap ?? 0,
                    plan: currentPlanLabel,
                    nextPlan: nextPlanLabel,
                    nextCap: capInfo.nextPlanCap,
                    price: formattedUpgradePrice,
                  })}
            </p>

            <div className="flex flex-col gap-2 pt-2">
              {capInfo.nextPlanId && (
                <Link
                  href={`/${locale}/pricing?plan=${encodeURIComponent(capInfo.nextPlanId)}`}
                  data-testid="projects-upgrade-sheet-cta"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 transition"
                >
                  <span>{formatToolsText(p.upgradeSheetCta, { nextPlan: nextPlanLabel })}</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                </Link>
              )}
              <Link
                href={`/${locale}/tools`}
                className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-xs font-medium text-slate-200 hover:border-slate-500 transition"
              >
                {p.upgradeSheetUseTools}
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
