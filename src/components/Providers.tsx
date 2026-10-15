// src/components/Providers.tsx
'use client'
import posthog from 'posthog-js'
import { PostHogProvider } from 'posthog-js/react'
import { useAuth } from '@/contexts/AuthContext'
import { useEffect } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { getEnv } from '@/lib/env'
import { pageview } from '@/lib/meta-pixel'

// Init moved to PHProvider to avoid hydration mismatch by injecting scripts during render

export function PostHogPageview(): JSX.Element {
    const pathname = usePathname();
    const searchParams = useSearchParams();

    useEffect(() => {
        if (pathname) {
            let url = window.origin + pathname;
            if (searchParams && searchParams.toString()) {
                url = url + `? ${searchParams.toString()} `;
            }
            posthog.capture("$pageview", {
                $current_url: url,
            });
            pageview();
        }
    }, [pathname, searchParams]);

    return <></>;
}


export function PHProvider({ children }: { children: React.ReactNode }) {
    const { user } = useAuth()

    useEffect(() => {
        // Initialize PostHog client-side only
        // IMPORTANT: Use explicit process.env.NEXT_PUBLIC_* so Next.js Webpack can statically replace them at build time.
        // getEnv uses process.env[key] which breaks in browser (process is not defined) and misses build args.
        const key = process.env.NEXT_PUBLIC_POSTHOG_KEY || getEnv('NEXT_PUBLIC_POSTHOG_KEY');
        const host = process.env.NEXT_PUBLIC_POSTHOG_HOST || getEnv('NEXT_PUBLIC_POSTHOG_HOST') || "https://us.i.posthog.com";

        if (key && !posthog.__loaded) {
            posthog.init(key, {
                api_host: host === "https://api.muejam.com" ? "https://us.i.posthog.com" : host,
                ui_host: "https://us.posthog.com",
                debug: false,
                capture_pageview: false,
                loaded: (ph) => {
                    console.log('POSTHOG LOADED', ph);
                    console.log('POSTHOG DISTINCT ID', ph.get_distinct_id());
                }
            });
        }
    }, []);

    useEffect(() => {
        if (user) {
            posthog.identify(user.id, {
                email: user.email,
                name: user.displayName,
            })
        }
    }, [user])

    return <PostHogProvider client={posthog}>{children}</PostHogProvider>
}
