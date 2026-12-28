'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Captions,
  Cloud,
  Film,
  Folder,
  FolderOpen,
  Home,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Mic,
  Music,
  PenLine,
  Sparkles,
  Subtitles,
  Wand2,
} from 'lucide-react';
import { TOOLS_REGISTRY, buildToolHref } from '@/lib/tools/registry';
import type { ToolRegistryEntry } from '@/lib/tools/types';
import type { AuthUser, UsageStats } from '../types';

const SIDEBAR_AI_TOOL_IDS = [
  'script-writer',
  'tts-voiceover',
  'stt-transcript',
  'ai-image',
  'motion-scenes',
  'auto-captions',
  'stock-sfx',
] as const;

function renderToolIcon(iconName: ToolRegistryEntry['iconName'], className = 'w-4 h-4 shrink-0') {
  switch (iconName) {
    case 'pen':
      return <PenLine className={className} />;
    case 'mic':
      return <Mic className={className} />;
    case 'captions':
      return <Subtitles className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'sparkles':
      return <Captions className={className} />;
    case 'music':
      return <Music className={className} />;
    case 'film':
      return <Film className={className} />;
    case 'wand':
      return <Wand2 className={className} />;
    default:
      return <Sparkles className={className} />;
  }
}

function YouTubeIcon({ className = 'w-4 h-4 shrink-0' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

export interface StorageUsageCardProps {
  locale: 'ar' | 'en';
  projectsCount: number;
  maxProjects: number | null;
  usageStats: UsageStats;
}

export const StorageUsageCard: React.FC<StorageUsageCardProps> = ({
  locale,
  projectsCount,
  maxProjects,
  usageStats,
}) => {
  const isAr = locale === 'ar';
  const hasCap = maxProjects !== null && maxProjects > 0;
  const pct = hasCap
    ? Math.min(100, Math.round((projectsCount / maxProjects) * 100))
    : Math.min(100, projectsCount * 10);

  return (
    <div
      data-testid="dashboard-storage-card"
      className="rounded-2xl border border-sky-400/15 bg-[#0A1A30]/80 p-3.5 space-y-2"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-2 font-semibold text-slate-200">
          <Cloud className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{isAr ? 'المساحة والمشاريع' : 'Workspace'}</span>
        </span>
        <span className="font-mono text-[11px] text-slate-300 tabular-nums">
          {hasCap ? `${projectsCount} / ${maxProjects}` : `${projectsCount}`}
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#22D3EE] transition-all duration-300"
          style={{ width: `${Math.max(projectsCount > 0 ? 6 : 0, pct)}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-[10px] text-slate-400">
        <span>
          {isAr
            ? `${usageStats.charsUsed.toLocaleString('en-US')} حرف مستخدم`
            : `${usageStats.charsUsed.toLocaleString('en-US')} chars used`}
        </span>
        <span>{hasCap ? `${pct}%` : isAr ? 'غير محدود' : 'Unlimited'}</span>
      </div>
    </div>
  );
};

export interface DashboardSidebarProps {
  locale: 'ar' | 'en';
  user: AuthUser;
  projectsCount: number;
  maxProjects: number | null;
  usageStats: UsageStats;
  activeMainTab: 'projects' | 'templates';
  activeToolId?: string;
  onSelectProjectsTab: () => void;
  onSelectTemplatesTab: () => void;
  onOpenAIDirector: () => void;
  isMobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
}

export const DashboardSidebar: React.FC<DashboardSidebarProps> = ({
  locale,
  projectsCount,
  maxProjects,
  usageStats,
  activeMainTab,
  activeToolId,
  onSelectProjectsTab,
  onSelectTemplatesTab,
  onOpenAIDirector,
  isMobileMenuOpen,
  onCloseMobileMenu,
}) => {
  const isAr = locale === 'ar';
  const pathname = usePathname();
  const isDashboardHome =
    !activeToolId &&
    (pathname === '/projects' || pathname === '/ar/projects' || pathname === '/en/projects') &&
    activeMainTab === 'projects';
  const isTemplatesActive = activeMainTab === 'templates';
  const isYouTubeActive = pathname?.includes('/youtube');
  const isVideoStudioActive = pathname?.includes('/demo') || pathname?.includes('/tools/video-studio');
  const isAssetsHubActive = pathname === `/${locale}/tools` || pathname === '/tools';

  const toolItems = SIDEBAR_AI_TOOL_IDS.map((id) =>
    TOOLS_REGISTRY.find((t) => t.id === id)
  ).filter((t): t is ToolRegistryEntry => Boolean(t));

  const navItemClass = (active: boolean) =>
    `w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all duration-200 ${
      active
        ? 'bg-gradient-to-r from-[#0E5EA3]/90 to-[#0B2D52]/85 text-white border border-sky-400/35 shadow-[0_0_20px_rgba(14,165,233,0.2)]'
        : 'text-slate-300/85 hover:text-white hover:bg-[#0D213B]/80 border border-transparent'
    }`;

  return (
    <>
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCloseMobileMenu}
            className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm lg:hidden"
          />
        )}
      </AnimatePresence>

      <aside
        data-testid="dashboard-sidebar"
        dir={isAr ? 'rtl' : 'ltr'}
        className={`fixed inset-y-0 ${
          isAr ? 'right-0 border-l' : 'left-0 border-r'
        } z-50 w-[248px] shrink-0 border-sky-400/15 bg-[#061224] lg:bg-[#061224]/90 backdrop-blur-xl flex flex-col h-screen transition-transform duration-300 lg:sticky lg:top-0 lg:translate-x-0 ${
          isMobileMenuOpen
            ? 'translate-x-0'
            : isAr
              ? 'translate-x-full'
              : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-4 border-b border-sky-400/10 shrink-0">
          <Link
            href={`/${locale}/projects`}
            className="flex items-center gap-2.5 min-w-0"
          >
            <Image
              src="/logo-full.png"
              alt="Muejam Studio"
              width={40}
              height={40}
              className="h-7 w-7 object-contain shrink-0"
              priority
            />
            <span className="text-[15px] font-bold text-white tracking-tight truncate">
              {isAr ? 'معجم ستوديو' : 'Muejam Studio'}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/35 text-[10px] font-bold tracking-wider text-sky-300 uppercase shrink-0">
              {isAr ? 'تجريبي' : 'BETA'}
            </span>
          </Link>
        </div>

        {/* Scrollable Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1 custom-scrollbar">
          <button
            type="button"
            onClick={() => {
              onSelectProjectsTab();
              onCloseMobileMenu();
            }}
            className={navItemClass(isDashboardHome)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Home className={`w-4 h-4 shrink-0 ${isDashboardHome ? 'text-cyan-300' : 'text-slate-400'}`} />
              <span className="truncate">{isAr ? 'الرئيسية' : 'Home'}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectProjectsTab();
              onCloseMobileMenu();
              document.getElementById('recent-projects-section')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className={navItemClass(false)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Folder className="w-4 h-4 shrink-0 text-slate-400" />
              <span className="truncate">{isAr ? 'المشاريع' : 'Projects'}</span>
            </span>
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#0EA5E9] text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
              {projectsCount}
            </span>
          </button>

          <Link
            href={`/${locale}/demo`}
            onClick={onCloseMobileMenu}
            className={navItemClass(isVideoStudioActive)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Film className="w-4 h-4 shrink-0 text-slate-400" />
              <span className="truncate">{isAr ? 'استوديو الفيديو' : 'Video Studio'}</span>
            </span>
          </Link>

          <button
            type="button"
            onClick={() => {
              onOpenAIDirector();
              onCloseMobileMenu();
            }}
            className={navItemClass(false)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Wand2 className="w-4 h-4 shrink-0 text-cyan-400" />
              <span className="truncate">{isAr ? 'المخرج الذكي' : 'AI Director'}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] text-[10px] font-bold text-white shrink-0">
              {isAr ? 'جديد' : 'New'}
            </span>
          </button>

          <Link
            href={`/${locale}/tools`}
            onClick={onCloseMobileMenu}
            className={navItemClass(isAssetsHubActive)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <FolderOpen className={`w-4 h-4 shrink-0 ${isAssetsHubActive ? 'text-cyan-300' : 'text-slate-400'}`} />
              <span className="truncate">{isAr ? 'مكتبة الأصول والأدوات' : 'Assets & Tools Hub'}</span>
            </span>
          </Link>

          <button
            type="button"
            onClick={() => {
              onSelectTemplatesTab();
              onCloseMobileMenu();
            }}
            className={navItemClass(isTemplatesActive)}
          >
            <span className="flex items-center gap-3 min-w-0">
              <LayoutTemplate className={`w-4 h-4 shrink-0 ${isTemplatesActive ? 'text-cyan-300' : 'text-slate-400'}`} />
              <span className="truncate">{isAr ? 'القوالب' : 'Templates'}</span>
            </span>
          </button>

          <Link
            href={`/${locale}/youtube`}
            onClick={onCloseMobileMenu}
            className={navItemClass(Boolean(isYouTubeActive))}
          >
            <span className="flex items-center gap-3 min-w-0">
              <YouTubeIcon className="w-4 h-4 shrink-0 text-slate-400" />
              <span className="truncate">{isAr ? 'قناة يوتيوب' : 'YouTube Channel'}</span>
            </span>
          </Link>

          {/* AI Tools Section — driven strictly by TOOLS_REGISTRY */}
          <div className="pt-5 pb-1.5 px-3 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400/80">
              {isAr ? 'أدوات الذكاء الاصطناعي' : 'AI TOOLS'}
            </span>
          </div>

          <div className="space-y-0.5" data-testid="global-tools-rail" data-embedded="true">
            {toolItems.map((tool) => {
              const label = isAr ? tool.labelAr : tool.labelEn;
              const isActive = activeToolId === tool.id;
              return (
                <Link
                  key={tool.id}
                  href={buildToolHref({ locale, toolId: tool.id })}
                  onClick={onCloseMobileMenu}
                  data-testid={`tools-rail-item-${tool.id}`}
                  title={label}
                  className={navItemClass(isActive)}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {renderToolIcon(
                      tool.iconName,
                      `w-4 h-4 shrink-0 ${isActive ? 'text-cyan-300' : 'text-slate-400'}`
                    )}
                    <span className="truncate">{label}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Bottom Storage Card */}
        <div className="p-3 border-t border-sky-400/10 shrink-0">
          <StorageUsageCard
            locale={locale}
            projectsCount={projectsCount}
            maxProjects={maxProjects}
            usageStats={usageStats}
          />
        </div>
      </aside>
    </>
  );
};
