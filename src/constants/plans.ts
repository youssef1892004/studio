export interface Plan {
  id: string;
  nameKey: string;        // مفتاح i18n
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
    priceEGP: 0,
    priceUSD: 0,
    priceMonthly: { egp: 0, usd: 0 },
    priceYearly: { egp: 0, usd: 0 },
    features: [
      "pricing.features.ttsMinutes10",
      "pricing.features.basicEditor",
      "pricing.features.voiceClone1",
      "pricing.features.export720p",
      "pricing.features.dialects3",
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
    id: "creator",
    nameKey: "pricing.creator.name",
    priceEGP: 249,
    priceUSD: 5,
    priceMonthly: { egp: 249, usd: 5 },
    priceYearly: { egp: 2490, usd: 50 },
    highlighted: true,
    features: [
      "pricing.features.ttsMinutes200",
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
    priceEGP: 599,
    priceUSD: 12,
    priceMonthly: { egp: 599, usd: 12 },
    priceYearly: { egp: 5990, usd: 120 },
    features: [
      "pricing.features.ttsMinutes600",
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
    priceEGP: 1499,
    priceUSD: 30,
    priceMonthly: { egp: 1499, usd: 30 },
    priceYearly: { egp: 14990, usd: 300 },
    features: [
      "pricing.features.ttsUnlimited",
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
