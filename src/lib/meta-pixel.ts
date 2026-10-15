export const FB_PIXEL_ID = process.env.NEXT_PUBLIC_FACEBOOK_PIXEL_ID || '1689696086057369';

declare global {
  interface Window {
    fbq?: (...args: any[]) => void;
    _fbq?: any;
  }
}

/**
 * Tracks a PageView event in Meta (Facebook) Pixel.
 */
export const pageview = () => {
  if (typeof window !== 'undefined' && window.fbq) {
    window.fbq('track', 'PageView');
  }
};

/**
 * Tracks custom or standard events in Meta Pixel.
 * Examples:
 * fbEvent('Lead', { content_name: 'Contact Form' })
 * fbEvent('CompleteRegistration', { status: 'success' })
 * fbEvent('InitiateCheckout', { value: 10, currency: 'USD' })
 * fbEvent('Purchase', { value: 29, currency: 'USD' })
 */
export const fbEvent = (name: string, options: Record<string, any> = {}) => {
  if (typeof window !== 'undefined' && window.fbq) {
    window.fbq('track', name, options);
  }
};

/**
 * Tracks custom (non-standard) events in Meta Pixel.
 */
export const fbCustomEvent = (name: string, options: Record<string, any> = {}) => {
  if (typeof window !== 'undefined' && window.fbq) {
    window.fbq('trackCustom', name, options);
  }
};
