'use client';

import React from 'react';
import Link from 'next/link';
import { Clock } from 'lucide-react';
import { buildToolHref } from '@/lib/tools/registry';
import type { ToolRegistryEntry } from '@/lib/tools/types';

export const ComingSoonToolPage: React.FC<{
  locale: 'ar' | 'en';
  tool: ToolRegistryEntry;
  currentProjectId?: string | null;
}> = ({ locale, tool, currentProjectId }) => {
  const isAr = locale === 'ar';
  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid={`tool-page-soon-${tool.id}`}
      className="max-w-2xl mx-auto p-10 text-center space-y-4 text-slate-200"
    >
      <div className="mx-auto w-12 h-12 rounded-xl border border-slate-700 bg-slate-900 flex items-center justify-center text-cyan-400">
        <Clock className="w-6 h-6" />
      </div>
      <h1 className="text-2xl font-bold text-white">
        {isAr ? tool.labelAr : tool.labelEn}
      </h1>
      <p className="text-sm text-slate-400">
        {isAr ? tool.descriptionAr : tool.descriptionEn}
      </p>
      <div className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-300">
        {isAr ? `قريباً · التقدير: ${tool.estimatedCredits} رصيد` : `Coming soon · est. ${tool.estimatedCredits} credits`}
      </div>
      <div className="pt-4 flex flex-wrap justify-center gap-3">
        <Link
          href={buildToolHref({ locale, toolId: 'video-studio', projectId: currentProjectId })}
          className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950"
        >
          {isAr ? 'استوديو الفيديو' : 'Open Video Studio'}
        </Link>
        <Link
          href={buildToolHref({ locale, toolId: 'script-writer', projectId: currentProjectId })}
          className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
        >
          {isAr ? 'كاتب السكربت' : 'Open Script Writer'}
        </Link>
      </div>
    </div>
  );
};
