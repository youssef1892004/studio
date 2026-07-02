import type { Metadata } from 'next';
import ContactClient from './ContactClient';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    const isAr = locale === 'ar';
    return {
        title: isAr ? 'اتصل بنا | استوديو معجم' : 'Contact Us | Muejam Studio',
        description: isAr ? 'تواصل معنا في استوديو معجم لأي استفسارات أو طلبات الدعم.' : 'Contact Muejam Studio for any inquiries or support.',
        robots: { index: true, follow: true },
        alternates: {
            canonical: `https://studio.muejam.com/${locale}/contact`,
            languages: {
                en: `https://studio.muejam.com/en/contact`,
                ar: `https://studio.muejam.com/ar/contact`,
            },
        },
    };
}

export default function ContactPage() {
    return <ContactClient />;
}
