import type { Metadata } from 'next';
import LoginClient from './LoginClient';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    return {
        title: locale === 'ar' ? 'تسجيل الدخول | استوديو معجم' : 'Log In | Muejam Studio',
        alternates: {
            canonical: `https://studio.muejam.com/${locale}/login`,
            languages: {
                en: `https://studio.muejam.com/en/login`,
                ar: `https://studio.muejam.com/ar/login`,
            },
        },
    };
}

export default function LoginPage() {
    return <LoginClient />;
}