import { redirect } from 'next/navigation';

export default async function NewProjectRedirect({
  params,
}: {
  params: Promise<{ locale?: string }>;
}) {
  const { locale } = await params;
  const uiLocale = locale === 'en' ? 'en' : 'ar';
  redirect(`/${uiLocale}/projects?new=true`);
}
