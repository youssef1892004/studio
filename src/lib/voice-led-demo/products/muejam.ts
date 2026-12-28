import { PLANS } from '@/constants/plans';
import type { ProductProfilePlan, ProductRegistryEntry } from './types';

const PLAN_LABELS: Record<string, string> = {
  free: 'Free (المجانية)',
  test: 'Test Tier (الباقة التجريبية)',
  starter: 'Basic / Starter (الأساسية)',
  creator: 'Creator (صانع المحتوى — Most Popular)',
  pro: 'Professional / Pro (الاحترافية)',
  business: 'Enterprise / Business (الشركات)',
};

const MUEJAM_PLANS: readonly ProductProfilePlan[] = PLANS.map((p) => ({
  label: PLAN_LABELS[p.id] || p.id,
  credits: p.monthlyCredits,
  price: `${p.priceEGP} EGP / $${p.priceUSD}`,
  ...(p.id === 'business'
    ? { note: 'contact us / حسب الطلب' }
    : p.highlighted
      ? { note: 'Most Popular / الأكثر شعبية' }
      : {}),
}));

export const MUEJAM_PRODUCT_ENTRY: ProductRegistryEntry = {
  id: 'muejam',
  match: /muejam|معجم/i,
  badgeAr: 'معجم ستوديو',
  badgeEn: 'Muejam Studio',
  paletteLabel: 'Muejam fallback palette (navy & yellow)',
  profile: {
    name: 'Muejam Studio',
    domain: 'muejam.studio',
    tagline: 'منصة عربية للتخطيط وإنشاء ونشر المحتوى والفيديو بالذكاء الاصطناعي',
    plans: MUEJAM_PLANS,
    features: [
      'محرر فيديو متكامل وتايم لاين قابل للتعديل',
      'توليد تعليق صوتي عربي احترافي (ElevenLabs)',
      'تفريغ صوتي وكابشن متزامن بالكلمة',
      'تصدير عالي الجودة حتى 4K بدون علامة مائية في الخطط المدفوعة',
    ],
    cta: 'ابدأ مجاناً',
    locale: 'ar',
    palette: {
      background: '#0A1228',
      surface: '#141E3E',
      primary: '#F5B800',
      secondary: '#FFC107',
      accent: '#FFD54F',
      textPrimary: '#F8FAFC',
      textMuted: '#CBD5E1',
    },
  },
};
