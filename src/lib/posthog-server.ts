import { PostHog } from 'posthog-node';

let posthogClient: PostHog | null = null;

export function getPostHogClient(): PostHog {
  if (!posthogClient) {
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
    
    // If key is missing or placeholder, return a dummy client to avoid crashing the server
    if (!key || key.includes('placeholder')) {
      console.warn("⚠️ PostHog Analytics is disabled: NEXT_PUBLIC_POSTHOG_KEY is missing or invalid.");
      // Return a proxy that safely ignores all method calls (e.g. posthog.capture)
      return new Proxy({}, {
        get: () => () => {}
      }) as unknown as PostHog;
    }

    // Server-side traffic should bypass the reverse proxy to reduce latency and failure points.
    // We use a specific POSTHOG_SERVER_HOST or default to the official US ingestion endpoint.
    const host = process.env.POSTHOG_SERVER_HOST || "https://us.i.posthog.com";
    posthogClient = new PostHog(
      key,
      {
        host: host,
        flushAt: 1,
        flushInterval: 0,
      }
    );
  }
  return posthogClient;
}
