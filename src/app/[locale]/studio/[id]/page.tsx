import { StudioDesktopGate } from '@/components/studio/StudioDesktopGate';

export default async function StudioProjectPage({
  params,
}: {
  params: Promise<{ locale?: string; id: string }>;
}) {
  const { locale, id } = await params;
  return <StudioDesktopGate projectId={id} locale={locale} />;
}
