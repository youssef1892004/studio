import { getPostHogClient } from '@/lib/posthog-server';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const dns = await import('node:dns');
      dns.setDefaultResultOrder('ipv4first');
    } catch {
      // Ignore if not supported
    }

    const posthog = getPostHogClient();
    posthog.capture({
      distinctId: 'system',
      event: 'backend_started'
    });
  }
}
