import React from 'react';
import { ToolsHomeClient } from '@/components/tools/ToolsHomeClient';

export const dynamic = 'force-dynamic';

export default async function ToolsHubPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ projectId?: string }>;
}) {
  const { locale: rawLocale } = await props.params;
  const { projectId } = await props.searchParams;
  const locale: 'ar' | 'en' = rawLocale === 'en' ? 'en' : 'ar';

  return <ToolsHomeClient locale={locale} currentProjectId={projectId || null} />;
}
