import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "../globals.css";
import Script from 'next/script';
import ClientLayout from '@/components/ClientLayout';
import EnvInjector from '@/components/EnvInjector';
import { ThemeProvider } from "@/components/Providers/ThemeProvider";
import { LanguageProvider } from '@/contexts/LanguageContext';
import { getDictionary } from '@/i18n/dictionaries';

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://studio.muejam.com';

  return {
    metadataBase: new URL(baseUrl),
    alternates: {
      canonical: `${baseUrl}/${locale}`,
      languages: {
        en: `${baseUrl}/en`,
        ar: `${baseUrl}/ar`,
      },
    },
    title: {
      default: "MuejamStudio - AI Video Editor & Voice Studio | مونتاج ودبلجة بالذكاء الاصطناعي",
      template: "%s | MuejamStudio",
    },
    description: "استوديو شامل لصناعة المحتوى: مونتاج فيديو، دبلجة صوتية (Audio Dubbing)، استنساخ أصوات (Voice Cloning)، وتحويل النص إلى كلام (TTS) بلهجات عربية واقعية. اصنع فيديوهات احترافية في ثوانٍ.",
    keywords: [
      'MuejamStudio', 'Muejam', 'Studio', 'AI Studio', 'Mo3jam', 'Muejam AI',
      'معجم استوديو', 'استوديو معجم', 'معجم', 'منصة معجم', 'موقع معجم للصوتيات',
      'Text to Speech', 'TTS', 'Arabic TTS', 'Arabic Text to Speech', 'Speech Synthesis', 'Neural TTS',
      'تحويل النص إلى كلام', 'تحويل الكتابة إلى صوت', 'قارئ النصوص', 'قارئ النصوص العربية',
      'ناطق عربي', 'نطق النصوص', 'تشكيل النصوص', 'قراءة بالتشكيل', 'صوت عربي طبيعي',
      'أصوات عربية', 'أصوات خليجية', 'أصوات مصرية', 'أصوات شامية', 'أصوات مغاربية', 'أصوات سعودية',
      'معلق صوتي آلي', 'الذكاء الاصطناعي في الصوت', 'نصوص مسموعة',
      'Voice Cloning', 'AI Voice Cloning', 'Custom Voice', 'Voice Replication', 'Instant Voice Clone', 'Voice Copy',
      'استنساخ الصوت', 'استنساخ الأصوات', 'تقليد الأصوات', 'نسخ نبرة الصوت', 'بصمة صوتية',
      'صوتك بالذكاء الاصطناعي', 'تغيير الصوت', 'محاكي الصوت', 'صناعة صوت خاص',
      'AI Dubbing', 'Video Dubbing', 'Audio Dubbing', 'Video Translation', 'Auto Dub', 'Multilingual Dubbing',
      'دبلجة', 'دبلجة الفيديو', 'ترجمة الفيديو', 'دبلجة بالذكاء الاصطناعي', 'دبلجة تلقائية',
      'تغيير لغة الفيديو', 'مترجم الفيديوهات', 'تزامن الشفاه', 'ترجمة صوتية',
      'Video Editor', 'Online Video Editor', 'Cloud Video Editing', 'Browser Video Editor',
      'Timeline Editor', 'Video Maker', 'Montage Maker', 'Clip Maker', 'Video Production',
      'مونتاج', 'تعديل الفيديو', 'محرر فيديو اونلاين', 'برنامج مونتاج', 'صناعة الفيديو',
      'قص الفيديو', 'دمج الفيديو', 'اضافة صوت للفيديو', 'كتابة على الفيديو', 'شريط زمني',
      'YouTube Video Maker', 'TikTok Editor', 'Reels Maker', 'Shorts Maker', 'Social Media Videos',
      'Faceless Channel', 'Cash Cow Channel', 'Viral Videos', 'Automation', 'Content Creator Tools',
      'صناعة محتوى', 'يوتيوب', 'تيك توك', 'ريلز', 'انستجرام', 'فيديوهات قصيرة',
      'قنوات بدون وجه', 'الربح من اليوتيوب', 'اوتوميشن', 'ترند', 'زيادة المشاهدات',
      'Audiobooks', 'E-learning', 'Explainer Videos', 'Marketing Videos', 'Ads', 'IVR', 'Podcasts',
      'Narration', 'Documentaries', 'Gaming Videos',
      'كتب صوتية', 'تسجيل كتب', 'تعليم إلكتروني', 'فيديوهات تعليمية', 'فيديوهات تسويقية',
      'إعلانات', 'الرد الآلي', 'بودكاست', 'تعليق صوتي', 'فويس اوفر', 'Voice Over', 'وثائقيات',
      'AI', 'Artificial Intelligence', 'Deep Learning', 'Generative AI', 'Realistic Voice', 'Human-like Voice',
      'High Fidelity Audio', 'Export 1080p', 'No Watermark',
      'ذكاء اصطناعي', 'تعلم عميق', 'توليد أصوات', 'صوت واقعي', 'جودة عالية', '4K Export', '1080p', 'بدون علامة مائية'
    ],
    creator: 'MuejamStudio Team',
    publisher: 'MuejamStudio',
    openGraph: {
      title: 'MuejamStudio - AI Video Editor & Voice Studio | مونتاج ودبلجة',
      description: 'استوديو شامل لصناعة المحتوى: مونتاج فيديو، دبلجة صوتية، استنساخ أصوات، وتحويل النص إلى كلام بلهجات عربية واقعية.',
      url: '/',
      siteName: 'MuejamStudio',
      images: [
        {
          url: '/og-share-image.webp',
          width: 1200,
          height: 630,
          alt: 'MuejamStudio Interface - AI Video & Audio Editor',
        },
      ],
      locale: locale === 'ar' ? 'ar_EG' : 'en_US',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: 'MuejamStudio - AI Video Editor & Voice Studio',
      description: 'استوديو شامل لصناعة المحتوى: مونتاج فيديو، دبلجة صوتية، استنساخ أصوات، وتحويل النص إلى كلام.',
      images: ['/og-share-image.webp'],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
    icons: {
      icon: [
        { url: '/logos/ms-logo-orange.png' },
        { url: '/logos/ms-logo-orange.png', sizes: '32x32', type: 'image/png' },
        { url: '/logos/ms-logo-orange.png', sizes: '192x192', type: 'image/png' },
      ],
      shortcut: '/logos/ms-logo-orange.png',
      apple: [
        { url: '/logos/ms-logo-orange.png' },
        { url: '/logos/ms-logo-orange.png', sizes: '180x180', type: 'image/png' },
      ],
    },
  };
}

export default async function RootLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const dict = await getDictionary(locale as 'ar' | 'en');

  return (
    <html lang={locale} dir={dir} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          id="muejam-studio-fonts"
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&family=Tajawal:wght@400;500;700;800;900&family=Noto+Sans+Arabic:wght@400;600;700;800;900&family=Noto+Kufi+Arabic:wght@400;600;700;800;900&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Almarai:wght@400;700;800&family=Changa:wght@400;600;700;800&family=Reem+Kufi:wght@400;600;700&family=Amiri:wght@400;700&family=Oswald:wght@500;600;700&family=Bebas+Neue&family=Inter:wght@400;600;700;800;900&family=Poppins:wght@600;700;800&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@500;700;800&display=swap"
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased duration-300 transition-colors bg-background text-foreground`}>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} forcedTheme="dark">

          <EnvInjector
            env={{
              NEXT_PUBLIC_HASURA_GRAPHQL_URL: process.env['NEXT_PUBLIC_HASURA_GRAPHQL_URL'],
              NEXT_PUBLIC_BASE_URL: process.env['NEXT_PUBLIC_BASE_URL'],
              NEXT_PUBLIC_WEBSITE_IS_FREE: process.env['NEXT_PUBLIC_WEBSITE_IS_FREE'],
            }}
          />

          <LanguageProvider locale={locale} dictionary={dict}>
            <ClientLayout>
              {children}
            </ClientLayout>
          </LanguageProvider>

          {/* Umami Analytics */}
          <Script
            src="https://cloud.umami.is/script.js"
            data-website-id="92cdf002-7acc-494d-807f-f9407ce196ff"
            strategy="afterInteractive"
          />

          {/* Meta Pixel Code */}
          <Script
            id="meta-pixel"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `
                !function(f,b,e,v,n,t,s)
                {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                n.callMethod.apply(n,arguments):n.queue.push(arguments)};
                if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
                n.queue=[];t=b.createElement(e);t.async=!0;
                t.src=v;s=b.getElementsByTagName(e)[0];
                s.parentNode.insertBefore(t,s)}(window, document,'script',
                'https://connect.facebook.net/en_US/fbevents.js');
                fbq('init', '1689696086057369');
                fbq('track', 'PageView');
              `,
            }}
          />
          <noscript>
            <img
              height="1"
              width="1"
              style={{ display: 'none' }}
              src="https://www.facebook.com/tr?id=1689696086057369&ev=PageView&noscript=1"
              alt=""
            />
          </noscript>

          {/* Schema Markup for SEO */}
          <Script
            id="schema-markup"
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "SoftwareApplication",
                "name": "MuejamStudio",
                "headline": "AI Video Editor & Voice Studio",
                "alternateName": "معجم استوديو",
                "applicationCategory": "MultimediaApplication",
                "operatingSystem": "Web Browser",
                "url": process.env.NEXT_PUBLIC_BASE_URL || 'https://studio.muejam.com',
                "description": "Professional AI-powered studio for video editing, voice cloning, audio dubbing, and realistic Arabic text-to-speech. Transform your content with advanced AI tools.",
                "offers": {
                  "@type": "Offer",
                  "price": "0",
                  "priceCurrency": "USD",
                  "availability": "https://schema.org/InStock",
                  "seller": {
                    "@type": "Organization",
                    "name": "MuejamStudio"
                  }
                },
                "aggregateRating": {
                  "@type": "AggregateRating",
                  "ratingValue": "4.9",
                  "ratingCount": "1250",
                  "bestRating": "5",
                  "worstRating": "1"
                },
                "featureList": [
                  "Advanced Multi-track Video Timeline",
                  "Realistic Arabic Text-to-Speech (TTS)",
                  "Instant Voice Cloning Technology",
                  "AI Audio Dubbing & Translation",
                  "High Quality 1080p Video Export",
                  "Browser-based Cloud Editing"
                ],
                "screenshot": `${process.env.NEXT_PUBLIC_BASE_URL || 'https://studio.muejam.com'}/hero-modern.png`,
                "softwareRequirements": "Modern Web Browser (Chrome, Firefox, Safari, Edge)",
                "author": {
                  "@type": "Organization",
                  "name": "MuejamStudio Team",
                  "url": "https://studio.muejam.com"
                }
              })
            }}
          />
          <Script
            id="web-application-schema"
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "WebApplication",
                "name": "Muejam Studio",
                "url": process.env.NEXT_PUBLIC_BASE_URL || "https://studio.muejam.com",
                "applicationCategory": "MultimediaApplication",
                "operatingSystem": "Web",
                "description": "AI Video Editor & Voice Studio"
              })
            }}
          />
          <Script
            src="https://analytics.muejam.com/recorder.js"
            data-website-id="6fdabad3-f9c1-4bac-af45-a706dd7a5053"
            strategy="afterInteractive"
          />
          <Script
            src="https://analytics.muejam.com/script.js"
            data-website-id="6fdabad3-f9c1-4bac-af45-a706dd7a5053"
            strategy="afterInteractive"
          />
        </ThemeProvider>
      </body>
    </html>
  );
}