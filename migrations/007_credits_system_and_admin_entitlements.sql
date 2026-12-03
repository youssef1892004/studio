-- Migration: 007_credits_system_and_admin_entitlements.sql
-- Description:
--   1. Creates Voice_Studio credit system tables (credit_wallets, credit_ledger, credit_reservations)
--      and atomic PL/pgSQL functions (reserve_credits, settle_credits, release_credits,
--      recover_stale_credit_reservations).
--   2. Recognizes verified admin accounts (auth.users.default_role = 'admin' or auth.user_roles = 'admin')
--      across credit reservations, project limits, and transcription limits while preserving full
--      reservation + ledger auditability and strict limits for non-admin users.
--   3. Provisions full admin entitlements for youssef@muejam.com on production Hasura.

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Credit Wallets Table (named unique constraint matches Hasura GraphQL credit_wallets_user_id_period_key)
CREATE TABLE IF NOT EXISTS "Voice_Studio"."credit_wallets" (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    plan VARCHAR(50) NOT NULL DEFAULT 'free',
    monthly_credits INTEGER NOT NULL DEFAULT 100,
    used_credits INTEGER NOT NULL DEFAULT 0,
    reserved_credits INTEGER NOT NULL DEFAULT 0,
    period DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT credit_wallets_user_id_period_key UNIQUE (user_id, period)
);

CREATE INDEX IF NOT EXISTS idx_credit_wallets_user_period
    ON "Voice_Studio"."credit_wallets"(user_id, period);

-- 2. Credit Ledger Table
CREATE TABLE IF NOT EXISTS "Voice_Studio"."credit_ledger" (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    operation VARCHAR(100) NOT NULL,
    entry_type VARCHAR(30) NOT NULL,
    credits INTEGER NOT NULL,
    reference_id UUID NULL,
    metadata JSONB NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_created
    ON "Voice_Studio"."credit_ledger"(user_id, created_at DESC);

-- 3. Credit Reservations Table
CREATE TABLE IF NOT EXISTS "Voice_Studio"."credit_reservations" (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    operation VARCHAR(100) NOT NULL,
    reserved_credits INTEGER NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'reserved',
    reference_id UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    settled_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_credit_reservations_user_status
    ON "Voice_Studio"."credit_reservations"(user_id, status);

-- 4. Authoritative Admin Role Helper
CREATE OR REPLACE FUNCTION "Voice_Studio".is_admin_user(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM auth.users u
         WHERE u.id = p_user_id
           AND (
               u.default_role = 'admin'
               OR EXISTS (
                   SELECT 1
                     FROM auth.user_roles r
                    WHERE r.user_id = u.id
                      AND r.role = 'admin'
               )
           )
    );
$$;

-- 5. Atomic Credit Reservation Function (preserves custom & admin allocations under row lock)
CREATE OR REPLACE FUNCTION "Voice_Studio".reserve_credits(
    p_user_id UUID,
    p_period DATE,
    p_plan VARCHAR(50),
    p_monthly_credits INT,
    p_operation VARCHAR(100),
    p_requested_credits INT,
    p_reference_id UUID DEFAULT NULL,
    p_timeout_minutes INT DEFAULT 15
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    v_is_admin BOOLEAN;
    v_effective_plan VARCHAR(50);
    v_seed_monthly INT;
    v_wallet RECORD;
    v_effective_total INT;
    v_reservation_id UUID;
    v_remaining INT;
BEGIN
    v_is_admin := "Voice_Studio".is_admin_user(p_user_id);
    v_effective_plan := CASE WHEN v_is_admin THEN 'admin' ELSE COALESCE(NULLIF(p_plan, ''), 'free') END;
    v_seed_monthly := CASE WHEN v_is_admin THEN GREATEST(p_monthly_credits, 1000000) ELSE GREATEST(0, p_monthly_credits) END;

    INSERT INTO "Voice_Studio"."credit_wallets" (
        user_id, period, plan, monthly_credits, used_credits, reserved_credits
    )
    VALUES (
        p_user_id, p_period, v_effective_plan, v_seed_monthly, 0, 0
    )
    ON CONFLICT (user_id, period) DO NOTHING;

    SELECT *
      INTO v_wallet
      FROM "Voice_Studio"."credit_wallets"
     WHERE user_id = p_user_id AND period = p_period
     FOR UPDATE;

    -- Ensure admin accounts always retain full admin ceiling even across new monthly periods
    IF v_is_admin AND v_wallet.monthly_credits < 1000000 THEN
        UPDATE "Voice_Studio"."credit_wallets"
           SET plan = 'admin',
               monthly_credits = 1000000,
               updated_at = NOW()
         WHERE user_id = p_user_id AND period = p_period
        RETURNING * INTO v_wallet;
    END IF;

    v_effective_total := v_wallet.used_credits + v_wallet.reserved_credits;

    IF NOT v_is_admin AND (v_effective_total + p_requested_credits) > v_wallet.monthly_credits THEN
        v_remaining := GREATEST(0, v_wallet.monthly_credits - v_effective_total);
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'CREDITS_LIMIT_REACHED',
            'monthly_credits', v_wallet.monthly_credits,
            'used_credits', v_wallet.used_credits,
            'reserved_credits', v_wallet.reserved_credits,
            'remaining_credits', v_remaining
        );
    END IF;

    -- If an admin exceeds 1M in a single month, auto-expand ceiling so accounting stays non-negative
    IF v_is_admin AND (v_effective_total + p_requested_credits) > v_wallet.monthly_credits THEN
        UPDATE "Voice_Studio"."credit_wallets"
           SET monthly_credits = v_effective_total + p_requested_credits + 1000000,
               updated_at = NOW()
         WHERE user_id = p_user_id AND period = p_period
        RETURNING * INTO v_wallet;
    END IF;

    UPDATE "Voice_Studio"."credit_wallets"
       SET reserved_credits = reserved_credits + p_requested_credits,
           updated_at = NOW()
     WHERE user_id = p_user_id AND period = p_period;

    INSERT INTO "Voice_Studio"."credit_reservations" (
        user_id, operation, reserved_credits, status, reference_id, expires_at
    )
    VALUES (
        p_user_id,
        p_operation,
        p_requested_credits,
        'reserved',
        p_reference_id,
        NOW() + (GREATEST(1, p_timeout_minutes) || ' minutes')::INTERVAL
    )
    RETURNING id INTO v_reservation_id;

    INSERT INTO "Voice_Studio"."credit_ledger" (
        user_id, operation, entry_type, credits, reference_id
    )
    VALUES (
        p_user_id, p_operation, 'reserve', p_requested_credits, v_reservation_id
    );

    v_remaining := GREATEST(0, v_wallet.monthly_credits - (v_effective_total + p_requested_credits));

    RETURN jsonb_build_object(
        'allowed', true,
        'reason', 'ALLOWED',
        'reservation_id', v_reservation_id,
        'monthly_credits', v_wallet.monthly_credits,
        'used_credits', v_wallet.used_credits,
        'reserved_credits', v_wallet.reserved_credits + p_requested_credits,
        'remaining_credits', v_remaining,
        'warning', CASE
            WHEN v_is_admin THEN false
            WHEN v_wallet.monthly_credits <= 0 THEN true
            ELSE ((v_effective_total + p_requested_credits)::float / v_wallet.monthly_credits) >= 0.8
        END
    );
END;
$$;

-- 6. Atomic Credit Settlement Function (Idempotent)
CREATE OR REPLACE FUNCTION "Voice_Studio".settle_credits(
    p_reservation_id UUID,
    p_actual_credits INT,
    p_metadata JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    v_res RECORD;
    v_period DATE;
BEGIN
    SELECT *
      INTO v_res
      FROM "Voice_Studio"."credit_reservations"
     WHERE id = p_reservation_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_FOUND');
    END IF;

    IF v_res.status = 'settled' THEN
        RETURN jsonb_build_object('success', true, 'idempotent', true);
    END IF;
    IF v_res.status = 'released' THEN
        RETURN jsonb_build_object('success', false, 'reason', 'RESERVATION_RELEASED');
    END IF;

    v_period := DATE_TRUNC('month', v_res.created_at)::DATE;

    UPDATE "Voice_Studio"."credit_reservations"
       SET status = 'settled',
           settled_at = NOW()
     WHERE id = p_reservation_id;

    UPDATE "Voice_Studio"."credit_wallets"
       SET reserved_credits = GREATEST(0, reserved_credits - v_res.reserved_credits),
           used_credits = used_credits + GREATEST(0, p_actual_credits),
           updated_at = NOW()
     WHERE user_id = v_res.user_id AND period = v_period;

    INSERT INTO "Voice_Studio"."credit_ledger" (
        user_id, operation, entry_type, credits, reference_id, metadata
    )
    VALUES (
        v_res.user_id, v_res.operation, 'consume', GREATEST(0, p_actual_credits), p_reservation_id, p_metadata
    );

    RETURN jsonb_build_object('success', true);
END;
$$;

-- 7. Atomic Credit Release Function (Idempotent)
CREATE OR REPLACE FUNCTION "Voice_Studio".release_credits(
    p_reservation_id UUID,
    p_reason VARCHAR(100) DEFAULT 'failed'
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    v_res RECORD;
    v_period DATE;
BEGIN
    SELECT *
      INTO v_res
      FROM "Voice_Studio"."credit_reservations"
     WHERE id = p_reservation_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_FOUND');
    END IF;

    IF v_res.status = 'released' THEN
        RETURN jsonb_build_object('success', true, 'idempotent', true);
    END IF;
    IF v_res.status = 'settled' THEN
        RETURN jsonb_build_object('success', false, 'reason', 'RESERVATION_SETTLED');
    END IF;

    v_period := DATE_TRUNC('month', v_res.created_at)::DATE;

    UPDATE "Voice_Studio"."credit_reservations"
       SET status = 'released',
           settled_at = NOW()
     WHERE id = p_reservation_id;

    UPDATE "Voice_Studio"."credit_wallets"
       SET reserved_credits = GREATEST(0, reserved_credits - v_res.reserved_credits),
           updated_at = NOW()
     WHERE user_id = v_res.user_id AND period = v_period;

    INSERT INTO "Voice_Studio"."credit_ledger" (
        user_id, operation, entry_type, credits, reference_id, metadata
    )
    VALUES (
        v_res.user_id,
        v_res.operation,
        'release',
        v_res.reserved_credits,
        p_reservation_id,
        jsonb_build_object('reason', p_reason)
    );

    RETURN jsonb_build_object('success', true);
END;
$$;

-- 8. Stale Credit Reservation Recovery Function
CREATE OR REPLACE FUNCTION "Voice_Studio".recover_stale_credit_reservations(
    p_timeout_minutes INT DEFAULT 5
)
RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
    v_rec RECORD;
    v_count INT := 0;
BEGIN
    FOR v_rec IN
        SELECT *
          FROM "Voice_Studio"."credit_reservations"
         WHERE status = 'reserved' AND expires_at < NOW()
         FOR UPDATE SKIP LOCKED
    LOOP
        PERFORM "Voice_Studio".release_credits(v_rec.id, 'stale_timeout');
        v_count := v_count + 1;
    END LOOP;
    RETURN v_count;
END;
$$;

-- 9. Admin-aware User Project & Transcription Limits
CREATE OR REPLACE FUNCTION "Voice_Studio".get_user_limits(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    v_is_admin BOOLEAN;
    v_max_projects INT := 3;
    v_current_projects INT := 0;
    v_max_transcriptions INT := 3;
    v_used_transcriptions INT := 0;
BEGIN
    v_is_admin := "Voice_Studio".is_admin_user(p_user_id);

    INSERT INTO "Voice_Studio".user_limits (user_id, max_projects, max_transcriptions, used_transcriptions)
    VALUES (
        p_user_id,
        CASE WHEN v_is_admin THEN 999999 ELSE 3 END,
        CASE WHEN v_is_admin THEN 999999 ELSE 3 END,
        0
    )
    ON CONFLICT (user_id) DO NOTHING;

    SELECT max_projects, max_transcriptions, used_transcriptions
      INTO v_max_projects, v_max_transcriptions, v_used_transcriptions
      FROM "Voice_Studio".user_limits
     WHERE user_id = p_user_id;

    IF v_is_admin THEN
        v_max_projects := GREATEST(COALESCE(v_max_projects, 0), 999999);
        v_max_transcriptions := GREATEST(COALESCE(v_max_transcriptions, 0), 999999);
    END IF;

    SELECT COUNT(*)
      INTO v_current_projects
      FROM "Voice_Studio".projects
     WHERE user_id = p_user_id;

    RETURN jsonb_build_object(
        'user_id', p_user_id,
        'projects', jsonb_build_object(
            'max', v_max_projects,
            'used', v_current_projects,
            'remaining', GREATEST(0, v_max_projects - v_current_projects),
            'allowed', v_is_admin OR (v_current_projects < v_max_projects)
        ),
        'transcriptions', jsonb_build_object(
            'max', v_max_transcriptions,
            'used', v_used_transcriptions,
            'remaining', GREATEST(0, v_max_transcriptions - v_used_transcriptions),
            'allowed', v_is_admin OR (v_used_transcriptions < v_max_transcriptions)
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION "Voice_Studio".check_and_reserve_transcription(
    p_user_id UUID,
    p_provider TEXT DEFAULT 'runpod'::text
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
    v_is_admin BOOLEAN;
    v_max_transcriptions INT := 3;
    v_used_transcriptions INT := 0;
    v_usage_id UUID;
BEGIN
    v_is_admin := "Voice_Studio".is_admin_user(p_user_id);

    INSERT INTO "Voice_Studio".user_limits (user_id, max_projects, max_transcriptions, used_transcriptions)
    VALUES (
        p_user_id,
        CASE WHEN v_is_admin THEN 999999 ELSE 3 END,
        CASE WHEN v_is_admin THEN 999999 ELSE 3 END,
        0
    )
    ON CONFLICT (user_id) DO NOTHING;

    SELECT max_transcriptions, used_transcriptions
      INTO v_max_transcriptions, v_used_transcriptions
      FROM "Voice_Studio".user_limits
     WHERE user_id = p_user_id
     FOR UPDATE;

    IF v_is_admin THEN
        v_max_transcriptions := GREATEST(COALESCE(v_max_transcriptions, 0), 999999);
    END IF;

    IF NOT v_is_admin AND v_used_transcriptions >= v_max_transcriptions THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'TRANSCRIPTION_LIMIT_REACHED',
            'max', v_max_transcriptions,
            'used', v_used_transcriptions,
            'remaining', 0
        );
    END IF;

    v_usage_id := gen_random_uuid();
    INSERT INTO "Voice_Studio".transcription_usage (
        id, user_id, provider, status, media_duration_seconds, usage_seconds, created_at
    ) VALUES (
        v_usage_id, p_user_id, p_provider, 'processing', 0, 0, NOW()
    );

    UPDATE "Voice_Studio".user_limits
       SET used_transcriptions = used_transcriptions + 1,
           max_transcriptions = CASE WHEN v_is_admin THEN GREATEST(max_transcriptions, 999999) ELSE max_transcriptions END,
           updated_at = NOW()
     WHERE user_id = p_user_id;

    RETURN jsonb_build_object(
        'allowed', true,
        'usage_id', v_usage_id,
        'max', v_max_transcriptions,
        'used', v_used_transcriptions + 1,
        'remaining', GREATEST(0, v_max_transcriptions - (v_used_transcriptions + 1))
    );
END;
$$;

CREATE OR REPLACE FUNCTION "Voice_Studio".check_project_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_max_projects INT := 3;
    v_current_count INT := 0;
BEGIN
    IF "Voice_Studio".is_admin_user(NEW.user_id) THEN
        RETURN NEW;
    END IF;

    SELECT max_projects
      INTO v_max_projects
      FROM "Voice_Studio".user_limits
     WHERE user_id = NEW.user_id;

    IF v_max_projects IS NULL THEN
        v_max_projects := 3;
    END IF;

    SELECT COUNT(*)
      INTO v_current_count
      FROM "Voice_Studio".projects
     WHERE user_id = NEW.user_id;

    IF v_current_count >= v_max_projects THEN
        RAISE EXCEPTION 'PROJECT_LIMIT_REACHED: لقد وصلت للحد الأقصى المسموح به من المشاريع (% مشاريع). يرجى حذف مشروع قديم لإنشاء مشروع جديد.', v_max_projects;
    END IF;

    RETURN NEW;
END;
$$;

-- 10. Provision Admin Account Entitlements for All Admin Users (including youssef@muejam.com)
INSERT INTO "Voice_Studio"."user_limits" (user_id, max_projects, max_transcriptions, used_transcriptions, updated_at)
SELECT u.id, 999999, 999999, 0, NOW()
  FROM auth.users u
 WHERE "Voice_Studio".is_admin_user(u.id)
ON CONFLICT (user_id) DO UPDATE
   SET max_projects = GREATEST("Voice_Studio"."user_limits".max_projects, 999999),
       max_transcriptions = GREATEST("Voice_Studio"."user_limits".max_transcriptions, 999999),
       updated_at = NOW();

INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
SELECT u.id, DATE_TRUNC('month', NOW())::DATE, 'admin', 1000000, 0, 0
  FROM auth.users u
 WHERE "Voice_Studio".is_admin_user(u.id)
ON CONFLICT (user_id, period) DO UPDATE
   SET plan = 'admin',
       monthly_credits = GREATEST("Voice_Studio"."credit_wallets".monthly_credits, 1000000),
       updated_at = NOW();

-- Link youssef@muejam.com subscription to existing Business plan ('باقه شركات') with long validity
DO $$
DECLARE
    v_admin_id UUID;
    v_business_plan_id UUID;
BEGIN
    SELECT id INTO v_admin_id
      FROM auth.users
     WHERE LOWER(email::text) = 'youssef@muejam.com'
     LIMIT 1;

    SELECT id INTO v_business_plan_id
      FROM "Voice_Studio"."Plans"
     WHERE name ILIKE '%شركات%' OR name ILIKE '%PRO%'
     ORDER BY CASE WHEN name ILIKE '%شركات%' THEN 0 ELSE 1 END
     LIMIT 1;

    IF v_admin_id IS NOT NULL AND v_business_plan_id IS NOT NULL THEN
        UPDATE "Voice_Studio"."subscriptions"
           SET plan_id = v_business_plan_id,
               active = TRUE,
               end_date = '2099-12-31',
               remaining_chars = GREATEST(COALESCE(remaining_chars, 0), 999999999)
         WHERE user_id = v_admin_id;

        IF NOT FOUND THEN
            INSERT INTO "Voice_Studio"."subscriptions" (
                user_id, plan_id, start_date, end_date, active, remaining_chars, auto_renew
            ) VALUES (
                v_admin_id, v_business_plan_id, CURRENT_DATE, '2099-12-31', TRUE, 999999999, TRUE
            );
        END IF;
    END IF;
END
$$;

COMMIT;
