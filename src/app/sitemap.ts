import { MetadataRoute } from 'next';

const routes = [
  { path: "", priority: 1.0, changeFrequency: 'weekly' as const },
  { path: "/pricing", priority: 0.9, changeFrequency: 'weekly' as const },
  { path: "/contact", priority: 0.7, changeFrequency: 'monthly' as const },
  { path: "/login", priority: 0.6, changeFrequency: 'monthly' as const },
  { path: "/register", priority: 0.6, changeFrequency: 'monthly' as const },
  { path: "/privacy", priority: 0.7, changeFrequency: 'monthly' as const },
  { path: "/terms", priority: 0.7, changeFrequency: 'monthly' as const },
  { path: "/legal", priority: 0.5, changeFrequency: 'monthly' as const },
  { path: "/creators/tts", priority: 0.8, changeFrequency: 'monthly' as const },
  { path: "/creators/clone", priority: 0.8, changeFrequency: 'monthly' as const },
  { path: "/creators/transcript", priority: 0.8, changeFrequency: 'monthly' as const },
  { path: "/creators/workflow", priority: 0.8, changeFrequency: 'monthly' as const },
  { path: "/creators/ai-chat", priority: 0.8, changeFrequency: 'monthly' as const },
  { path: "/solutions/marketers", priority: 0.9, changeFrequency: 'monthly' as const },
  { path: "/solutions/content-creators", priority: 0.9, changeFrequency: 'monthly' as const },
];

export default function sitemap(): MetadataRoute.Sitemap {
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://studio.muejam.com';
    const locales = ['ar', 'en'];
    
    const sitemapEntries: MetadataRoute.Sitemap = [];

    routes.forEach(route => {
        locales.forEach(locale => {
            sitemapEntries.push({
                url: `${baseUrl}/${locale}${route.path}`,
                lastModified: new Date(),
                changeFrequency: route.changeFrequency,
                priority: route.priority,
                alternates: {
                    languages: {
                        en: `${baseUrl}/en${route.path}`,
                        ar: `${baseUrl}/ar${route.path}`,
                    }
                }
            });
        });
    });

    return sitemapEntries;
}
