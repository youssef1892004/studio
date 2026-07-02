import { PostHog } from 'posthog-node';

let posthogClient: PostHog | null = null;

export function getPostHogClient(): PostHog {
  if (!posthogClient) {
    // Server-side traffic should bypass the reverse proxy to reduce latency and failure points.
    // We use a specific POSTHOG_SERVER_HOST or default to the official US ingestion endpoint.
    const host = process.env.POSTHOG_SERVER_HOST || "https://us.i.posthog.com";
    posthogClient = new PostHog(
      process.env.NEXT_PUBLIC_POSTHOG_KEY!,
      {
        host: host,
        flushAt: 1,
        flushInterval: 0,
      }
    );
  }
  return posthogClient;
}
