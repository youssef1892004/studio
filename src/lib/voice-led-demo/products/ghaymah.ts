import type { ProductRegistryEntry } from './types';

export const GHAYMAH_PRODUCT_ENTRY: ProductRegistryEntry = {
  id: 'ghaymah',
  match: /ghaymah|غيمة/i,
  badgeAr: 'غيمة',
  badgeEn: 'Ghaymah',
  paletteLabel: 'Ghaymah fallback palette (warm obsidian & royal blue)',
  profile: {
    name: 'Ghaymah',
    domain: 'ghaymah.cloud',
    tagline: 'انشر تطبيقك من مستودع Git إلى رابط حيّ بدون إعداد سيرفرات',
    plans: [
      {
        label: 'g3.small',
        credits: '1 app',
        price: '0 EGP / free',
        note: 'First g3.small app free on Ghaymah',
      },
    ],
    features: [
      'ربط مستودع Git واختيار الفرع مباشرة',
      'بناء تلقائي عبر Buildpacks مع سجل مباشر',
      'رابط عام HTTPS جاهز للمشاركة فور انتهاء البناء',
      'إعادة بناء ونشر تلقائي عند كل push عبر الـwebhook',
    ],
    cta: 'ابدأ مجاناً',
    locale: 'ar',
    palette: {
      background: '#12100E',
      surface: '#1B1816',
      primary: '#1B3A8C',
      secondary: '#2563EB',
      accent: '#60A5FA',
      textPrimary: '#F7F4EE',
      textMuted: '#A79F96',
    },
  },
};
