import type { Metadata } from 'next';
import PricingClient from './PricingClient';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    return {
        title: locale === 'ar' ? 'خطط الأسعار | استوديو معجم' : 'Pricing Plans | Muejam Studio',
        alternates: {
            canonical: `https://studio.muejam.com/${locale}/pricing`,
            languages: {
                en: `https://studio.muejam.com/en/pricing`,
                ar: `https://studio.muejam.com/ar/pricing`,
            },
        },
    };
}

export default function PricingPage() {
    return <PricingClient />;
}