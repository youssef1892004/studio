# Super Admin rollout notes

Migration `008_single_super_admin_security_and_credits.sql` is a forward-only local artifact. It does not execute the bootstrap function, update user/role/subscription records, or configure Hasura metadata.

## Required environment variables

- `MFA_ENCRYPTION_KEY` — base64-encoded 32-byte AES-256-GCM key; store in the server secret manager and back it up under the existing key-rotation policy.
- `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD`, and optionally `MAIL_FROM` — configure a rotated SMTP credential for sign-in notices.

The repository previously contained an SMTP password in source. The mailer now reads configuration from the environment. Rotate the old SMTP credential before enabling notification delivery; no notification was sent during this implementation.

## Hasura metadata gate

Do not import `docs/current_live_metadata.json` as production metadata. It is a repository snapshot and does not match the read-only production audit. Before rollout, export the current production metadata and review it separately. The reviewed metadata must:

- Track `Voice_Studio.credit_wallets`, `credit_reservations`, and `credit_ledger` for the existing server read paths, with owner-filtered read access only where client reads are required. Mutations remain server SQL-function-only.
- Keep `auth.super_admin_entitlements`, `auth.super_admin_mfa`, and `auth.super_admin_audit_log` untracked or inaccessible to all client roles. Server access remains through the server-only Hasura admin secret.
- Remove `totp_secret`, `active_mfa_type`, and recovery/security material from public/user/author GraphQL permissions. Do not allow clients to write `default_role`, role membership, or MFA state.
- Confirm every existing `admin` permission and direct Hasura access path. Do not grant those permissions to other accounts as part of this change.

The checked-in snapshot currently includes sensitive `auth.users` columns such as `totp_secret`, `password_hash`, and `default_role` in public/user/author permission column lists. Because the live read-only metadata export did not match this snapshot, those permissions must be checked against a fresh live export before any metadata change is prepared or applied.

## Session revocation gate

The app rejects expired JWTs and rejects the fixed Super Admin ID unless the signed token contains TOTP assurance. Existing Hasura JWTs are stateless and cannot be revoked by this app change. Before enabling this flow, rotate the Hasura JWT signing key in Hasura and the app as one controlled change, or wait at least the maximum lifetime of every already-issued token (7 days). Key rotation invalidates existing user sessions and requires re-login.

## Controlled rollout order

1. Validate this migration against an isolated non-production copy of the production schema and current Hasura metadata. Do not use production for tests.
2. Back up production database and export current Hasura metadata.
3. Apply migration 008; never apply migration 007.
4. Verify the exact target ID/email and `email_verified` in a controlled operator session, then call `auth.bootstrap_muejam_super_admin` once as the database owner.
5. Apply reviewed Hasura metadata restrictions and track only required credit tables.
6. Configure `MFA_ENCRYPTION_KEY` and rotated `MAIL_*` values in the server secret manager.
7. Rotate the Hasura JWT signing secret to invalidate password-only legacy tokens, then deploy the app code.
8. Sign in as the target, enroll TOTP, store recovery codes securely, sign out, and sign in again with TOTP.
9. Run mocked-provider runtime checks and verify queue reservation, result persistence, billing telemetry, cancellation, and retry.
10. Enable the feature and monitor audit events, job failures, and credit ledger usage.

The checked-in metadata snapshot and current production audit are inconsistent. The exact production metadata patch and a real PostgreSQL/Hasura staging run remain required before production rollout.
