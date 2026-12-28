"use client";

import { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  DollarSign,
  FilePlus,
  FileText,
  Film,
  Folder,
  HelpCircle,
  Home,
  LayoutTemplate,
  LogOut,
  Mail,
  Search,
  Settings,
  Sparkles,
  Users,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname } from "next/navigation";
import { Translations, AuthUser } from "./types";
import { useLanguage } from "@/contexts/LanguageContext";
import { GlobalToolsRail } from "@/components/tools/GlobalToolsRail";
import {
  getVideoStudioHref,
  getVideoStudioLabel,
  isVoiceLedDemoSurfaceEnabled,
} from "@/lib/voice-led-demo/feature-flag";

function YouTubeNavIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
    </svg>
  );
}

interface SidebarItemProps {
  icon: React.ComponentType<{ className?: string }>;
  label: ReactNode;
  active?: boolean;
  badge?: ReactNode;
  onClick?: () => void;
  href?: string;
}

function SidebarItem({
  icon: Icon,
  label,
  active,
  badge,
  onClick,
  href,
}: SidebarItemProps) {
  const baseClasses = `w-full flex items-center justify-between px-3 py-2 rounded-lg transition-all duration-200 group text-sm font-medium ${active ? "bg-[#1E293B] text-[#00A6FB]" : "text-slate-400 hover:bg-[#1E293B] hover:text-slate-200"}`;

  // NOTE: retained from the original implementation - `t`/`locale` are not
  // currently used by this component, but the hook call is preserved to
  // avoid any change in re-render behavior.
  const { t, locale } = useLanguage();

  if (href) {
    return (
      <Link href={href} className={baseClasses}>
        <div className="flex items-center gap-3">
          <Icon
            className={`w-4 h-4 ${active ? "text-[#00A6FB]" : "text-slate-400 group-hover:text-slate-200"}`}
          />
          <span>{label}</span>
        </div>
        {badge && (
          <span className="text-[10px] bg-[#00A6FB]/20 text-[#00A6FB] px-1.5 py-0.5 rounded font-bold">
            {badge}
          </span>
        )}
      </Link>
    );
  }

  return (
    <button onClick={onClick} className={baseClasses}>
      <div className="flex items-center gap-3">
        <Icon
          className={`w-4 h-4 ${active ? "text-[#00A6FB]" : "text-slate-400 group-hover:text-slate-200"}`}
        />
        <span>{label}</span>
      </div>
      {badge && (
        <span className="text-[10px] bg-[#00A6FB]/20 text-[#00A6FB] px-1.5 py-0.5 rounded font-bold">
          {badge}
        </span>
      )}
    </button>
  );
}

export function ProjectsSidebar({
  t,
  user,
  isMobileMenuOpen,
  onCloseMobileMenu,
  onLogout,
}: {
  t: Translations;
  user: AuthUser;
  isMobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
  onLogout: () => void;
}) {
  const pathname = usePathname();
  const { locale } = useLanguage();
  const isYouTubeActive = pathname?.includes('/youtube');
  const isVideoStudioActive = pathname?.includes('/demo');
  const isProjectsActive = (pathname === '/projects' || pathname === '/ar/projects' || pathname === '/en/projects') && !isYouTubeActive;
  const isSettingsActive = pathname?.includes('/settings');
  const isPricingActive = pathname?.includes('/pricing');
  const isDocsActive = pathname?.includes('/docs');
  const videoStudioEnabled = isVoiceLedDemoSurfaceEnabled();

  return (
    <>
      {/* Mobile Overlay */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCloseMobileMenu}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* Sidebar Component */}
      <aside
        className={`fixed inset-y-0 ${locale === "ar" ? "right-0 border-l" : "left-0 border-r"} z-50 w-64 border-[#1E293B] bg-[#0B0F17] lg:bg-transparent transform transition-transform duration-300 lg:translate-x-0 lg:sticky lg:top-0 lg:flex flex-col h-screen overflow-y-auto custom-scrollbar ${
          isMobileMenuOpen
            ? "translate-x-0"
            : locale === "ar"
              ? "translate-x-full"
              : "-translate-x-full"
        }`}
      >
        {/* User Workspace Selector */}
        <div className="p-3 mb-4 border-b border-[#1E293B]">
          <Link
            href="/"
            className="flex w-full items-center p-2 gap-3 rounded-lg hover:bg-[#1E293B] transition-colors"
          >
            <Image
              src="/logo-full.png"
              alt="Logo"
              width={200}
              height={200}
              className="h-14 w-auto object-contain"
            />
            <span className="px-2 py-0.5 rounded shadow-sm bg-yellow-500/10 text-yellow-500 text-[10px] font-bold border border-yellow-500/20 uppercase tracking-widest mt-0.5 ms-auto me-2">
              Beta
            </span>
          </Link>
        </div>
        {/* Banner */}
        <div className="px-4 py-2 shrink-0">
          <Link
            href="/pricing"
            className="block relative overflow-hidden rounded-xl transition-transform hover:scale-[1.02] active:scale-95"
          >
            <img
              src="/assets/banner_bg.png"
              alt="Upgrade to Pro"
              className="w-full h-auto object-cover rounded-xl shadow-lg"
            />
          </Link>
        </div>
        {/* Main Nav */}
        <nav className="px-3 space-y-1">
          <SidebarItem
            icon={Home}
            label={t.projects.home}
            href="/projects"
            active={isProjectsActive}
          />
          {videoStudioEnabled && (
            <SidebarItem
              icon={Film}
              label={getVideoStudioLabel(locale)}
              href={getVideoStudioHref(locale)}
              active={isVideoStudioActive}
            />
          )}
          <SidebarItem
            icon={LayoutTemplate}
            label={locale === "ar" ? "قوالبي الشخصية" : "Personal Templates"}
            href="/projects?tab=templates"
            badge={locale === "ar" ? "جديد" : "New"}
          />
          <SidebarItem
            icon={YouTubeNavIcon}
            label={locale === "ar" ? "قناة YouTube" : "YouTube Channel"}
            href="/youtube"
            active={isYouTubeActive}
          />
          <SidebarItem
            icon={Search}
            label={t.projects.search}
            badge={t.projects.Soon}
          />
          <SidebarItem
            icon={Settings}
            label={t.projects.settings}
            href="/settings"
            active={isSettingsActive}
          />
          <SidebarItem
            icon={DollarSign}
            label={t.projects.pricing}
            href="/pricing"
            active={isPricingActive}
          />
          <SidebarItem
            icon={FileText}
            label={t.projects.docs}
            href="/docs"
            active={isDocsActive}
          />

          <GlobalToolsRail
            locale={locale === "en" ? "en" : "ar"}
            embedded
          />

          <div className="pt-6 pb-2">
            <p className="px-3 text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
              {t.projects.teamFolders}
            </p>
            <SidebarItem
              icon={FilePlus}
              label={t.projects.newFolder}
              badge={t.projects.Soon}
            />
          </div>

          <div className="pt-4 pb-2">
            <p className="px-3 text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
              {t.projects.privateFolders}
            </p>
            <p className="px-3 text-[10px] text-slate-600 mb-2">
              {t.projects.privateDesc}
            </p>
            <SidebarItem
              icon={Folder}
              label={t.projects.myProjects}
              href="/projects"
            />
          </div>
        </nav>
        {/* Footer Nav */}
        <div className="p-3 border-t border-[#1E293B] shrink-0">
          <SidebarItem
            icon={Users}
            label={t.projects.sharedWithMe}
            badge={t.projects.Soon}
          />
          <SidebarItem
            icon={HelpCircle}
            label={t.projects.help}
            badge={t.projects.Soon}
          />
          <SidebarItem
            icon={Mail}
            label={t.projects.contactUs}
            href="/contact"
          />
          <SidebarItem
            icon={LogOut}
            label={t.projects.logout}
            onClick={onLogout}
          />
          <Link
            href="/settings"
            className="mt-2 flex items-center gap-2 p-1.5 rounded-lg hover:bg-[#1E293B] transition-colors cursor-pointer"
          >
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt="Avatar"
                className="w-7 h-7 rounded-md object-cover"
              />
            ) : (
              <div className="w-7 h-7 rounded-md bg-teal-500 text-white flex items-center justify-center font-bold text-xs">
                {user?.displayName?.[0]?.toUpperCase() || "U"}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium truncate text-slate-200">
                {user?.displayName}
              </p>
              <p className="text-[9px] text-blue-400 font-bold truncate">
                {user?.email}
              </p>
            </div>
          </Link>
        </div>
      </aside>
    </>
  );
}
