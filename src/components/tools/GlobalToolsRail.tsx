'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Captions,
  Coins,
  Film,
  FolderOpen,
  Home,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Mic,
  Music,
  PenLine,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { TOOLS_REGISTRY, buildToolHref } from '@/lib/tools/registry';
import type { ToolRegistryEntry } from '@/lib/tools/types';

function renderToolIcon(iconName: ToolRegistryEntry['iconName'], className = 'w-4 h-4 shrink-0') {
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
    default:
      return <Sparkles className={className} />;
  }
}

export interface GlobalToolsRailProps {
  locale: 'ar' | 'en';
  activeNav?: 'home' | 'projects' | 'tool';
  activeToolId?: string;
  currentProjectId?: string | null;
  compact?: boolean;
  /** Renders only the registry-driven tools links + credits strip inside an existing sidebar shell (e.g. ProjectsSidebar). */
  embedded?: boolean;
}

/**
 * Global shell rail rendered inside ProjectsSidebar (authenticated pages) and on
 * standalone /{locale}/tools/* pages — never inside StudioLayout.
 * Driven strictly by TOOLS_REGISTRY; links only navigate to /{locale}/tools/[toolId].
 */
export const GlobalToolsRail: React.FC<GlobalToolsRailProps> = ({
  locale,
  activeNav,
  activeToolId,
  currentProjectId,
  compact = false,
  embedded = false,
}) => {
  const isAr = locale === 'ar';
  const { t } = useLanguage();
  const rail = t?.toolsShell?.rail || {};

  const [balance, setBalance] = useState<number | null>(null);
  const [storageBackend, setStorageBackend] = useState<string>('');
  const [devLedger, setDevLedger] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/tools/ledger')
      .then(async (r) => {
        const data = await r.json().catch(() => null);
        if (!active) return;
        if (r.status === 503 || data?.code === 'WALLET_UNAVAILABLE') {
          setBalance(null);
          setStorageBackend('');
          setDevLedger(false);
          setWalletError(String(rail.walletUnavailable || ''));
          return;
        }
        if (r.ok && data?.ok) {
          setBalance(typeof data.balance === 'number' ? data.balance : null);
          setStorageBackend(String(data.storageBackend || ''));
          setDevLedger(data.devLedger === true || data.storageBackend === 'dev_ledger');
          setWalletError(null);
        }
      })
      .catch(() => {
        if (active) setWalletError(String(rail.walletUnavailable || ''));
      });
    return () => {
      active = false;
    };
  }, [activeToolId, rail.walletUnavailable]);

  const homeHref = currentProjectId
    ? `/${locale}/tools?projectId=${encodeURIComponent(currentProjectId)}`
    : `/${locale}/tools`;

  if (embedded) {
    return (
      <div
        data-testid="global-tools-rail"
        data-embedded="true"
        className="pt-4 pb-2 space-y-1.5"
      >
        {devLedger && (
          <div
            data-testid="dev-ledger-rail-banner"
            title={String(rail.devLedger || '')}
            className="mx-1 rounded-lg border border-amber-400 bg-amber-500/20 px-2 py-1 text-[10px] font-bold text-amber-200 text-center break-words"
          >
            {rail.devLedger}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-3 pb-1">
          <Link
            href={homeHref}
            title={String(rail.aiTools || '')}
            className="text-xs font-bold text-slate-500 uppercase tracking-wider hover:text-slate-300 transition truncate"
          >
            {rail.aiTools}
          </Link>
          <span
            data-testid="global-tools-account-credits"
            title={walletError || String(rail.accountCreditsHint || '')}
            className={`text-[10px] font-mono shrink-0 ${
              walletError ? 'text-rose-400' : 'text-amber-400'
            }`}
          >
            {walletError
              ? walletError
              : balance !== null
                ? `${balance.toLocaleString('en-US')} ${rail.creditsUnit || ''}`
                : ''}
          </span>
        </div>

        <div className="space-y-0.5">
          {TOOLS_REGISTRY.map((tool) => {
            const isActive = activeToolId === tool.id;
            const label = isAr ? tool.labelAr : tool.labelEn;
            const href = buildToolHref({
              locale,
              toolId: tool.id,
              projectId: currentProjectId,
            });
            return (
              <Link
                key={tool.id}
                href={href}
                data-testid={`tools-rail-item-${tool.id}`}
                title={label}
                className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg transition-all duration-200 group text-sm font-medium ${
                  isActive
                    ? 'bg-[#1E293B] text-[#00A6FB]'
                    : 'text-slate-400 hover:bg-[#1E293B] hover:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  {renderToolIcon(
                    tool.iconName,
                    `w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#00A6FB]' : 'text-slate-400 group-hover:text-slate-200'
                    }`
                  )}
                  <span className="truncate">{label}</span>
                </span>
                {tool.jobContract === 'legacy' && (
                  <span
                    title={String(rail.legacyShort || '')}
                    className="text-[9px] bg-amber-500/15 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-semibold shrink-0"
                  >
                    {rail.legacyShort}
                  </span>
                )}
                {tool.status === 'soon' && (
                  <span
                    title={String(rail.soon || '')}
                    className="text-[10px] bg-[#00A6FB]/20 text-[#00A6FB] px-1.5 py-0.5 rounded font-bold shrink-0"
                  >
                    {rail.soon}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <aside
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid="global-tools-rail"
      className={`shrink-0 border-e border-slate-800 bg-[#0A0F1A] text-slate-200 flex flex-col ${
        compact ? 'w-14 items-center py-3' : 'w-64 p-3'
      }`}
    >
      {/* Clean Brand Header (no overlapping BETA badge) */}
      {!compact && (
        <Link
          href={homeHref}
          title={String(rail.brandName || '')}
          className="mb-3 px-2 py-1 text-sm font-bold text-white truncate block hover:text-cyan-300 transition"
        >
          {rail.brandName}
        </Link>
      )}

      {/* Loud Dev Ledger Banner (impossible in production) */}
      {devLedger && !compact && (
        <div
          data-testid="dev-ledger-rail-banner"
          title={String(rail.devLedger || '')}
          className="mb-2 rounded-lg border-2 border-amber-400 bg-amber-500/20 px-2.5 py-1.5 text-[10px] font-bold tracking-wide text-amber-200 text-center break-words"
        >
          {rail.devLedger}
        </div>
      )}

      {/* Account Credits Balance (lives on the account, never per-project) */}
      <Link
        href={homeHref}
        data-testid="global-tools-account-credits"
        title={String(rail.accountCreditsHint || '')}
        className={`flex items-center gap-2 rounded-lg border transition ${
          walletError
            ? 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/20'
            : devLedger
              ? 'border-amber-400 bg-amber-500/20 text-amber-100 hover:bg-amber-500/25'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15'
        } ${compact ? 'justify-center p-2 mb-3' : 'px-3 py-2 mb-3'}`}
      >
        <Coins className={`w-4 h-4 shrink-0 ${walletError ? 'text-rose-400' : 'text-amber-400'}`} />
        {!compact && (
          <div className="min-w-0 flex-1">
            <div
              title={String(rail.accountCredits || '')}
              className={`text-[10px] truncate ${walletError ? 'text-rose-300/90' : 'text-amber-300/80'}`}
            >
              {rail.accountCredits}
            </div>
            <div
              title={
                walletError ||
                (balance !== null
                  ? `${balance.toLocaleString('en-US')} ${rail.creditsUnit || ''}`
                  : undefined)
              }
              className="text-xs font-bold font-mono text-white truncate"
            >
              {walletError
                ? walletError
                : balance !== null
                  ? `${balance.toLocaleString('en-US')} ${rail.creditsUnit || ''}${
                      storageBackend === 'dev_ledger' ? ` [${rail.devTag || ''}]` : ''
                    }`
                  : '—'}
            </div>
          </div>
        )}
      </Link>

      {/* Primary Shell Navigation: Home + Projects */}
      <div className={`space-y-1 mb-3 ${compact ? 'w-full px-1.5' : ''}`}>
        <Link
          href={homeHref}
          data-testid="tools-rail-home"
          title={String(rail.home || '')}
          className={`flex items-center rounded-lg text-xs transition ${
            compact ? 'justify-center p-2' : 'gap-2.5 px-2.5 py-2'
          } ${
            activeNav === 'home'
              ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
              : 'text-slate-300 border border-transparent hover:bg-slate-800/70 hover:text-white'
          }`}
        >
          <Home className="w-4 h-4 shrink-0" />
          {!compact && <span className="truncate font-medium">{rail.home}</span>}
        </Link>
        <Link
          href={`/${locale}/projects`}
          data-testid="tools-rail-projects"
          title={String(rail.projects || '')}
          className={`flex items-center rounded-lg text-xs transition ${
            compact ? 'justify-center p-2' : 'gap-2.5 px-2.5 py-2'
          } ${
            activeNav === 'projects'
              ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
              : 'text-slate-300 border border-transparent hover:bg-slate-800/70 hover:text-white'
          }`}
        >
          <FolderOpen className="w-4 h-4 shrink-0" />
          {!compact && <span className="truncate font-medium">{rail.projects}</span>}
        </Link>
      </div>

      {/* Active Project Context Pill (only when inside a project) */}
      {currentProjectId && !compact && (
        <Link
          href={`/${locale}/projects/${currentProjectId}`}
          data-testid="global-tools-project-context"
          title={`${rail.projectContext || ''} ${currentProjectId}`}
          className="mb-3 flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200 hover:bg-cyan-500/15 transition"
        >
          <FolderOpen className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
          <span className="truncate">
            {rail.projectContext} {currentProjectId.slice(0, 8)}
          </span>
        </Link>
      )}

      {/* Registry-driven tool list */}
      <nav className={`flex-1 space-y-1 overflow-y-auto ${compact ? 'w-full px-1.5' : ''}`}>
        {!compact && (
          <div
            title={String(rail.aiTools || '')}
            className="px-2 pb-1 text-[10px] font-semibold tracking-wider text-slate-500 truncate"
          >
            {rail.aiTools}
          </div>
        )}
        {TOOLS_REGISTRY.map((tool) => {
          const isActive = activeToolId === tool.id;
          const label = isAr ? tool.labelAr : tool.labelEn;
          const href = buildToolHref({
            locale,
            toolId: tool.id,
            projectId: currentProjectId,
          });
          return (
            <Link
              key={tool.id}
              href={href}
              data-testid={`tools-rail-item-${tool.id}`}
              title={label}
              className={`flex items-center rounded-lg text-xs transition ${
                compact ? 'justify-center p-2' : 'justify-between gap-2 px-2.5 py-2'
              } ${
                isActive
                  ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-300 border border-transparent hover:bg-slate-800/70 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {renderToolIcon(tool.iconName)}
                {!compact && (
                  <span title={label} className="truncate font-medium">
                    {label}
                  </span>
                )}
              </span>
              {!compact && tool.jobContract === 'legacy' && (
                <span
                  title={String(rail.legacyShort || '')}
                  className="rounded bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 shrink-0"
                >
                  {rail.legacyShort}
                </span>
              )}
              {!compact && tool.status === 'soon' && (
                <span
                  title={String(rail.soon || '')}
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-slate-400 shrink-0"
                >
                  {rail.soon}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
};
