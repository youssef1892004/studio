import React from 'react';
import { ProjectDetailClient } from '@/components/tools/ProjectDetailClient';

export const dynamic = 'force-dynamic';

export default async function ProjectDetailPage(props: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale: rawLocale, id } = await props.params;
  const locale: 'ar' | 'en' = rawLocale === 'en' ? 'en' : 'ar';

  return <ProjectDetailClient locale={locale} projectId={id} />;
}
