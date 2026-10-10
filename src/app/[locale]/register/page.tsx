import type { Metadata } from 'next';
import RegisterClient from './RegisterClient';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    return {
        title: locale === 'ar' ? 'إنشاء حساب جديد | استوديو معجم' : 'Sign Up | Muejam Studio',
        alternates: {
            canonical: `https://studio.muejam.com/${locale}/register`,
            languages: {
                en: `https://studio.muejam.com/en/register`,
                ar: `https://studio.muejam.com/ar/register`,
            },
        },
    };
}

export default function RegisterPage() {
    return <RegisterClient />;
}