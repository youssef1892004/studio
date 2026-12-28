export type ProductProfileSource = 'brief' | 'screenshots' | 'registry' | 'none';

export interface ProductProfilePlan {
  readonly label: string;
  readonly credits: number | string;
  readonly price: string;
  readonly note?: string;
}

export interface ProductProfilePalette {
  readonly background: string;
  readonly surface: string;
  readonly primary: string;
  readonly secondary: string;
  readonly accent: string;
  readonly textPrimary: string;
  readonly textMuted: string;
}

export interface ProductProfile {
  readonly name: string;
  readonly domain: string;
  readonly tagline: string;
  readonly plans: readonly ProductProfilePlan[];
  readonly features: readonly string[];
  readonly cta: string;
  readonly locale: 'ar' | 'en';
  readonly source: ProductProfileSource;
  readonly palette?: ProductProfilePalette;
}

export interface ProductRegistryEntry {
  readonly id: string;
  readonly match: RegExp;
  readonly badgeAr: string;
  readonly badgeEn: string;
  readonly paletteLabel: string;
  readonly profile: Omit<ProductProfile, 'source'>;
}
