import React from 'react';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { getToolById } from '@/lib/tools/registry';
import { StandaloneToolShell } from '@/components/tools/tool-pages';

export const dynamic = 'force-dynamic';

export default async function StandaloneToolPage(props: {
  params: Promise<{ locale: string; toolId: string }>;
  searchParams: Promise<{ projectId?: string; jobId?: string; brief?: string }>;
}) {
  const { locale: rawLocale, toolId } = await props.params;
  const { projectId, jobId, brief } = await props.searchParams;
  const tool = getToolById(toolId);
  if (!tool) {
    notFound();
  }
  const locale: 'ar' | 'en' = rawLocale === 'en' ? 'en' : 'ar';
  const cookieStore = await cookies();
  const hasAuthSession = Boolean(cookieStore.get('token')?.value);

  return (
    <StandaloneToolShell
      locale={locale}
      toolId={toolId}
      currentProjectId={projectId || null}
      initialJobId={jobId || null}
      initialBrief={brief || null}
      initialAuthenticated={hasAuthSession}
    />
  );
}
