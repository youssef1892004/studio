'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { formatToolsText } from '@/lib/tools/i18n';
import { getToolById } from '@/lib/tools/registry';
import { AIToolLayout } from './workspace/AIToolLayout';
import { GenericToolWorkspace } from './workspace/GenericToolWorkspace';

const ToolPageLoading = () => (
  <div className="flex min-h-screen items-center justify-center bg-[#040B16] text-cyan-400">
    <Loader2 className="w-6 h-6 animate-spin" />
  </div>
);

/**
 * Lazy-load every tool workspace so heavy client-only dependencies
 * (e.g. mediabunny / WebCodecs inside VoiceLedDemoWorkspace) stay strictly isolated.
 */
const LazyVoiceLedDemoWorkspace = dynamic(
  () => import('@/components/demo/VoiceLedDemoWorkspace').then((m) => m.VoiceLedDemoWorkspace),
  { ssr: false, loading: ToolPageLoading }
);

const LazyScriptWriterToolPage = dynamic(
  () => import('./ScriptWriterToolPage').then((m) => m.ScriptWriterToolPage),
  { loading: ToolPageLoading }
);

const LazyVoiceoverToolPage = dynamic(
  () => import('./workspace/VoiceoverToolPage').then((m) => m.VoiceoverToolPage),
  { loading: ToolPageLoading }
);

const LazyTranscriptionToolPage = dynamic(
  () => import('./workspace/TranscriptionToolPage').then((m) => m.TranscriptionToolPage),
  { loading: ToolPageLoading }
);

const LazyImageGeneratorToolPage = dynamic(
  () => import('./workspace/ImageGeneratorToolPage').then((m) => m.ImageGeneratorToolPage),
  { loading: ToolPageLoading }
);

const LazyMotionScenesToolPage = dynamic(
  () => import('./workspace/MotionScenesToolPage').then((m) => m.MotionScenesToolPage),
  { loading: ToolPageLoading }
);

const LazyAutoCaptionsToolPage = dynamic(
  () => import('./workspace/AutoCaptionsToolPage').then((m) => m.AutoCaptionsToolPage),
  { loading: ToolPageLoading }
);

const LazyStockSfxToolPage = dynamic(
  () => import('./workspace/StockSfxToolPage').then((m) => m.StockSfxToolPage),
  { loading: ToolPageLoading }
);

export interface StandaloneToolShellProps {
  locale: 'ar' | 'en';
  toolId: string;
  currentProjectId?: string | null;
  initialJobId?: string | null;
  initialBrief?: string | null;
  initialAuthenticated: boolean;
}

export const StandaloneToolShell: React.FC<StandaloneToolShellProps> = ({
  locale,
  toolId,
  currentProjectId,
  initialJobId,
  initialBrief,
  initialAuthenticated,
}) => {
  const tool = getToolById(toolId);
  const isAr = locale === 'ar';
  const { t } = useLanguage();
  const banners = t?.toolsShell?.banners || {};
  const homeText = t?.toolsShell?.home || {};
  const [devLedger, setDevLedger] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/tools/ledger')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.ok && (data.devLedger === true || data.storageBackend === 'dev_ledger')) {
          setDevLedger(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [toolId]);

  const devLedgerBanner = devLedger ? (
    <div
      data-testid="dev-ledger-banner"
      dir={isAr ? 'rtl' : 'ltr'}
      className="w-full border-b-2 border-amber-400 bg-amber-500/20 px-4 py-2 text-center text-xs font-extrabold tracking-wide text-amber-200 break-words"
    >
      {banners.devLedgerWarning}
    </div>
  ) : undefined;

  if (!tool) {
    return (
      <AIToolLayout locale={locale} activeToolId={toolId} devLedgerBanner={devLedgerBanner}>
        <div className="max-w-xl mx-auto p-12 text-center space-y-2">
          <h1 className="text-xl font-bold text-white">{banners.toolNotFoundTitle}</h1>
          <p className="text-xs text-slate-400 break-words">
            {formatToolsText(banners.toolNotFoundBody, { toolId })}
          </p>
        </div>
      </AIToolLayout>
    );
  }

  switch (toolId) {
    case 'script-writer':
      return (
        <LazyScriptWriterToolPage
          locale={locale}
          currentProjectId={currentProjectId}
          initialJobId={initialJobId}
          initialBrief={initialBrief}
          devLedgerBanner={devLedgerBanner}
        />
      );
    case 'tts-voiceover':
      return (
        <LazyVoiceoverToolPage
          locale={locale}
          currentProjectId={currentProjectId}
          devLedgerBanner={devLedgerBanner}
        />
      );
    case 'stt-transcript':
      return (
        <LazyTranscriptionToolPage
          locale={locale}
          currentProjectId={currentProjectId}
          devLedgerBanner={devLedgerBanner}
        />
      );
    case 'ai-image':
      return (
        <LazyImageGeneratorToolPage
          locale={locale}
          currentProjectId={currentProjectId}
          devLedgerBanner={devLedgerBanner}
        />
      );
    case 'motion-scenes':
      return (
        <LazyMotionScenesToolPage
          locale={locale}
          currentProjectId={currentProjectId}
          devLedgerBanner={devLedgerBanner}
        />
      );
    case 'auto-captions':
      return (
        <LazyAutoCaptionsToolPage
          locale={locale}
          currentProjectId={currentProjectId}
          devLedgerBanner={devLedgerBanner}
        />
      );
    case 'stock-sfx':
      return (
        <LazyStockSfxToolPage
          locale={locale}
          currentProjectId={currentProjectId}
          devLedgerBanner={devLedgerBanner}
        />
      );
    case 'video-studio':
      return (
        <AIToolLayout
          locale={locale}
          activeToolId="video-studio"
          devLedgerBanner={devLedgerBanner}
          topNotice={
            <div
              data-testid="legacy-runner-tag"
              dir={isAr ? 'rtl' : 'ltr'}
              className="flex flex-wrap items-center gap-2 border-b border-amber-500/30 bg-[#08172B] px-4 py-2 text-xs text-amber-200"
            >
              <span className="rounded bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-bold tracking-wide text-amber-100 shrink-0">
                {homeText.legacyRunner}
              </span>
              <span className="text-slate-300 break-words">{banners.legacyRunnerNotice}</span>
            </div>
          }
        >
          <LazyVoiceLedDemoWorkspace initialAuthenticated={initialAuthenticated} />
        </AIToolLayout>
      );
    default:
      return (
        <GenericToolWorkspace
          locale={locale}
          tool={tool}
          currentProjectId={currentProjectId}
          devLedgerBanner={devLedgerBanner}
        />
      );
  }
};
