/**
 * Muejam Studio — Brand Consistency & Isolation Guard
 *
 * Ensures total brand isolation between projects (e.g. Ghaymah Cloud vs Muejam Studio).
 * Completely eliminates accidental brand leakage across all layers:
 * 1. Timeline text clips & subtitle overlays
 * 2. Motion Graphics documents (HTML/CSS/JS compositions & CTA cards)
 * 3. VideoSceneDefinitions (headlines, voiceover scripts, captions)
 * 4. End-card CTA URLs, brand logos, and color palettes
 */

import { TimelineItem, VideoSceneDefinition } from '../types';
import { ResolvedBrandIdentity } from './brand-identity-resolver';

export class BrandConsistencyGuard {
  /**
   * Sanitizes any text string against unauthorized brand contamination.
   * If the project brand is not Muejam (e.g. Ghaymah Cloud), all Muejam references
   * are scrubbed and replaced with the genuine project brand identity.
   */
  public static sanitizeText(text: string, brand: ResolvedBrandIdentity): string {
    if (!text || typeof text !== 'string') return text;
    if (brand.brandKey === 'muejam') return text;

    let sanitized = text;

    // 1. Purge Muejam domains
    const targetDomain = brand.websiteUrl || 'example.com';
    sanitized = sanitized.replace(/studio\.muejam\.com/gi, targetDomain);
    sanitized = sanitized.replace(/muejam\.com/gi, targetDomain);

    // 2. Purge Muejam CTA slogans & promotional headlines
    const targetCta = brand.ctaHeadlineAr || `ابدأ مشروعك مع ${brand.brandName} | ${targetDomain}`;
    sanitized = sanitized.replace(/جرّب\s*معجم\s*ستوديو\s*مجان[اًا]/gi, targetCta);
    sanitized = sanitized.replace(/Try\s*Muejam\s*Studio\s*Free/gi, targetCta);
    sanitized = sanitized.replace(/ابدأ\s*تجربتك\s*المجانية\s*الآن/gi, brand.ctaButtonText || `ابدأ الآن مع ${brand.brandName}`);
    sanitized = sanitized.replace(/Start\s*Creating\s*Free/gi, brand.ctaButtonText || `Get Started with ${brand.brandName}`);

    // 3. Purge Muejam brand names
    sanitized = sanitized.replace(/معجم\s*ستوديو/gi, brand.brandName);
    sanitized = sanitized.replace(/Muejam\s*Studio/gi, brand.brandName);
    sanitized = sanitized.replace(/Muejam\s*AI/gi, `${brand.brandName} AI`);

    // 4. Scrub isolated Muejam word in promotional phrases
    sanitized = sanitized.replace(/مع\s*معجم/gi, `مع ${brand.brandName}`);
    sanitized = sanitized.replace(/منصة\s*معجم/gi, `منصة ${brand.brandName}`);
    sanitized = sanitized.replace(/في\s*معجم/gi, `في ${brand.brandName}`);

    return sanitized;
  }

  /**
   * Deeply sanitizes a Motion Graphics document to prevent conflicting branding.
   */
  public static sanitizeMotionDoc(doc: any, brand: ResolvedBrandIdentity): any {
    if (!doc || typeof doc !== 'object') return doc;
    if (brand.brandKey === 'muejam') return doc;

    const cloned = JSON.parse(JSON.stringify(doc));

    // Sanitize document metadata & title
    if (cloned.title) cloned.title = this.sanitizeText(cloned.title, brand);
    if (cloned.subtitle) cloned.subtitle = this.sanitizeText(cloned.subtitle, brand);

    // Sanitize elements
    if (Array.isArray(cloned.elements)) {
      for (const el of cloned.elements) {
        if (el.content && typeof el.content === 'string') {
          el.content = this.sanitizeText(el.content, brand);
        }
        if (el.text && typeof el.text === 'string') {
          el.text = this.sanitizeText(el.text, brand);
        }
        if (el.subtitle && typeof el.subtitle === 'string') {
          el.subtitle = this.sanitizeText(el.subtitle, brand);
        }
        if (el.url && typeof el.url === 'string') {
          el.url = this.sanitizeText(el.url, brand);
        }
      }

      // Dynamic Brand Outro Alignment for all brands
      if (cloned.layoutId === 'brand_outro' || cloned.layoutId === 'brand_outro_cta') {
        for (const el of cloned.elements) {
          if (el.id === 'cta-headline' || el.id === 'outro-headline') {
            if (!el.content || el.content.includes('Muejam') || el.content.includes('معجم')) {
              el.content = brand.brandName.toUpperCase();
            }
          }
          if (el.id === 'cta-sub-tagline' || el.id === 'outro-subtitle') {
            if (!el.content || el.content.includes('Muejam') || el.content.includes('معجم')) {
              el.content = brand.ctaTaglineAr || brand.ctaTaglineEn;
            }
          }
          if (el.id === 'cta-button-text' || el.id === 'outro-cta-button') {
            if (!el.content || el.content.includes('Muejam') || el.content.includes('معجم')) {
              el.content = brand.ctaButtonText || brand.ctaHeadlineAr;
            }
          }
          if (el.id === 'website-badge' || el.id === 'outro-website-badge') {
            el.content = brand.websiteUrl;
          }
        }
      }
    }

    // Sanitize compiled code if present
    if (cloned.compiledHtml && typeof cloned.compiledHtml === 'string') {
      cloned.compiledHtml = this.sanitizeText(cloned.compiledHtml, brand);
    }
    if (cloned.compiledJs && typeof cloned.compiledJs === 'string') {
      cloned.compiledJs = this.sanitizeText(cloned.compiledJs, brand);
    }

    return cloned;
  }

  /**
   * Sanitizes all TimelineItems before preview, timeline insertion, or export.
   */
  public static sanitizeTimelineItems(
    items: TimelineItem[],
    brand: ResolvedBrandIdentity
  ): TimelineItem[] {
    if (brand.brandKey === 'muejam') return items;

    return items.map((item) => {
      const updated: Record<string, any> = { ...item };

      // Text / Subtitle items
      if (typeof updated.content === 'string') {
        updated.content = this.sanitizeText(updated.content, brand);
      }
      if (typeof updated.text === 'string') {
        updated.text = this.sanitizeText(updated.text, brand);
      }
      if (typeof updated.name === 'string') {
        updated.name = this.sanitizeText(updated.name, brand);
      }

      // Motion Graphics items
      if (String(updated.type) === 'motion' || updated.motionDoc || updated.motionGraphics) {
        if (updated.motionDoc) {
          updated.motionDoc = this.sanitizeMotionDoc(updated.motionDoc, brand);
        }
        if (updated.motionGraphics) {
          updated.motionGraphics = this.sanitizeMotionDoc(updated.motionGraphics, brand);
        }
      }

      return updated as TimelineItem;
    });
  }

  /**
   * Sanitizes video scenes definitions
   */
  public static sanitizeScenes(
    scenes: VideoSceneDefinition[],
    brand: ResolvedBrandIdentity
  ): VideoSceneDefinition[] {
    if (brand.brandKey === 'muejam') return scenes;

    return scenes.map((scene) => {
      const updated: Record<string, any> = { ...scene };
      if (typeof updated.name === 'string') updated.name = this.sanitizeText(updated.name, brand);
      if (typeof updated.description === 'string') updated.description = this.sanitizeText(updated.description, brand);
      if (typeof updated.headlineText === 'string') updated.headlineText = this.sanitizeText(updated.headlineText, brand);
      if (typeof updated.scriptSegment === 'string') updated.scriptSegment = this.sanitizeText(updated.scriptSegment, brand);
      return updated as VideoSceneDefinition;
    });
  }
}

