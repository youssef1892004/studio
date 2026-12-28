/**
 * Isolated Feature Flag & Nav Metadata for the Video Studio / Voice-Led Demo Surface (/demo)
 *
 * Completely independent of Classic Director and Creative Brain workflows.
 */
export const VOICE_LED_DEMO_ENV_PUBLIC = 'NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO';
export const VOICE_LED_DEMO_ENV_SERVER = 'ENABLE_VOICE_LED_DEMO';

export const VIDEO_STUDIO_LABELS = {
  ar: 'استوديو الفيديو',
  en: 'Video Studio',
} as const;

export function getVideoStudioLabel(locale?: string | null): string {
  return locale === 'ar' ? VIDEO_STUDIO_LABELS.ar : VIDEO_STUDIO_LABELS.en;
}

export function getVideoStudioHref(locale?: string | null): string {
  const safeLocale = locale === 'en' ? 'en' : 'ar';
  return `/${safeLocale}/demo`;
}

export function isVoiceLedDemoSurfaceEnabled(): boolean {
  const pub = process.env.NEXT_PUBLIC_ENABLE_VOICE_LED_DEMO;
  if (pub === 'false' || pub === '0') return false;
  if (typeof process !== 'undefined' && process.env) {
    const srv = process.env.ENABLE_VOICE_LED_DEMO;
    if (srv === 'false' || srv === '0') return false;
  }
  return true;
}
