<wizard-report>
# PostHog post-wizard report

The wizard has completed a deep integration of PostHog analytics into the Studio project. The integration covers both client-side and server-side event tracking across the full user journey — from registration and login through project creation, TTS generation, video rendering, and subscription payments.

## Summary of changes

- **`src/lib/posthog-server.ts`** (new): Server-side PostHog client using `posthog-node`. Singleton pattern with `flushAt: 1` and `flushInterval: 0` for immediate event delivery in serverless API routes.
- **`src/components/auth/AuthForm.tsx`**: Added `user_logged_in` capture after successful login, and `posthog.identify()` + `user_signed_up` capture after OTP verification completes.
- **`src/app/checkout/page.tsx`**: Added `checkout_initiated` capture inside `handlePayment` with plan and payment method properties.
- **`src/app/projects/ProjectsClient.tsx`**: Added `project_created` after a new project is inserted, and `project_deleted` after a project is removed.
- **`src/components/studio/StudioPageClient.tsx`**: Added `tts_generation_started` when batch TTS generation begins, `tts_generation_completed` with success/error counts when it finishes, `project_file_exported` on `.muejam` file download, and `project_file_imported` on file import.
- **`src/app/api/payments/paymob-callback/route.ts`**: Added server-side `payment_completed` (with user ID as distinct ID) and `payment_failed` events triggered by the Paymob webhook.
- **`src/app/api/tts/create/route.ts`**: Added server-side `tts_job_created` event after a TTS job is successfully submitted.
- **`src/app/api/render/route.ts`**: Added server-side `video_render_started` event when a video render is initiated.
- **`.env.local`**: Set `NEXT_PUBLIC_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_HOST` environment variables.
- **`package.json`**: Added `posthog-node` dependency for server-side event tracking.

## Events instrumented

| Event | Description | File |
|---|---|---|
| `user_logged_in` | User successfully logs in via email/password | `src/components/auth/AuthForm.tsx` |
| `user_signed_up` | User completes OTP verification and activates their account | `src/components/auth/AuthForm.tsx` |
| `project_created` | User creates a new studio project | `src/app/projects/ProjectsClient.tsx` |
| `project_deleted` | User deletes a studio project | `src/app/projects/ProjectsClient.tsx` |
| `checkout_initiated` | User clicks pay on the checkout page | `src/app/checkout/page.tsx` |
| `payment_completed` | Paymob webhook confirms a successful payment (server-side) | `src/app/api/payments/paymob-callback/route.ts` |
| `payment_failed` | Paymob webhook confirms a failed payment (server-side) | `src/app/api/payments/paymob-callback/route.ts` |
| `tts_generation_started` | User initiates TTS audio generation for blocks | `src/components/studio/StudioPageClient.tsx` |
| `tts_generation_completed` | TTS batch generation finishes (with success/error counts) | `src/components/studio/StudioPageClient.tsx` |
| `tts_job_created` | TTS job successfully submitted to the TTS API (server-side) | `src/app/api/tts/create/route.ts` |
| `video_render_started` | User initiates a video render (server-side) | `src/app/api/render/route.ts` |
| `project_file_exported` | User exports project as a `.muejam` file | `src/components/studio/StudioPageClient.tsx` |
| `project_file_imported` | User imports a `.muejam` project file | `src/components/studio/StudioPageClient.tsx` |

## Suggested PostHog insights

To build an "Analytics basics" dashboard, create the following insights in PostHog:

1. **Signup → Project conversion funnel** — Funnel: `user_signed_up` → `project_created` → `tts_generation_started`
2. **Payment conversion funnel** — Funnel: `checkout_initiated` → `payment_completed`
3. **TTS generation volume** — Trend: `tts_generation_started` over time, broken down by `block_count`
4. **Payment success vs failure** — Breakdown: `payment_completed` vs `payment_failed` counts
5. **Active users by project action** — Trend: unique users performing `project_created` + `project_deleted` per week

## Next steps

Build the recommended insights above in your PostHog project at:
https://us.posthog.com/project/381768

### Agent skill

We've left an agent skill folder in your project at `.claude/skills/integration-nextjs-app-router/`. You can use this context for further agent development when using Claude Code. This will help ensure the model provides the most up-to-date approaches for integrating PostHog.

</wizard-report>
