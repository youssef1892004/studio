# Super Admin staging readiness audit

Audit date: 2026-12-06. Production checks used only Hasura metadata export, `/v1/version`, and PostgreSQL `SELECT` statements sent with `read_only: true`. No metadata, records, roles, credits, secrets, or migrations were changed.

## Findings

- Hasura is reachable and reports `v2.35.1`; the connected PostgreSQL is `17.12`.
- Current metadata has one `default` PostgreSQL source and 70 tracked tables. The repository snapshot in `docs/current_live_metadata.json` has 50 tables and is not the current metadata.
- Current database roles are `admin`, `anonymous`, `author`, `me`, and `user`. Current metadata has permissions for `user`, `public`, `author`, and `sub_admin`. There are no metadata permissions for `admin`; `sub_admin` is not present in `auth.roles` or `auth.user_roles`.
- The `user` role has 25 select, 9 insert, 7 update, and 6 delete table permissions. Its Studio reads include `Asset`, `blocks`, `effects`, `projects`, `subscriptions`, `usage_logs`, `user_limits`, session tables, `voices`, and YouTube tables. Writes are defined on a smaller subset, with the current owner filters preserved. `sub_admin` has 8 select, 3 insert, 5 update, and 3 delete permissions, all on auth pending registrations or `libaray` tables; do not copy this unrelated permission bundle to the new role.
- `auth.users`, `auth.user_roles`, and `auth.user_security_keys` are tracked, but the current metadata gives them no select/insert/update/delete permissions. This currently protects `password_hash`, `totp_secret`, `active_mfa_type`, `webauthn_current_challenge`, and `default_role` from Hasura role access. The repository snapshot is stale and shows these fields exposed to public/user/author roles; do not import it.
- Current production tracks `Voice_Studio.subscriptions`, `user_limits`, and `transcription_usage`. It does not contain or track `credit_wallets`, `credit_reservations`, `credit_ledger`, or Super Admin MFA/entitlement tables. There are no tracked SQL functions. The SQL functions currently present include the user-limit and transcription functions, but no credit reservation/settlement functions.
- The exact target account still resolves to one row with the supplied immutable ID, verified email, `disabled = false`, and default role `admin`.
- The `auth.migrations` records are Hasura Auth migrations, not this repository's SQL migration history. The checked schema/functions show that migration 008 and migration 007 are not applied. `hdb_catalog` has no SQL migration-history table.
- The app-side JWT configuration is present and uses `HS256`; key material is intentionally omitted. No issuer or custom claims namespace is configured in that JSON. The app issues Hasura claims under the standard `https://hasura.io/jwt/claims` namespace. The server-side Hasura configuration itself was not exported by the metadata API, so verify that it uses the matching HS256 key before rotation.

## Migration 008 review

The migration uses PostgreSQL 17-supported constructs: transactional DDL, `CREATE TABLE/INDEX IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, identity columns, `NOT VALID` constraints followed by validation, `FOR UPDATE`, and `FOR UPDATE SKIP LOCKED`. It is wrapped in `BEGIN`/`COMMIT`; a failing statement aborts the transaction. `pgcrypto` is required by the extension declaration; the existing auth schema also depends on the already-installed `citext` type.

Identity binding is fixed to the supplied UUID and normalized email. The entitlement table has a singleton unique index and a fixed-identity check. Bootstrap checks the live user's email, `email_verified`, and that the normalized email resolves to exactly one row. It does not run automatically. The function's execute permission is revoked from `PUBLIC`; the operator must run it as the database owner during a later authorized rollout.

The migration creates no entitlement row, role membership, user update, subscription update, or credit grant. It does not modify migration 007. Super Admin reservations use `billing_mode='entitlement'`, do not update a wallet, and still write reservation/ledger/usage audit records. Normal accounts retain row-locked wallet reservation and idempotent settlement/release. Credit tables are linked to `auth.users` and orphaned legacy rows cause FK validation to fail and roll back the migration.

Dependencies confirmed in production include `auth.users` (`id`, `email`, `email_verified`, `disabled`, `default_role`), `auth.user_roles`, `Voice_Studio.projects`, `user_limits`, and `transcription_usage`. The migration also requires the `auth` and `Voice_Studio` schemas, `citext`, and permission to create `pgcrypto`, tables, functions, triggers, and indexes. Production currently has `pgcrypto`, `citext`, and `uuid-ossp` installed. It does not track any new table or function in Hasura metadata.

Remaining SQL validation must happen on an isolated PostgreSQL 17 staging database. In particular, validate the migration against existing row data before deployment. `recover_stale_credit_reservations(p_timeout_minutes)` currently retains the historical signature but does not use that argument; reservations are instead expired through each row's `expires_at`. The SQL reservation function is not idempotent by `reference_id`; duplicate protection continues to depend on the existing queue/API idempotency layer and must be included in staging concurrency checks.

## Hasura metadata change proposal (not applied)

1. Preserve current role/table permissions; do not import the repository snapshot or copy the `sub_admin` permission set.
2. Add a `super_admin` Hasura role to the reviewed live metadata. The local MFA completion code adds this role only to the signed JWT after successful TOTP/recovery verification for the bootstrapped identity. Do not add it to normal user role membership or `auth.user_roles`.
3. Give `super_admin` only the reviewed Muejam Studio feature permissions needed by the application. Start with the existing `user` permissions and retain their owner filters for user-owned projects/assets. Add only individually reviewed Studio admin operations. Do not infer broad permissions from the unrelated `sub_admin` library permissions.
4. Track `Voice_Studio.credit_wallets`, `credit_reservations`, and `credit_ledger` only as needed by current GraphQL read paths. Any user-role reads must filter on `user_id = X-Hasura-User-Id`; do not allow client insert/update/delete. The app's SQL functions remain server-only.
5. Leave `auth.super_admin_entitlements`, `auth.super_admin_mfa`, and `auth.super_admin_audit_log` untracked and inaccessible to every client role. Keep `auth.users`, `auth.user_roles`, `auth.user_security_keys`, and refresh-token permissions restricted as in the current live export. Never expose `password_hash`, TOTP ciphertext, recovery hashes, or encryption data.
6. Export the reviewed metadata and run Hasura consistency checks in staging before any production metadata import.

The current metadata has no `admin` permissions and no `super_admin` role, even though the target's auth default role is `admin`. Therefore the new local Super Admin session defaults to the signed `super_admin` role. Deployment is blocked until that exact metadata role is created and validated in staging.

## Required secrets

Configured in the loaded local `.env`/`.env.local` configuration (presence only; values not inspected in output): `HASURA_GRAPHQL_URL`, `NEXT_PUBLIC_HASURA_GRAPHQL_URL`, `HASURA_ADMIN_SECRET`, and `HASURA_GRAPHQL_JWT_SECRET`.

Missing/unconfigured:

- `MFA_ENCRYPTION_KEY` (required; base64 encoding of 32 random bytes)
- `MAIL_HOST` (required for login notice delivery)
- `MAIL_USER` (required for login notice delivery)
- `MAIL_PASSWORD` (required for login notice delivery)
- `MAIL_PORT` (optional; defaults to 465)
- `MAIL_SECURE` (optional; defaults to secure TLS)
- `MAIL_FROM` (optional; defaults to `MAIL_USER`)

No notification email was sent. Rotate the former SMTP credential that had been hardcoded in source before configuring the new mail variables.

## JWT rotation and invalidation

The app currently signs with HS256. Regular sessions have a seven-day expiry; Super Admin sessions expire after 12 hours; password-verified pre-auth challenges expire after five minutes. `server-auth`, project ownership checks, API routes, payment auth, the GraphQL proxy, and Hasura clients depend on signed sessions. The browser persists the access token in local storage and also receives an HTTP-only cookie.

For staging, rotate to a staging-only signing key and verify that both Hasura and the app agree on HS256 and the standard Hasura claims namespace. Confirm that prior tokens are rejected by Hasura and app APIs, including direct GraphQL requests.

For production, after explicit authorization:

1. Back up the current signing configuration securely in the secret manager; never put it in logs or a report.
2. Schedule a brief maintenance window and stop new login/session issuance.
3. Deploy the reviewed metadata and migration prerequisites, then deploy the MFA-aware app configured with a newly generated key while Hasura is switched to the same key in the same cutover window.
4. Resume traffic. All existing tokens signed with the old key must fail at Hasura; users will be forced to log in again. The target must complete TOTP before receiving the `super_admin` role claim.
5. Test old-token rejection, expired-token rejection, regular-user login, target password-only challenge, target MFA completion, and access to allowed Studio tables.
6. Retire the old key only after verification.

If cutover fails, return to maintenance mode. Do not restore the old key, because doing so would make old tokens valid again. Roll forward or perform another coordinated cutover using a fresh replacement key and the last MFA-aware app build. Before migration 008 commits, transaction failure should roll all migration DDL back. After it commits, prefer a forward fix; restore the database backup only if no post-migration writes need preservation. Do not drop audit or billing history as a rollback shortcut.

## Staging requirements

- Isolated hosted PostgreSQL 17 and Hasura v2.35.1 (or an explicitly verified compatible version), with a separate database, admin secret, JWT key, and Hasura metadata. Do not duplicate production data; use schema-only setup and synthetic accounts/projects/jobs.
- Required existing schemas/tables and auth fields listed above, plus the durable queue tables used by migrations 002/003/006. Apply approved baseline migrations only; never apply 007.
- A staging-only `MFA_ENCRYPTION_KEY`; separate app/Hasura JWT signing key; separate `HASURA_ADMIN_SECRET`; and a non-production mail sink or mocked mail transport. No production credentials or live email.
- Mocked AI providers and a dedicated non-production object-storage bucket for checkpoint/result persistence. No paid providers.
- Concurrent tests using separate database connections for wallet reservation, entitlement reservations, TOTP replay, retry, cancellation, settlement, and restart recovery.
- Hasura metadata import/export and consistency validation, including checks that sensitive auth/MFA tables are not client-visible and that the `super_admin` role can access only approved Studio features.

## Production rollout order

1. Complete staging validation and review SQL/metadata diffs.
2. Take a production database backup and export current Hasura metadata.
3. Apply migration 008 only after explicit authorization; do not apply 007.
4. Verify the exact target identity and uniqueness, then call the revoked bootstrap function as the database owner.
5. Apply reviewed metadata changes: track credit reads, keep MFA tables private, and add the gated `super_admin` role.
6. Configure MFA encryption and rotated SMTP secrets; rotate the old SMTP credential first.
7. In a maintenance window, cut over Hasura and app JWT keys together and deploy the MFA-aware app.
8. Complete target TOTP enrollment, sign out, then verify a fresh TOTP login and one-time recovery-code behavior.
9. Run non-paid controlled checks for sync billing, durable job processing, cancellation/retry, telemetry, and cross-instance result retrieval.
10. Enable the feature and monitor auth audit events, job failures, reservation/settlement records, and SMTP delivery.

## Rollback and blockers

- No production state was changed. Migration 008, metadata proposal, and JWT rotation were not applied.
- There is no staging Hasura/PostgreSQL connection configured in this workspace. No migration or controlled runtime test has been executed against a database.
- The production metadata snapshot differs from the repository snapshot; only a fresh live export is suitable as the basis for a metadata patch.
- Production lacks the credit tables/functions required by existing code. Migration 008 and Hasura tracking must be validated together before deployment.
- `super_admin` permissions are not present in current Hasura metadata. Do not deploy the new role claim before the reviewed metadata is ready.
- `MFA_ENCRYPTION_KEY` and the new mail configuration are missing. The former inline SMTP credential needs rotation.
- Legacy production JWTs remain valid until expiry or coordinated key rotation; no key was rotated in this audit.
