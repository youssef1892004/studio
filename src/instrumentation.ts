import { getPostHogClient } from '@/lib/posthog-server';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const posthog = getPostHogClient();
    posthog.capture({
      distinctId: 'system',
      event: 'backend_started'
    });
  }
}
