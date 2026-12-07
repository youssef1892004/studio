-- Forward migration replacing the unsafe, unapplied 007 admin-credit model.
-- This migration creates an explicit entitlement but does not bootstrap any user,
-- grant Hasura roles, or change user/subscription records.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS auth.super_admin_entitlements (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email citext NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT super_admin_entitlements_fixed_identity CHECK (
    user_id = '1631a3d7-019c-4fd0-9afa-d7c846156954'::uuid
    AND lower(email::text) = 'youssef@muejam.com'
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS super_admin_entitlements_singleton_idx
  ON auth.super_admin_entitlements ((true));

CREATE OR REPLACE FUNCTION auth.bootstrap_muejam_super_admin(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auth AS $$
DECLARE v_email text; v_verified boolean; v_email_matches bigint;
BEGIN
  SELECT lower(email::text), email_verified INTO v_email, v_verified
  FROM auth.users WHERE id = p_user_id FOR SHARE;
  SELECT count(*) INTO v_email_matches FROM auth.users
    WHERE lower(email::text) = 'youssef@muejam.com';
  IF p_user_id <> '1631a3d7-019c-4fd0-9afa-d7c846156954'::uuid
     OR v_email <> 'youssef@muejam.com' OR v_verified IS DISTINCT FROM true
     OR v_email_matches <> 1 THEN
    RAISE EXCEPTION 'Super Admin bootstrap identity verification failed';
  END IF;
  INSERT INTO auth.super_admin_entitlements(user_id, email)
  VALUES (p_user_id, v_email)
  ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION auth.bootstrap_muejam_super_admin(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION auth.is_muejam_super_admin(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, auth AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.super_admin_entitlements e
    JOIN auth.users u ON u.id = e.user_id
    WHERE e.user_id = p_user_id
      AND e.user_id = '1631a3d7-019c-4fd0-9afa-d7c846156954'::uuid
      AND lower(e.email::text) = 'youssef@muejam.com'
      AND lower(u.email::text) = 'youssef@muejam.com'
      AND u.email_verified IS TRUE
  );
$$;

CREATE TABLE IF NOT EXISTS auth.super_admin_mfa (
  user_id uuid PRIMARY KEY REFERENCES auth.super_admin_entitlements(user_id) ON DELETE CASCADE,
  encrypted_totp_secret text,
  recovery_code_hashes text[] NOT NULL DEFAULT '{}',
  last_accepted_step bigint NOT NULL DEFAULT -1,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  enabled_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id = '1631a3d7-019c-4fd0-9afa-d7c846156954'::uuid)
);
CREATE OR REPLACE FUNCTION auth.audit_super_admin_mfa_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auth AS $$
BEGIN
  INSERT INTO auth.super_admin_audit_log(user_id,event_type,outcome,metadata)
    VALUES(NEW.user_id,'security_setting_change','success',jsonb_build_object('enabled',NEW.enabled_at IS NOT NULL));
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS super_admin_mfa_audit_trigger ON auth.super_admin_mfa;
CREATE TRIGGER super_admin_mfa_audit_trigger AFTER UPDATE OF encrypted_totp_secret,recovery_code_hashes,enabled_at
  ON auth.super_admin_mfa FOR EACH ROW EXECUTE FUNCTION auth.audit_super_admin_mfa_change();

CREATE TABLE IF NOT EXISTS auth.super_admin_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  actor_user_id uuid,
  event_type text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('success','failure','blocked')),
  request_id text,
  source_ip_hash text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS super_admin_audit_log_created_idx
  ON auth.super_admin_audit_log(created_at DESC);

CREATE OR REPLACE FUNCTION auth.audit_user_role_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auth AS $$
DECLARE v_subject uuid; v_role text; v_change text;
BEGIN
  v_subject := CASE WHEN TG_OP='DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  v_role := CASE WHEN TG_OP='DELETE' THEN OLD.role ELSE NEW.role END;
  v_change := lower(TG_OP);
  INSERT INTO auth.super_admin_audit_log(user_id,event_type,outcome,metadata)
  VALUES(v_subject,'role_permission_change','success',jsonb_build_object('change',v_change,'role',v_role));
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS auth_user_roles_audit_trigger ON auth.user_roles;
CREATE TRIGGER auth_user_roles_audit_trigger AFTER INSERT OR UPDATE OR DELETE ON auth.user_roles
  FOR EACH ROW EXECUTE FUNCTION auth.audit_user_role_change();
CREATE OR REPLACE FUNCTION auth.audit_user_default_role_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, auth AS $$
BEGIN
  IF OLD.default_role IS DISTINCT FROM NEW.default_role THEN
    INSERT INTO auth.super_admin_audit_log(user_id,event_type,outcome,metadata)
      VALUES(NEW.id,'default_role_change','success',jsonb_build_object('old_role',OLD.default_role,'new_role',NEW.default_role));
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS auth_users_default_role_audit_trigger ON auth.users;
CREATE TRIGGER auth_users_default_role_audit_trigger AFTER UPDATE OF default_role ON auth.users
  FOR EACH ROW EXECUTE FUNCTION auth.audit_user_default_role_change();

CREATE TABLE IF NOT EXISTS "Voice_Studio".credit_wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
  plan varchar(50) NOT NULL DEFAULT 'free', monthly_credits integer NOT NULL DEFAULT 100
    CONSTRAINT credit_wallets_monthly_nonnegative_check CHECK (monthly_credits >= 0),
  used_credits integer NOT NULL DEFAULT 0
    CONSTRAINT credit_wallets_used_nonnegative_check CHECK (used_credits >= 0),
  reserved_credits integer NOT NULL DEFAULT 0
    CONSTRAINT credit_wallets_reserved_nonnegative_check CHECK (reserved_credits >= 0),
  period date NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT credit_wallets_user_id_period_key UNIQUE(user_id, period)
);
CREATE INDEX IF NOT EXISTS idx_credit_wallets_user_period
  ON "Voice_Studio".credit_wallets(user_id, period);

CREATE TABLE IF NOT EXISTS "Voice_Studio".credit_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
  operation varchar(100) NOT NULL,
  entry_type varchar(30) NOT NULL CONSTRAINT credit_ledger_entry_type_check
    CHECK (entry_type IN ('grant','reserve','consume','release','refund','adjustment','expiration')),
  credits integer NOT NULL CONSTRAINT credit_ledger_credits_nonnegative_check CHECK (credits >= 0), reference_id uuid,
  metadata jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_created
  ON "Voice_Studio".credit_ledger(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS "Voice_Studio".credit_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
  operation varchar(100) NOT NULL, reserved_credits integer NOT NULL
    CONSTRAINT credit_reservations_reserved_positive_check CHECK (reserved_credits > 0),
  status varchar(30) NOT NULL DEFAULT 'reserved' CONSTRAINT credit_reservations_status_check
    CHECK (status IN ('reserved','settled','released')),
  billing_mode varchar(20) NOT NULL DEFAULT 'wallet' CONSTRAINT credit_reservations_billing_mode_check
    CHECK (billing_mode IN ('wallet','entitlement')),
  reference_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, settled_at timestamptz
);
ALTER TABLE "Voice_Studio".credit_reservations
  ADD COLUMN IF NOT EXISTS billing_mode varchar(20) NOT NULL DEFAULT 'wallet';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_wallets'::regclass AND conname='credit_wallets_monthly_nonnegative_check') THEN
    ALTER TABLE "Voice_Studio".credit_wallets ADD CONSTRAINT credit_wallets_monthly_nonnegative_check CHECK (monthly_credits>=0) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_wallets VALIDATE CONSTRAINT credit_wallets_monthly_nonnegative_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_wallets'::regclass AND conname='credit_wallets_used_nonnegative_check') THEN
    ALTER TABLE "Voice_Studio".credit_wallets ADD CONSTRAINT credit_wallets_used_nonnegative_check CHECK (used_credits>=0) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_wallets VALIDATE CONSTRAINT credit_wallets_used_nonnegative_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_wallets'::regclass AND conname='credit_wallets_reserved_nonnegative_check') THEN
    ALTER TABLE "Voice_Studio".credit_wallets ADD CONSTRAINT credit_wallets_reserved_nonnegative_check CHECK (reserved_credits>=0) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_wallets VALIDATE CONSTRAINT credit_wallets_reserved_nonnegative_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_ledger'::regclass AND conname='credit_ledger_entry_type_check') THEN
    ALTER TABLE "Voice_Studio".credit_ledger ADD CONSTRAINT credit_ledger_entry_type_check CHECK (entry_type IN ('grant','reserve','consume','release','refund','adjustment','expiration')) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_ledger VALIDATE CONSTRAINT credit_ledger_entry_type_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_ledger'::regclass AND conname='credit_ledger_credits_nonnegative_check') THEN
    ALTER TABLE "Voice_Studio".credit_ledger ADD CONSTRAINT credit_ledger_credits_nonnegative_check CHECK (credits>=0) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_ledger VALIDATE CONSTRAINT credit_ledger_credits_nonnegative_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_reservations'::regclass AND conname='credit_reservations_reserved_positive_check') THEN
    ALTER TABLE "Voice_Studio".credit_reservations ADD CONSTRAINT credit_reservations_reserved_positive_check CHECK (reserved_credits>0) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_reservations VALIDATE CONSTRAINT credit_reservations_reserved_positive_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_reservations'::regclass AND conname='credit_reservations_status_check') THEN
    ALTER TABLE "Voice_Studio".credit_reservations ADD CONSTRAINT credit_reservations_status_check CHECK (status IN ('reserved','settled','released')) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_reservations VALIDATE CONSTRAINT credit_reservations_status_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_reservations'::regclass AND conname='credit_reservations_billing_mode_check') THEN
    ALTER TABLE "Voice_Studio".credit_reservations ADD CONSTRAINT credit_reservations_billing_mode_check CHECK (billing_mode IN ('wallet','entitlement')) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_reservations VALIDATE CONSTRAINT credit_reservations_billing_mode_check;
  END IF;
END; $$;
CREATE INDEX IF NOT EXISTS idx_credit_reservations_user_status
  ON "Voice_Studio".credit_reservations(user_id, status);
CREATE INDEX IF NOT EXISTS idx_credit_reservations_stale
  ON "Voice_Studio".credit_reservations(status, expires_at) WHERE status = 'reserved';

-- Preserve ownership and prevent orphaned billing history. NOT VALID allows a
-- pre-existing 007 table to be inspected before its historical rows are checked.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_wallets'::regclass AND conname='credit_wallets_user_id_auth_users_fkey') THEN
    ALTER TABLE "Voice_Studio".credit_wallets ADD CONSTRAINT credit_wallets_user_id_auth_users_fkey
      FOREIGN KEY(user_id) REFERENCES auth.users(id) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_wallets VALIDATE CONSTRAINT credit_wallets_user_id_auth_users_fkey;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_ledger'::regclass AND conname='credit_ledger_user_id_auth_users_fkey') THEN
    ALTER TABLE "Voice_Studio".credit_ledger ADD CONSTRAINT credit_ledger_user_id_auth_users_fkey
      FOREIGN KEY(user_id) REFERENCES auth.users(id) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_ledger VALIDATE CONSTRAINT credit_ledger_user_id_auth_users_fkey;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"Voice_Studio".credit_reservations'::regclass AND conname='credit_reservations_user_id_auth_users_fkey') THEN
    ALTER TABLE "Voice_Studio".credit_reservations ADD CONSTRAINT credit_reservations_user_id_auth_users_fkey
      FOREIGN KEY(user_id) REFERENCES auth.users(id) NOT VALID;
    ALTER TABLE "Voice_Studio".credit_reservations VALIDATE CONSTRAINT credit_reservations_user_id_auth_users_fkey;
  END IF;
END; $$;

CREATE OR REPLACE FUNCTION "Voice_Studio".reserve_credits(
  p_user_id uuid, p_period date, p_plan varchar(50), p_monthly_credits int,
  p_operation varchar(100), p_requested_credits int, p_reference_id uuid DEFAULT NULL,
  p_timeout_minutes int DEFAULT 15
) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_entitled boolean; v_monthly int:=0; v_used int:=0; v_reserved int:=0;
  v_total int:=0; v_reservation_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_requested_credits IS NULL OR p_requested_credits <= 0 THEN
    RETURN jsonb_build_object('allowed',false,'reason','INVALID_REQUEST');
  END IF;
  v_entitled := auth.is_muejam_super_admin(p_user_id);
  IF NOT v_entitled THEN
    INSERT INTO "Voice_Studio".credit_wallets(user_id,period,plan,monthly_credits)
    VALUES (p_user_id,p_period,COALESCE(NULLIF(p_plan,''),'free'),GREATEST(0,p_monthly_credits))
    ON CONFLICT(user_id,period) DO NOTHING;
    SELECT monthly_credits,used_credits,reserved_credits INTO v_monthly,v_used,v_reserved
      FROM "Voice_Studio".credit_wallets
      WHERE user_id=p_user_id AND period=p_period FOR UPDATE;
    v_total := v_used + v_reserved;
    IF v_total + p_requested_credits > v_monthly THEN
      RETURN jsonb_build_object('allowed',false,'reason','CREDITS_LIMIT_REACHED',
        'monthly_credits',v_monthly,'used_credits',v_used,
        'reserved_credits',v_reserved,
        'remaining_credits',GREATEST(0,v_monthly-v_total));
    END IF;
    UPDATE "Voice_Studio".credit_wallets SET reserved_credits=reserved_credits+p_requested_credits,
      updated_at=now() WHERE user_id=p_user_id AND period=p_period;
  END IF;
  INSERT INTO "Voice_Studio".credit_reservations
    (user_id,operation,reserved_credits,status,billing_mode,reference_id,expires_at)
  VALUES (p_user_id,p_operation,p_requested_credits,'reserved',
    CASE WHEN v_entitled THEN 'entitlement' ELSE 'wallet' END,p_reference_id,
    now()+(GREATEST(1,p_timeout_minutes)::text||' minutes')::interval)
  RETURNING id INTO v_reservation_id;
  INSERT INTO "Voice_Studio".credit_ledger(user_id,operation,entry_type,credits,reference_id,metadata)
  VALUES(p_user_id,p_operation,'reserve',p_requested_credits,v_reservation_id,
    jsonb_build_object('billing_mode',CASE WHEN v_entitled THEN 'entitlement' ELSE 'wallet' END));
  RETURN jsonb_build_object('allowed',true,'reason','ALLOWED','reservation_id',v_reservation_id,
    'monthly_credits',v_monthly,
    'used_credits',v_used,
    'reserved_credits',CASE WHEN v_entitled THEN 0 ELSE v_reserved+p_requested_credits END,
    'remaining_credits',CASE WHEN v_entitled THEN 0 ELSE GREATEST(0,v_monthly-v_total-p_requested_credits) END,
    'warning',false,'entitlement',v_entitled);
END; $$;

CREATE OR REPLACE FUNCTION "Voice_Studio".settle_credits(
  p_reservation_id uuid, p_actual_credits int, p_metadata jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_res record; v_period date;
BEGIN
  SELECT * INTO v_res FROM "Voice_Studio".credit_reservations WHERE id=p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success',false,'reason','RESERVATION_NOT_FOUND'); END IF;
  IF v_res.status='settled' THEN RETURN jsonb_build_object('success',true,'idempotent',true); END IF;
  IF v_res.status='released' THEN RETURN jsonb_build_object('success',false,'reason','RESERVATION_RELEASED'); END IF;
  v_period := date_trunc('month',v_res.created_at)::date;
  UPDATE "Voice_Studio".credit_reservations SET status='settled',settled_at=now() WHERE id=p_reservation_id;
  IF v_res.billing_mode='wallet' THEN
    UPDATE "Voice_Studio".credit_wallets SET reserved_credits=GREATEST(0,reserved_credits-v_res.reserved_credits),
      used_credits=used_credits+GREATEST(0,p_actual_credits),updated_at=now()
      WHERE user_id=v_res.user_id AND period=v_period;
  END IF;
  INSERT INTO "Voice_Studio".credit_ledger(user_id,operation,entry_type,credits,reference_id,metadata)
    VALUES(v_res.user_id,v_res.operation,'consume',GREATEST(0,p_actual_credits),p_reservation_id,
      COALESCE(p_metadata,'{}'::jsonb)||jsonb_build_object('billing_mode',v_res.billing_mode));
  IF v_res.billing_mode='entitlement' THEN
    INSERT INTO auth.super_admin_audit_log(user_id,event_type,outcome,metadata)
      VALUES(v_res.user_id,'admin_billing_usage','success',jsonb_build_object('operation',v_res.operation,'credits',GREATEST(0,p_actual_credits),'reservation_id',p_reservation_id));
  END IF;
  RETURN jsonb_build_object('success',true);
END; $$;

CREATE OR REPLACE FUNCTION "Voice_Studio".release_credits(
  p_reservation_id uuid,p_reason varchar(100) DEFAULT 'failed'
) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_res record; v_period date;
BEGIN
  SELECT * INTO v_res FROM "Voice_Studio".credit_reservations WHERE id=p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success',false,'reason','RESERVATION_NOT_FOUND'); END IF;
  IF v_res.status='released' THEN RETURN jsonb_build_object('success',true,'idempotent',true); END IF;
  IF v_res.status='settled' THEN RETURN jsonb_build_object('success',false,'reason','RESERVATION_SETTLED'); END IF;
  v_period := date_trunc('month',v_res.created_at)::date;
  UPDATE "Voice_Studio".credit_reservations SET status='released',settled_at=now() WHERE id=p_reservation_id;
  IF v_res.billing_mode='wallet' THEN
    UPDATE "Voice_Studio".credit_wallets SET reserved_credits=GREATEST(0,reserved_credits-v_res.reserved_credits),updated_at=now()
      WHERE user_id=v_res.user_id AND period=v_period;
  END IF;
  INSERT INTO "Voice_Studio".credit_ledger(user_id,operation,entry_type,credits,reference_id,metadata)
    VALUES(v_res.user_id,v_res.operation,'release',v_res.reserved_credits,p_reservation_id,
      jsonb_build_object('reason',p_reason,'billing_mode',v_res.billing_mode));
  IF v_res.billing_mode='entitlement' THEN
    INSERT INTO auth.super_admin_audit_log(user_id,event_type,outcome,metadata)
      VALUES(v_res.user_id,'admin_billing_release','success',jsonb_build_object('operation',v_res.operation,'reason',p_reason,'reservation_id',p_reservation_id));
  END IF;
  RETURN jsonb_build_object('success',true);
END; $$;

CREATE OR REPLACE FUNCTION "Voice_Studio".recover_stale_credit_reservations(p_timeout_minutes int DEFAULT 5)
RETURNS int LANGUAGE plpgsql AS $$
DECLARE v_rec record; v_count int:=0;
BEGIN
  FOR v_rec IN SELECT id FROM "Voice_Studio".credit_reservations
    WHERE status='reserved' AND expires_at<now() FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM "Voice_Studio".release_credits(v_rec.id,'stale_timeout'); v_count:=v_count+1;
  END LOOP;
  RETURN v_count;
END; $$;

-- Usage limits use the same exact identity helper; each successful transcription
-- still creates a usage row and increments telemetry, without a fabricated ceiling.
CREATE OR REPLACE FUNCTION "Voice_Studio".get_user_limits(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_unlimited boolean; v_max_projects int:=3; v_current_projects int:=0;
  v_max_transcriptions int:=3; v_used_transcriptions int:=0;
BEGIN
  v_unlimited := auth.is_muejam_super_admin(p_user_id);
  INSERT INTO "Voice_Studio".user_limits(user_id,max_projects,max_transcriptions,used_transcriptions)
    VALUES(p_user_id,3,3,0) ON CONFLICT(user_id) DO NOTHING;
  SELECT max_projects,max_transcriptions,used_transcriptions INTO v_max_projects,v_max_transcriptions,v_used_transcriptions
    FROM "Voice_Studio".user_limits WHERE user_id=p_user_id;
  SELECT count(*) INTO v_current_projects FROM "Voice_Studio".projects WHERE user_id=p_user_id;
  IF v_unlimited THEN
    v_max_projects := GREATEST(COALESCE(v_max_projects,0),v_current_projects+1);
    v_max_transcriptions := GREATEST(COALESCE(v_max_transcriptions,0),COALESCE(v_used_transcriptions,0)+1);
  END IF;
  RETURN jsonb_build_object('user_id',p_user_id,'unlimited',v_unlimited,
    'projects',jsonb_build_object('max',v_max_projects,'used',v_current_projects,
      'remaining',GREATEST(0,v_max_projects-v_current_projects),'allowed',v_unlimited OR v_current_projects<v_max_projects),
    'transcriptions',jsonb_build_object('max',v_max_transcriptions,'used',v_used_transcriptions,
      'remaining',GREATEST(0,v_max_transcriptions-v_used_transcriptions),'allowed',v_unlimited OR v_used_transcriptions<v_max_transcriptions));
END; $$;

CREATE OR REPLACE FUNCTION "Voice_Studio".check_and_reserve_transcription(
  p_user_id uuid,p_provider text DEFAULT 'runpod'
) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_unlimited boolean; v_max int:=3; v_used int:=0; v_usage_id uuid;
BEGIN
  v_unlimited := auth.is_muejam_super_admin(p_user_id);
  INSERT INTO "Voice_Studio".user_limits(user_id,max_projects,max_transcriptions,used_transcriptions)
    VALUES(p_user_id,3,3,0) ON CONFLICT(user_id) DO NOTHING;
  SELECT max_transcriptions,used_transcriptions INTO v_max,v_used
    FROM "Voice_Studio".user_limits WHERE user_id=p_user_id FOR UPDATE;
  IF NOT v_unlimited AND v_used>=v_max THEN
    RETURN jsonb_build_object('allowed',false,'reason','TRANSCRIPTION_LIMIT_REACHED','max',v_max,'used',v_used,'remaining',0);
  END IF;
  v_usage_id:=gen_random_uuid();
  INSERT INTO "Voice_Studio".transcription_usage(id,user_id,provider,status,media_duration_seconds,usage_seconds,created_at)
    VALUES(v_usage_id,p_user_id,p_provider,'processing',0,0,now());
  UPDATE "Voice_Studio".user_limits SET used_transcriptions=used_transcriptions+1,
    max_transcriptions=CASE WHEN v_unlimited THEN GREATEST(max_transcriptions,used_transcriptions+1) ELSE max_transcriptions END,
    updated_at=now() WHERE user_id=p_user_id;
  RETURN jsonb_build_object('allowed',true,'usage_id',v_usage_id,'unlimited',v_unlimited,
    'max',CASE WHEN v_unlimited THEN v_used+1 ELSE v_max END,'used',v_used+1,
    'remaining',CASE WHEN v_unlimited THEN 1 ELSE GREATEST(0,v_max-v_used-1) END);
END; $$;

CREATE OR REPLACE FUNCTION "Voice_Studio".check_project_limit()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_max int:=3; v_count int:=0;
BEGIN
  IF auth.is_muejam_super_admin(NEW.user_id) THEN RETURN NEW; END IF;
  SELECT max_projects INTO v_max FROM "Voice_Studio".user_limits WHERE user_id=NEW.user_id;
  SELECT count(*) INTO v_count FROM "Voice_Studio".projects WHERE user_id=NEW.user_id;
  IF v_count>=COALESCE(v_max,3) THEN RAISE EXCEPTION 'PROJECT_LIMIT_REACHED'; END IF;
  RETURN NEW;
END; $$;

COMMIT;
