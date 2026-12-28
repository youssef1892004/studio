'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Captions,
  Crown,
  FileText,
  Image as ImageIcon,
  Layers,
  Mic,
  Rocket,
  Subtitles,
  Zap,
} from 'lucide-react';
import { TOOLS_REGISTRY, buildToolHref } from '@/lib/tools/registry';
import type { CreditWalletStatus } from '@/server/credits/credits.types';

const QUICK_TOOL_IDS = [
  'script-writer',
  'tts-voiceover',
  'stt-transcript',
  'ai-image',
  'motion-scenes',
  'auto-captions',
] as const;

function renderQuickToolIcon(toolId: string) {
  switch (toolId) {
    case 'script-writer':
      return <FileText className="w-5 h-5 text-cyan-300" />;
    case 'tts-voiceover':
      return <Mic className="w-5 h-5 text-sky-300" />;
    case 'stt-transcript':
      return <Subtitles className="w-5 h-5 text-cyan-300" />;
    case 'ai-image':
      return <ImageIcon className="w-5 h-5 text-sky-300" />;
    case 'motion-scenes':
      return <Layers className="w-5 h-5 text-cyan-300" />;
    case 'auto-captions':
    default:
      return <Captions className="w-5 h-5 text-sky-300" />;
  }
}

export interface RightInfoPanelProps {
  locale: 'ar' | 'en';
  planLabel: string;
  projectsCount: number;
  maxProjects: number | null;
  wallet: CreditWalletStatus | null;
  walletError: boolean;
}

export const AccountOverviewCard: React.FC<{
  locale: 'ar' | 'en';
  planLabel: string;
  projectsCount: number;
  maxProjects: number | null;
}> = ({ locale, planLabel, projectsCount, maxProjects }) => {
  const isAr = locale === 'ar';
  const remaining = maxProjects === null ? null : Math.max(0, maxProjects - projectsCount);

  return (
    <section
      data-testid="dashboard-plan-card"
      className="rounded-2xl border border-sky-400/15 bg-gradient-to-b from-[#0C1F38]/90 to-[#081528]/95 p-4 space-y-3 shadow-[0_10px_28px_rgba(2,8,20,0.4)]"
    >
      <div className="flex items-center gap-2">
        <Crown className="w-4 h-4 text-cyan-400 shrink-0" />
        <h3 className="text-sm font-bold text-white">{isAr ? 'خطتك الحالية' : 'Your Plan'}</h3>
      </div>

      <div className="text-xs flex flex-wrap items-center gap-1.5">
        <span className="text-slate-200 font-semibold">{planLabel}</span>
        <span className="text-slate-500">•</span>
        <span className={remaining === 0 ? 'text-amber-300 font-medium' : 'text-emerald-400 font-medium'}>
          {remaining === null
            ? isAr
              ? 'مشاريع غير محدودة'
              : 'Unlimited slots'
            : isAr
              ? `متاح ${remaining} مشروع`
              : `${remaining} slot${remaining === 1 ? '' : 's'} available`}
        </span>
      </div>

      <Link
        href={`/${locale}/pricing`}
        className="w-full inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] py-2.5 text-xs font-bold text-white shadow-[0_6px_20px_rgba(14,165,233,0.3)] transition"
      >
        {isAr ? 'ترقية الخطة' : 'Upgrade Plan'}
      </Link>
    </section>
  );
};

export const AICreditsCard: React.FC<{
  locale: 'ar' | 'en';
  wallet: CreditWalletStatus | null;
  walletError: boolean;
}> = ({ locale, wallet, walletError }) => {
  const isAr = locale === 'ar';
  const total = wallet?.wallet?.monthlyCredits ?? 0;
  const used = (wallet?.wallet?.usedCredits ?? 0) + (wallet?.wallet?.reservedCredits ?? 0);
  const pct =
    wallet?.unlimited
      ? 0
      : total > 0
        ? Math.min(100, Math.round((used / total) * 100))
        : 0;

  return (
    <section
      data-testid="dashboard-credits-card"
      className="rounded-2xl border border-sky-400/15 bg-gradient-to-b from-[#0C1F38]/90 to-[#081528]/95 p-4 space-y-2.5 shadow-[0_10px_28px_rgba(2,8,20,0.4)]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-bold text-white">
          <Zap className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{isAr ? 'رصيد الذكاء' : 'AI Credits'}</span>
        </span>
        <span className="text-xs font-mono text-slate-200 tabular-nums">
          {walletError
            ? isAr
              ? 'غير متاح'
              : 'Unavailable'
            : !wallet
              ? '—'
              : wallet.unlimited
                ? isAr
                  ? 'غير محدود'
                  : 'Unlimited'
                : `${used.toLocaleString('en-US')} / ${total.toLocaleString('en-US')}`}
        </span>
      </div>

      {!walletError && wallet && !wallet.unlimited && (
        <>
          <div className="text-end text-[11px] font-mono text-slate-400 tabular-nums">{pct}%</div>
          <div className="h-2 w-full rounded-full bg-[#061224] border border-sky-400/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#22D3EE] transition-all duration-300"
              style={{ width: `${Math.max(used > 0 ? 4 : 0, pct)}%` }}
            />
          </div>
        </>
      )}
    </section>
  );
};

export const QuickToolsPanel: React.FC<{ locale: 'ar' | 'en' }> = ({ locale }) => {
  const isAr = locale === 'ar';
  const items = QUICK_TOOL_IDS.map((id) => TOOLS_REGISTRY.find((t) => t.id === id)).filter(Boolean);

  return (
    <section
      data-testid="dashboard-quick-tools"
      className="rounded-2xl border border-sky-400/15 bg-gradient-to-b from-[#0C1F38]/90 to-[#081528]/95 p-4 space-y-3 shadow-[0_10px_28px_rgba(2,8,20,0.4)]"
    >
      <h3 className="text-sm font-bold text-white">{isAr ? 'أدوات سريعة' : 'Quick Tools'}</h3>
      <div className="grid grid-cols-3 gap-2">
        {items.map((tool) => {
          if (!tool) return null;
          const shortLabel = isAr ? tool.labelAr : tool.labelEn.replace(' (TTS)', '').replace(' (STT)', '').replace(' Generator', '');
          return (
            <Link
              key={tool.id}
              href={buildToolHref({ locale, toolId: tool.id })}
              title={isAr ? tool.labelAr : tool.labelEn}
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-sky-400/15 bg-[#08182E]/90 hover:bg-[#0E2646] hover:border-cyan-400/40 px-1.5 py-3 text-center transition"
            >
              {renderQuickToolIcon(tool.id)}
              <span className="text-[10px] font-medium text-slate-200 leading-tight line-clamp-2">
                {shortLabel}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
};

export const UpgradePromotionCard: React.FC<{ locale: 'ar' | 'en' }> = ({ locale }) => {
  const isAr = locale === 'ar';
  const DirArrow = isAr ? ArrowLeft : ArrowRight;

  return (
    <section
      data-testid="dashboard-upgrade-promo"
      className="rounded-2xl border border-sky-400/25 bg-gradient-to-br from-[#0F2F57] via-[#0B203C] to-[#08172B] p-5 space-y-3.5 shadow-[0_12px_32px_rgba(14,165,233,0.16)]"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0EA5E9]/30 to-[#22D3EE]/15 border border-cyan-300/30 shadow-[0_0_20px_rgba(34,211,238,0.2)]">
          <Rocket className="w-6 h-6 text-cyan-300" />
        </div>
        <h3 className="text-sm font-bold text-white leading-snug">
          {isAr ? 'افتح التجربة الكاملة للاستوديو' : 'Unlock the full studio experience'}
        </h3>
      </div>

      <p className="text-xs text-slate-300/90 leading-relaxed">
        {isAr
          ? 'احصل على رصيد أكبر، مشاريع أكثر، ومزايا الذكاء الاصطناعي المتقدمة.'
          : 'Get more credits, storage, and premium AI features.'}
      </p>

      <Link
        href={`/${locale}/pricing`}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] hover:from-[#38BDF8] hover:to-[#3B82F6] py-2.5 text-xs font-bold text-white shadow-[0_6px_20px_rgba(14,165,233,0.32)] transition"
      >
        <span>{isAr ? 'ترقية الآن' : 'Upgrade Now'}</span>
        <DirArrow className="w-3.5 h-3.5 shrink-0" />
      </Link>
    </section>
  );
};

export const RightInfoPanel: React.FC<RightInfoPanelProps> = ({
  locale,
  planLabel,
  projectsCount,
  maxProjects,
  wallet,
  walletError,
}) => {
  return (
    <aside
      data-testid="dashboard-right-panel"
      className="w-full xl:w-[260px] 2xl:w-[280px] shrink-0 space-y-4"
    >
      <AccountOverviewCard
        locale={locale}
        planLabel={planLabel}
        projectsCount={projectsCount}
        maxProjects={maxProjects}
      />
      <AICreditsCard locale={locale} wallet={wallet} walletError={walletError} />
      <QuickToolsPanel locale={locale} />
      <UpgradePromotionCard locale={locale} />
    </aside>
  );
};
