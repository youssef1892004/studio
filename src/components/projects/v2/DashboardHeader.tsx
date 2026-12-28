'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  ChevronDown,
  Crown,
  Globe,
  HelpCircle,
  LogOut,
  Menu,
  Search,
  Settings,
} from 'lucide-react';
import type { AuthUser } from '../types';

export interface DashboardHeaderProps {
  locale: 'ar' | 'en';
  user: AuthUser;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenMobileMenu: () => void;
  onSwitchLanguage: () => void;
  onLogout: () => void;
}

export const DashboardHeader: React.FC<DashboardHeaderProps> = ({
  locale,
  user,
  searchQuery,
  onSearchChange,
  onOpenMobileMenu,
  onSwitchLanguage,
  onLogout,
}) => {
  const isAr = locale === 'ar';
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!profileOpen) return;
    const onClick = () => setProfileOpen(false);
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [profileOpen]);

  return (
    <header
      data-testid="dashboard-header"
      className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-sky-400/12 bg-[#061121]/85 backdrop-blur-xl px-4 sm:px-6 h-16 shrink-0"
    >
      {/* Mobile menu button + Global Search */}
      <div className="flex items-center gap-3 flex-1 min-w-0 max-w-xl">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label={isAr ? 'فتح القائمة' : 'Open menu'}
          className="lg:hidden p-2 rounded-xl border border-sky-400/15 bg-[#0A1A30]/80 text-slate-200 hover:bg-[#102642] shrink-0"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="relative flex-1 min-w-0">
          <Search
            className={`w-4 h-4 text-slate-400 pointer-events-none absolute top-1/2 -translate-y-1/2 ${
              isAr ? 'right-3.5' : 'left-3.5'
            }`}
          />
          <input
            ref={searchRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            data-testid="dashboard-global-search"
            placeholder={
              isAr
                ? 'ابحث في المشاريع والقوالب والأدوات...'
                : 'Search projects, templates, tools...'
            }
            className={`w-full rounded-xl border border-sky-400/15 bg-[#0A1A30]/80 ${
              isAr ? 'pr-10 pl-16' : 'pl-10 pr-16'
            } py-2 text-xs sm:text-sm text-white placeholder:text-slate-400/80 focus:border-cyan-400/60 focus:outline-none focus:ring-2 focus:ring-cyan-400/15 transition`}
          />
          <kbd
            className={`hidden sm:inline-flex items-center rounded-md border border-sky-400/20 bg-[#0D213B] px-1.5 py-0.5 text-[10px] font-mono text-slate-300 pointer-events-none absolute top-1/2 -translate-y-1/2 ${
              isAr ? 'left-2.5' : 'right-2.5'
            }`}
          >
            Ctrl K
          </kbd>
        </div>
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <Link
          href={`/${locale}/pricing`}
          data-testid="dashboard-header-upgrade"
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] px-3 sm:px-4 py-2 text-xs font-bold text-white shadow-[0_4px_18px_rgba(14,165,233,0.3)] transition whitespace-nowrap"
        >
          <Crown className="w-3.5 h-3.5 shrink-0" />
          <span>{isAr ? 'ترقية' : 'Upgrade'}</span>
        </Link>

        <button
          type="button"
          onClick={onSwitchLanguage}
          title={isAr ? 'English' : 'العربية'}
          className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-sky-400/15 bg-[#0A1A30]/80 hover:bg-[#102642] px-2.5 py-2 text-xs font-medium text-slate-200 transition"
        >
          <Globe className="w-3.5 h-3.5 text-cyan-400" />
          <span>{isAr ? 'EN' : 'AR'}</span>
        </button>

        <Link
          href={`/${locale}/settings`}
          title={isAr ? 'الإشعارات' : 'Notifications'}
          className="hidden md:inline-flex p-2 rounded-xl text-slate-300 hover:text-white hover:bg-[#0D213B] transition"
        >
          <Bell className="w-4 h-4" />
        </Link>

        <Link
          href={`/${locale}/docs`}
          title={isAr ? 'المساعدة' : 'Help'}
          className="hidden md:inline-flex p-2 rounded-xl text-slate-300 hover:text-white hover:bg-[#0D213B] transition"
        >
          <HelpCircle className="w-4 h-4" />
        </Link>

        <Link
          href={`/${locale}/settings`}
          title={isAr ? 'الإعدادات' : 'Settings'}
          className="hidden sm:inline-flex p-2 rounded-xl text-slate-300 hover:text-white hover:bg-[#0D213B] transition"
        >
          <Settings className="w-4 h-4" />
        </Link>

        {/* User Profile */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setProfileOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-full p-0.5 hover:bg-[#0D213B] transition"
          >
            {user?.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatarUrl}
                alt={user.displayName || 'User'}
                className="w-8 h-8 rounded-full object-cover border border-sky-400/35"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#0EA5E9] to-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center border border-sky-300/30">
                {user?.displayName?.[0]?.toUpperCase() || 'M'}
              </div>
            )}
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
          </button>

          {profileOpen && (
            <div
              dir={isAr ? 'rtl' : 'ltr'}
              className={`absolute top-11 z-40 w-52 rounded-xl border border-sky-400/20 bg-[#08172B] p-1.5 shadow-2xl space-y-1 ${
                isAr ? 'left-0' : 'right-0'
              }`}
            >
              <div className="px-3 py-2 border-b border-sky-400/10">
                <p className="text-xs font-bold text-white truncate">{user?.displayName}</p>
                <p className="text-[10px] text-slate-400 truncate">{user?.email}</p>
              </div>
              <Link
                href={`/${locale}/settings`}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-200 hover:bg-[#0E2440]"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{isAr ? 'الإعدادات' : 'Settings'}</span>
              </Link>
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-rose-300 hover:bg-rose-500/15"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isAr ? 'تسجيل الخروج' : 'Log out'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
