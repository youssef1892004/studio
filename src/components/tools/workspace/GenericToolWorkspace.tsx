'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, LayoutTemplate, ShieldCheck, Sparkles, Wand2 } from 'lucide-react';
import { buildToolHref } from '@/lib/tools/registry';
import type { ToolRegistryEntry } from '@/lib/tools/types';
import { AIToolLayout } from './AIToolLayout';
import { AIToolContextPanel, AIToolHero, AIToolInputCard } from './AIToolPrimitives';

function getIcon(id: string) {
  if (id === 'thumbnail-studio') return <LayoutTemplate className="w-6 h-6" />;
  if (id === 'content-audit') return <ShieldCheck className="w-6 h-6" />;
  if (id === 'ai-director') return <Wand2 className="w-6 h-6" />;
  return <Sparkles className="w-6 h-6" />;
}

export const GenericToolWorkspace: React.FC<{
  locale: 'ar' | 'en';
  tool: ToolRegistryEntry;
  currentProjectId?: string | null;
  devLedgerBanner?: React.ReactNode;
}> = ({ locale, tool, currentProjectId, devLedgerBanner }) => {
  const isAr = locale === 'ar';
  const DirArrow = isAr ? ArrowLeft : ArrowRight;

  return (
    <AIToolLayout
      locale={locale}
      activeToolId={tool.id}
      devLedgerBanner={devLedgerBanner}
      contextPanel={
        <AIToolContextPanel
          locale={locale}
          aboutText={isAr ? tool.descriptionAr : tool.descriptionEn}
          tips={
            isAr
              ? [
                  'يمكنك البدء مباشرةً من كاتب السكربت أو استوديو الفيديو الآن.',
                  'جميع أدوات الذكاء الاصطناعي تشارك رصيد حسابك الموحّد.',
                ]
              : [
                  'Start right away in Script Writer or Video Studio today.',
                  'All AI tools share your unified account credit balance.',
                ]
          }
        />
      }
    >
      <div data-testid={`tool-page-${tool.id}`} className="space-y-5">
        <AIToolHero
          locale={locale}
          toolTitle={isAr ? tool.labelAr : tool.labelEn}
          toolDescription={isAr ? tool.descriptionAr : tool.descriptionEn}
          icon={getIcon(tool.id)}
          badge={
            <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200">
              {isAr ? `تقديراً: ${tool.estimatedCredits} رصيد` : `Est. ${tool.estimatedCredits} cr`}
            </span>
          }
        />

        <AIToolInputCard className="text-center py-10">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-400/25 bg-sky-500/10 text-cyan-300">
            {getIcon(tool.id)}
          </div>
          <p className="text-sm text-slate-300 max-w-md mx-auto leading-relaxed">
            {isAr
              ? 'هذا المسار جاهز ضمن مساحة العمل الموحّدة. يمكنك تشغيل الوظيفة الكاملة الآن عبر استوديو الفيديو أو كاتب السكربت.'
              : 'This tool is part of the unified workspace. You can run the live workflow now inside Video Studio or Script Writer.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href={buildToolHref({ locale, toolId: 'script-writer', projectId: currentProjectId })}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-5 py-2.5 text-xs font-bold text-white shadow-[0_6px_20px_rgba(14,165,233,0.3)]"
            >
              <span>{isAr ? 'فتح كاتب السكربت' : 'Open Script Writer'}</span>
              <DirArrow className="w-3.5 h-3.5" />
            </Link>
            <Link
              href={`/${locale}/demo`}
              className="inline-flex items-center gap-2 rounded-xl border border-sky-400/25 bg-[#0A1F3A] hover:bg-[#102746] px-5 py-2.5 text-xs font-semibold text-slate-100"
            >
              <span>{isAr ? 'فتح استوديو الفيديو' : 'Open Video Studio'}</span>
            </Link>
          </div>
        </AIToolInputCard>
      </div>
    </AIToolLayout>
  );
};
