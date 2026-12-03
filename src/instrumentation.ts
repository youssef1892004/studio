import { getPostHogClient } from '@/lib/posthog-server';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const dns = await import('node:dns');
      dns.setDefaultResultOrder('ipv4first');
    } catch {
      // Ignore if not supported
    }

    try {
      const { installHasuraFetchInterceptor } = await import('@/server/hasura-http');
      installHasuraFetchInterceptor();
    } catch (err) {
      console.warn('[Instrumentation] Failed to install Hasura fetch interceptor:', err);
    }

    const posthog = getPostHogClient();
    posthog.capture({
      distinctId: 'system',
      event: 'backend_started'
    });

    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      try {
        const { CreationJobRunner } = await import('@/server/creation-chat/CreationJobRunner');
        CreationJobRunner.ensureStarted();
      } catch (err) {
        console.warn('[Instrumentation] Failed to bootstrap CreationJobRunner:', err);
      }
    }
  }
}
