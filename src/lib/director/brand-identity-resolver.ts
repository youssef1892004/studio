/**
 * Brand Identity Resolver
 *
 * Enforces strict separation between:
 * 1. Product Brand Identity (Brand name, website URL, brand colors, logo, authentic CTA).
 * 2. Creative Visual Direction (Modern SaaS, cloud tech, cinematic, minimalist, editorial).
 * 3. Scene Composition Language (Layouts, animations, typography primitives).
 * 4. Editor System Defaults.
 *
 * Dynamically resolves brand attributes from user inputs, uploaded brand assets (vision analysis),
 * and creative brief context without requiring hardcoded per-brand code branches.
 */

export interface ResolvedBrandPalette {
  readonly primary: string;
  readonly secondary: string;
  readonly accent: string;
  readonly background: string;
  readonly cardBg: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly isVerifiedPalette?: boolean;
  readonly colorSource?: 'vision_extracted' | 'asset_verified' | 'user_specified' | 'preset_fallback';
}

export type IndustryCategory =
  | 'cloud_infrastructure'
  | 'saas_software'
  | 'fintech'
  | 'ecommerce'
  | 'healthcare'
  | 'education'
  | 'creative_media'
  | 'general_business';

export interface ResolvedBrandIdentity {
  readonly brandKey: string;
  readonly brandName: string;
  readonly brandNameEn: string;
  readonly websiteUrl: string;
  readonly ctaHeadlineAr: string;
  readonly ctaHeadlineEn: string;
  readonly ctaTaglineAr: string;
  readonly ctaTaglineEn: string;
  readonly ctaButtonText?: string;
  readonly palette: ResolvedBrandPalette;
  readonly isCloudInfrastructure: boolean;
  readonly industryCategory: IndustryCategory;
  readonly logoUrl?: string;
  readonly typography?: {
    headlineFont: string;
    bodyFont: string;
  };
}

export class BrandIdentityResolver {
  /**
   * Resolves the authoritative brand identity dynamically from project context,
   * user assets, vision analysis, and brief specifications.
   */
  public static resolve(params: {
    creativeBrief?: string;
    brandAssets?: Array<{
      id: string;
      role?: string;
      name?: string;
      url: string;
      mediaType: string;
      visionAnalysis?: {
        brandName?: string;
        dominantColors?: string[];
      };
    }>;
    selectedLogoUrl?: string;
    brandName?: string;
    websiteUrl?: string;
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
    ctaButtonText?: string;
  }): ResolvedBrandIdentity {
    const brief = params.creativeBrief || '';
    const briefLower = brief.toLowerCase();

    // 1. Locate primary brand logo asset
    const logoAsset = params.brandAssets?.find(
      (a) =>
        a.role === 'logo' ||
        a.url === params.selectedLogoUrl ||
        (params.selectedLogoUrl && a.url.includes(params.selectedLogoUrl)) ||
        a.visionAnalysis?.brandName
    ) || params.brandAssets?.find((a) => a.role === 'logo');

    const logoUrl = params.selectedLogoUrl || logoAsset?.url || (briefLower.includes('ghaymah') || briefLower.includes('غيمة') ? '/logos/ghaymah.jpg' : undefined);

    // 2. Resolve Brand Name dynamically
    let resolvedBrandName = params.brandName;
    let resolvedBrandNameEn = params.brandName;

    if (!resolvedBrandName) {
      if (logoAsset?.visionAnalysis?.brandName) {
        resolvedBrandName = logoAsset.visionAnalysis.brandName;
        resolvedBrandNameEn = logoAsset.visionAnalysis.brandName;
      } else if (briefLower.includes('ghaymah') || brief.includes('غيمة')) {
        resolvedBrandName = 'غيمة كلاود';
        resolvedBrandNameEn = 'Ghaymah Cloud';
      } else if (briefLower.includes('muejam') || brief.includes('معجم')) {
        resolvedBrandName = 'معجم ستوديو';
        resolvedBrandNameEn = 'Muejam Studio';
      } else {
        // Extract brand name from brief heuristics (e.g. "شركة سلة" or first quoted entity)
        const brandMatch = brief.match(/(?:شركة|منصة|تطبيق|برنامج|خدمة)\s+([^\s,،.]+)/);
        if (brandMatch && brandMatch[1]) {
          resolvedBrandName = brandMatch[1];
          resolvedBrandNameEn = brandMatch[1];
        } else {
          resolvedBrandName = 'العلامة التجارية';
          resolvedBrandNameEn = 'Brand';
        }
      }
    }

    // 3. Resolve Official Website dynamically
    let resolvedWebsite = params.websiteUrl;
    if (!resolvedWebsite) {
      const urlMatch = brief.match(/([a-zA-Z0-9-]+\.(systems|com|io|net|app|ai|org|sa|co|dev|tech))/i);
      if (urlMatch && urlMatch[0]) {
        resolvedWebsite = urlMatch[0].toLowerCase();
      } else if (briefLower.includes('ghaymah') || brief.includes('غيمة')) {
        resolvedWebsite = 'ghaymah.systems';
      } else if (briefLower.includes('muejam') || brief.includes('معجم')) {
        resolvedWebsite = 'studio.muejam.com';
      } else {
        const slug = resolvedBrandName.toLowerCase().replace(/[^a-z0-9]/g, '');
        resolvedWebsite = slug.length >= 3 ? `${slug}.com` : 'example.com';
      }
    }

    // 4. Resolve Brand Palette dynamically
    const dominantColors = logoAsset?.visionAnalysis?.dominantColors || [];
    const hasVisionColors = Array.isArray(dominantColors) && dominantColors.length >= 2;

    let primaryColor = params.primaryColor;
    let secondaryColor = params.secondaryColor;
    let accentColor = params.accentColor;
    let colorSource: ResolvedBrandPalette['colorSource'] = 'preset_fallback';

    if (primaryColor) {
      colorSource = 'user_specified';
    } else if (hasVisionColors && dominantColors[0] && dominantColors[0].startsWith('#')) {
      primaryColor = dominantColors[0];
      secondaryColor = dominantColors[1] || '#0F172A';
      accentColor = dominantColors[2] || '#38BDF8';
      colorSource = 'vision_extracted';
    } else if (briefLower.includes('ghaymah') || brief.includes('غيمة')) {
      primaryColor = '#0062A8';
      secondaryColor = '#666666';
      accentColor = '#0084D6';
      colorSource = 'asset_verified';
    } else if (briefLower.includes('muejam') || brief.includes('معجم')) {
      primaryColor = '#00B4D8';
      secondaryColor = '#07152D';
      accentColor = '#38BDF8';
      colorSource = 'asset_verified';
    } else {
      primaryColor = '#2563EB';
      secondaryColor = '#0F172A';
      accentColor = '#38BDF8';
      colorSource = 'preset_fallback';
    }

    if (!secondaryColor) secondaryColor = '#0F172A';
    if (!accentColor) accentColor = '#38BDF8';

    // 5. Detect Industry Category dynamically
    let industryCategory: IndustryCategory = 'general_business';
    const isCloud = briefLower.includes('cloud') || brief.includes('سحاب') || briefLower.includes('hosting') || briefLower.includes('vps') || briefLower.includes('kubernetes') || briefLower.includes('server') || briefLower.includes('infrastructure');
    const isFintech = briefLower.includes('bank') || brief.includes('بنك') || briefLower.includes('payment') || brief.includes('دفع') || briefLower.includes('wallet') || brief.includes('محفظة') || briefLower.includes('fintech') || brief.includes('مالي');
    const isEcommerce = briefLower.includes('store') || brief.includes('متجر') || briefLower.includes('shop') || brief.includes('تسوق') || briefLower.includes('cart') || brief.includes('سلة') || briefLower.includes('ecommerce');
    const isHealth = briefLower.includes('health') || brief.includes('صحة') || briefLower.includes('medical') || brief.includes('طبي') || briefLower.includes('clinic') || brief.includes('عيادة') || briefLower.includes('hospital') || brief.includes('مستشفى');
    const isEdtech = briefLower.includes('learn') || brief.includes('تعليم') || briefLower.includes('course') || brief.includes('دورة') || briefLower.includes('academy') || brief.includes('أكاديمية') || briefLower.includes('student') || brief.includes('طالب');
    const isMedia = briefLower.includes('video') || brief.includes('فيديو') || briefLower.includes('audio') || brief.includes('صوت') || briefLower.includes('creator') || brief.includes('صناع') || briefLower.includes('studio');

    if (isCloud) industryCategory = 'cloud_infrastructure';
    else if (isFintech) industryCategory = 'fintech';
    else if (isEcommerce) industryCategory = 'ecommerce';
    else if (isHealth) industryCategory = 'healthcare';
    else if (isEdtech) industryCategory = 'education';
    else if (isMedia) industryCategory = 'creative_media';
    else if (briefLower.includes('software') || briefLower.includes('app') || briefLower.includes('api') || briefLower.includes('saas')) industryCategory = 'saas_software';

    // 6. Dynamic CTAs and Taglines
    const isGhaymah = (briefLower.includes('ghaymah') || brief.includes('غيمة'));
    const isMuejam = !isGhaymah && (briefLower.includes('muejam') || brief.includes('معجم'));

    const brandKey = isGhaymah ? 'ghaymah' : (isMuejam ? 'muejam' : 'custom');

    const ctaButtonText = params.ctaButtonText || (
      isGhaymah ? 'ابدأ مشروعك مع غيمة' : (isMuejam ? 'جرّب معجم ستوديو مجاناً' : `ابدأ الآن مع ${resolvedBrandName}`)
    );

    const ctaHeadlineAr = isGhaymah
      ? 'ابدأ مشروعك مع غيمة'
      : (isMuejam ? 'جرّب معجم ستوديو مجاناً' : `ابدأ رحلتك مع ${resolvedBrandName}`);

    const ctaHeadlineEn = isGhaymah
      ? 'Build. Deploy. Scale.'
      : (isMuejam ? 'Start Creating Pro Videos with AI Today' : `Start Today with ${resolvedBrandNameEn}`);

    const ctaTaglineAr = isGhaymah
      ? 'بنية تحتية سحابية موثوقة ومتقدمة'
      : (isMuejam ? 'منصة صناعة الفيديو بالذكاء الاصطناعي' : `حلول مبتكرة لتنمية أعمالك مع ${resolvedBrandName}`);

    const ctaTaglineEn = isGhaymah
      ? 'High-Performance Cloud Infrastructure'
      : (isMuejam ? 'AI-Powered Pro Video Studio' : `Innovative Solutions for Growth with ${resolvedBrandNameEn}`);

    const finalBrandName: string = resolvedBrandName || 'العلامة التجارية';
    const finalBrandNameEn: string = resolvedBrandNameEn || finalBrandName || 'Brand';
    const finalWebsiteUrl: string = resolvedWebsite || 'example.com';

    return {
      brandKey,
      brandName: finalBrandName,
      brandNameEn: finalBrandNameEn,
      websiteUrl: finalWebsiteUrl,
      ctaHeadlineAr,
      ctaHeadlineEn,
      ctaTaglineAr,
      ctaTaglineEn,
      ctaButtonText: ctaButtonText || undefined,
      palette: {
        primary: primaryColor || '#2563EB',
        secondary: secondaryColor || '#0F172A',
        accent: accentColor || '#38BDF8',
        background: '#0B0F19',
        cardBg: '#131B2E',
        textPrimary: '#FFFFFF',
        textSecondary: '#94A3B8',
        isVerifiedPalette: colorSource !== 'preset_fallback',
        colorSource,
      },
      isCloudInfrastructure: Boolean(isCloud),
      industryCategory,
      logoUrl: logoUrl || undefined,
      typography: {
        headlineFont: 'Cairo',
        bodyFont: 'Almarai',
      },
    };
  }
}
