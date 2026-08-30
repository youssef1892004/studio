export interface Plan {
  id: string;
  nameKey: string;        // مفتاح i18n
  monthlyCredits: number;  // إجمالي الرصيد الشهري الموحد
  priceEGP: number;        // السعر بالجنيه المصري
  priceUSD: number;        // السعر بالدولار (للخليج والعالم)
  priceMonthly: { egp: number; usd: number };
  priceYearly: { egp: number; usd: number };
  features: string[];      // مفاتيح i18n للميزات
  highlighted?: boolean;   // خطة موصى بها
  ctaKey: string;          // مفتاح i18n لزر CTA
  ttsMinutes: number | null;    // null = unlimited
  voiceClones: number;
  exportQuality: string;   // "720p-watermark" | "1080p" | "4k"
  teamAccounts: number;
  hasApi: boolean;
  hasCommercialLicense: boolean;
}

export const PLANS: Plan[] = [
  {
    id: "free",
    nameKey: "pricing.free.name",
    monthlyCredits: 100,
    priceEGP: 0,
    priceUSD: 0,
    priceMonthly: { egp: 0, usd: 0 },
    priceYearly: { egp: 0, usd: 0 },
    features: [
      "100 رصيد شهرياً",
      "pricing.features.basicEditor",
      "pricing.features.voiceClone1",
      "pricing.features.export720p",
      "pricing.features.subtitles",
    ],
    ctaKey: "pricing.cta.free",
    ttsMinutes: 10,
    voiceClones: 1,
    exportQuality: "720p-watermark",
    teamAccounts: 1,
    hasApi: false,
    hasCommercialLicense: false,
  },
  {
    id: "starter",
    nameKey: "pricing.starter.name",
    monthlyCredits: 1000,
    priceEGP: 150,
    priceUSD: 3,
    priceMonthly: { egp: 150, usd: 3 },
    priceYearly: { egp: 1500, usd: 30 },
    features: [
      "1,000 رصيد شهرياً",
      "pricing.features.fullEditor",
      "pricing.features.voiceClone5",
      "pricing.features.export1080p",
      "pricing.features.subtitles",
      "pricing.features.commercialLicense",
    ],
    ctaKey: "pricing.cta.starter",
    ttsMinutes: 100,
    voiceClones: 3,
    exportQuality: "1080p",
    teamAccounts: 1,
    hasApi: false,
    hasCommercialLicense: true,
  },
  {
    id: "creator",
    nameKey: "pricing.creator.name",
    monthlyCredits: 2500,
    priceEGP: 249,
    priceUSD: 5,
    priceMonthly: { egp: 249, usd: 5 },
    priceYearly: { egp: 2490, usd: 50 },
    highlighted: true,
    features: [
      "2,500 رصيد شهرياً",
      "pricing.features.fullEditor",
      "pricing.features.voiceClone5",
      "pricing.features.export1080p",
      "pricing.features.allDialects",
      "pricing.features.subtitles",
      "pricing.features.aiEffects",
      "pricing.features.commercialLicense",
    ],
    ctaKey: "pricing.cta.creator",
    ttsMinutes: 200,
    voiceClones: 5,
    exportQuality: "1080p",
    teamAccounts: 1,
    hasApi: false,
    hasCommercialLicense: true,
  },
  {
    id: "pro",
    nameKey: "pricing.pro.name",
    monthlyCredits: 6000,
    priceEGP: 499,
    priceUSD: 10,
    priceMonthly: { egp: 499, usd: 10 },
    priceYearly: { egp: 4990, usd: 100 },
    features: [
      "6,000 رصيد شهرياً",
      "pricing.features.fullEditor",
      "pricing.features.voiceClone20",
      "pricing.features.export4k",
      "pricing.features.allDialects",
      "pricing.features.subtitles",
      "pricing.features.aiEffects",
      "pricing.features.colorGrading",
      "pricing.features.commercialLicense",
      "pricing.features.team3",
      "pricing.features.priorityProcessing",
    ],
    ctaKey: "pricing.cta.pro",
    ttsMinutes: 600,
    voiceClones: 20,
    exportQuality: "4k",
    teamAccounts: 3,
    hasApi: false,
    hasCommercialLicense: true,
  },
  {
    id: "business",
    nameKey: "pricing.business.name",
    monthlyCredits: 20000,
    priceEGP: 1499,
    priceUSD: 30,
    priceMonthly: { egp: 1499, usd: 30 },
    priceYearly: { egp: 14990, usd: 300 },
    features: [
      "رصيد شهري مخصص (Custom)",
      "pricing.features.fullEditor",
      "pricing.features.voiceClone50",
      "pricing.features.export4k",
      "pricing.features.allDialects",
      "pricing.features.subtitles",
      "pricing.features.aiEffects",
      "pricing.features.colorGrading",
      "pricing.features.commercialLicense",
      "pricing.features.team10",
      "pricing.features.priorityProcessing",
      "pricing.features.api",
      "pricing.features.whiteLabel",
    ],
    ctaKey: "pricing.cta.business",
    ttsMinutes: null,
    voiceClones: 50,
    exportQuality: "4k",
    teamAccounts: 10,
    hasApi: true,
    hasCommercialLicense: true,
  },
];
