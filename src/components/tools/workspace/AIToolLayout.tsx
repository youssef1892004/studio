'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { getProjectsByUserId, getUserUsage } from '@/lib/graphql';
import { resolveProjectPlanCap } from '@/lib/tools/project-caps';
import { DashboardSidebar } from '@/components/projects/v2/DashboardSidebar';
import { DashboardHeader } from '@/components/projects/v2/DashboardHeader';
import type { UsageStats } from '@/components/projects/types';

export interface AIToolLayoutProps {
  locale: 'ar' | 'en';
  activeToolId: string;
  children: React.ReactNode;
  contextPanel?: React.ReactNode;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  devLedgerBanner?: React.ReactNode;
  topNotice?: React.ReactNode;
}

/**
 * Shared 3-column AI Tools workspace layout reusing DashboardSidebar + DashboardHeader
 * with proper RTL/LTR direction on the outer flex container.
 */
export const AIToolLayout: React.FC<AIToolLayoutProps> = ({
  locale,
  activeToolId,
  children,
  contextPanel,
  searchQuery,
  onSearchChange,
  devLedgerBanner,
  topNotice,
}) => {
  const isAr = locale === 'ar';
  const auth = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState('');
  const [projectsCount, setProjectsCount] = useState(0);
  const [usageStats, setUsageStats] = useState<UsageStats>({
    charsUsed: 0,
    projectsCount: 0,
  });

  useEffect(() => {
    const uid = auth?.user?.id;
    const tok = auth?.token;
    if (!uid || !tok) return;
    let active = true;
    getProjectsByUserId(uid, tok)
      .then((rows) => {
        if (active && Array.isArray(rows)) setProjectsCount(rows.length);
      })
      .catch(() => {});
    getUserUsage(uid, tok)
      .then((stats) => {
        if (active && stats) setUsageStats(stats);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [auth?.user?.id, auth?.token]);

  const capInfo = useMemo(
    () => resolveProjectPlanCap(auth?.subscription?.plan?.name),
    [auth?.subscription?.plan?.name]
  );

  const switchLanguage = () => {
    const nextLocale = isAr ? 'en' : 'ar';
    const segments = (pathname || '').split('/');
    if (segments[1] === 'ar' || segments[1] === 'en') {
      segments[1] = nextLocale;
      router.push(segments.join('/'));
      router.refresh();
    } else {
      router.push(`/${nextLocale}${pathname}`);
      router.refresh();
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid="ai-tool-layout"
      className="min-h-screen w-full overflow-x-hidden bg-gradient-to-br from-[#040B16] via-[#061224] to-[#040C1A] text-slate-100 flex font-sans"
    >
      <DashboardSidebar
        locale={locale}
        user={auth?.user || null}
        projectsCount={projectsCount}
        maxProjects={capInfo.currentCap}
        usageStats={usageStats}
        activeMainTab="projects"
        activeToolId={activeToolId}
        onSelectProjectsTab={() => router.push(`/${locale}/projects`)}
        onSelectTemplatesTab={() => router.push(`/${locale}/projects?tab=templates`)}
        onOpenAIDirector={() => router.push(`/${locale}/projects?action=create`)}
        isMobileMenuOpen={isMobileMenuOpen}
        onCloseMobileMenu={() => setIsMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <DashboardHeader
          locale={locale}
          user={auth?.user || null}
          searchQuery={searchQuery ?? localSearch}
          onSearchChange={onSearchChange ?? setLocalSearch}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onSwitchLanguage={switchLanguage}
          onLogout={() => auth?.logout()}
        />

        {devLedgerBanner}
        {topNotice}

        <div className="flex-1 flex flex-col xl:flex-row gap-6 p-4 sm:p-6 min-w-0 max-w-[1600px] w-full mx-auto">
          <main className="flex-1 min-w-0 space-y-5">{children}</main>
          {contextPanel}
        </div>
      </div>
    </div>
  );
};
