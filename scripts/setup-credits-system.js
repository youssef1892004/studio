const fs = require('fs');
const path = require('path');

// Load environment variables from .env.local
const envPath = path.join(process.cwd(), '.env.local');
const env = fs.readFileSync(envPath, 'utf8');

const urlLine = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_GRAPHQL_URL='));
const secretLine = env.split('\n').find(l => l.startsWith('NEXT_PUBLIC_HASURA_ADMIN_SECRET='));

if (!urlLine || !secretLine) {
  console.error("Missing NEXT_PUBLIC_HASURA_GRAPHQL_URL or NEXT_PUBLIC_HASURA_ADMIN_SECRET in .env.local");
  process.exit(1);
}

const url = urlLine.split('=')[1].trim();
const secret = secretLine.split('=')[1].trim();
const queryUrl = url.replace('/v1/graphql', '/v2/query');
const metadataUrl = url.replace('/v1/graphql', '/v1/metadata');

async function runSql(sql) {
  const res = await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({
      type: "run_sql",
      args: {
        source: "default",
        sql: sql
      }
    })
  });
  const data = await res.json();
  if (data.error) {
    console.error(`[SQL Error]:`, data.error);
    throw new Error(data.error);
  }
  return data;
}

async function trackTable(tableName) {
  const res = await fetch(metadataUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hasura-admin-secret': secret },
    body: JSON.stringify({
      type: "pg_track_table",
      args: {
        source: "default",
        table: {
          schema: "Voice_Studio",
          name: tableName
        }
      }
    })
  });
  const data = await res.json();
  if (data.error && !data.error.includes("already tracked")) {
    console.error(`[Track Error for ${tableName}]:`, data.error);
  } else {
    console.log(`[Success] Tracked table: ${tableName}`);
  }
}

const setupSql = `
  CREATE EXTENSION IF NOT EXISTS "pgcrypto";

  -- 1. Create Credit Wallets Table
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
    CONSTRAINT uq_credit_wallets_user_period UNIQUE(user_id, period)
  );

  CREATE INDEX IF NOT EXISTS idx_credit_wallets_user_period ON "Voice_Studio"."credit_wallets"(user_id, period);

  -- 2. Create Credit Ledger Table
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

  CREATE INDEX IF NOT EXISTS idx_credit_ledger_user_created ON "Voice_Studio"."credit_ledger"(user_id, created_at);

  -- 3. Create Credit Reservations Table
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

  CREATE INDEX IF NOT EXISTS idx_credit_reservations_user_status ON "Voice_Studio"."credit_reservations"(user_id, status);

  -- 4. PL/pgSQL Atomic Function: reserve_credits
  CREATE OR REPLACE FUNCTION "Voice_Studio".reserve_credits(
    p_user_id UUID,
    p_period DATE,
    p_plan VARCHAR(50),
    p_monthly_credits INT,
    p_operation VARCHAR(100),
    p_requested_credits INT,
    p_reference_id UUID DEFAULT NULL,
    p_timeout_minutes INT DEFAULT 5
  )
  RETURNS JSONB
  LANGUAGE plpgsql
  AS $$
  DECLARE
    v_wallet RECORD;
    v_effective_total INT;
    v_reservation_id UUID;
    v_remaining INT;
  BEGIN
    -- Upsert credit wallet for user and period (preserves existing monthly_credits if already set)
    INSERT INTO "Voice_Studio"."credit_wallets" (user_id, period, plan, monthly_credits, used_credits, reserved_credits)
    VALUES (p_user_id, p_period, p_plan, p_monthly_credits, 0, 0)
    ON CONFLICT (user_id, period) DO NOTHING;

    -- Lock wallet row FOR UPDATE
    SELECT * INTO v_wallet
    FROM "Voice_Studio"."credit_wallets"
    WHERE user_id = p_user_id AND period = p_period
    FOR UPDATE;

    v_effective_total := v_wallet.used_credits + v_wallet.reserved_credits;

    -- Reject if request exceeds monthly credits limit
    IF (v_effective_total + p_requested_credits) > v_wallet.monthly_credits THEN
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

    -- Update reserved credits in wallet
    UPDATE "Voice_Studio"."credit_wallets"
    SET reserved_credits = reserved_credits + p_requested_credits,
        updated_at = NOW()
    WHERE user_id = p_user_id AND period = p_period;

    -- Create reservation row
    INSERT INTO "Voice_Studio"."credit_reservations" (user_id, operation, reserved_credits, status, reference_id, expires_at)
    VALUES (p_user_id, p_operation, p_requested_credits, 'reserved', p_reference_id, NOW() + (p_timeout_minutes || ' minutes')::INTERVAL)
    RETURNING id INTO v_reservation_id;

    -- Insert ledger record
    INSERT INTO "Voice_Studio"."credit_ledger" (user_id, operation, entry_type, credits, reference_id)
    VALUES (p_user_id, p_operation, 'reserve', p_requested_credits, v_reservation_id);

    v_remaining := GREATEST(0, v_wallet.monthly_credits - (v_effective_total + p_requested_credits));

    RETURN jsonb_build_object(
      'allowed', true,
      'reason', 'ALLOWED',
      'reservation_id', v_reservation_id,
      'monthly_credits', v_wallet.monthly_credits,
      'used_credits', v_wallet.used_credits,
      'reserved_credits', v_wallet.reserved_credits + p_requested_credits,
      'remaining_credits', v_remaining,
      'warning', ((v_effective_total + p_requested_credits)::float / v_wallet.monthly_credits) >= 0.8
    );
  END;
  $$;

  -- 5. PL/pgSQL Atomic Function: settle_credits (Idempotent)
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
    SELECT * INTO v_res
    FROM "Voice_Studio"."credit_reservations"
    WHERE id = p_reservation_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_FOUND');
    END IF;

    -- Idempotency check: if already settled or released, do not repeat
    IF v_res.status = 'settled' THEN
      RETURN jsonb_build_object('success', true, 'idempotent', true);
    END IF;
    IF v_res.status = 'released' THEN
      RETURN jsonb_build_object('success', false, 'reason', 'RESERVATION_RELEASED');
    END IF;

    v_period := DATE_TRUNC('month', v_res.created_at)::DATE;

    -- Update reservation status
    UPDATE "Voice_Studio"."credit_reservations"
    SET status = 'settled',
        settled_at = NOW()
    WHERE id = p_reservation_id;

    -- Update wallet: decrement reserved_credits, increment used_credits
    UPDATE "Voice_Studio"."credit_wallets"
    SET reserved_credits = GREATEST(0, reserved_credits - v_res.reserved_credits),
        used_credits = used_credits + p_actual_credits,
        updated_at = NOW()
    WHERE user_id = v_res.user_id AND period = v_period;

    -- Insert ledger record
    INSERT INTO "Voice_Studio"."credit_ledger" (user_id, operation, entry_type, credits, reference_id, metadata)
    VALUES (v_res.user_id, v_res.operation, 'consume', p_actual_credits, p_reservation_id, p_metadata);

    RETURN jsonb_build_object('success', true);
  END;
  $$;

  -- 6. PL/pgSQL Atomic Function: release_credits (Idempotent)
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
    SELECT * INTO v_res
    FROM "Voice_Studio"."credit_reservations"
    WHERE id = p_reservation_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'reason', 'RESERVATION_NOT_FOUND');
    END IF;

    -- Idempotency check: if already settled or released, do not repeat
    IF v_res.status = 'released' THEN
      RETURN jsonb_build_object('success', true, 'idempotent', true);
    END IF;
    IF v_res.status = 'settled' THEN
      RETURN jsonb_build_object('success', false, 'reason', 'RESERVATION_SETTLED');
    END IF;

    v_period := DATE_TRUNC('month', v_res.created_at)::DATE;

    -- Update reservation status
    UPDATE "Voice_Studio"."credit_reservations"
    SET status = 'released',
        settled_at = NOW()
    WHERE id = p_reservation_id;

    -- Update wallet: decrement reserved_credits
    UPDATE "Voice_Studio"."credit_wallets"
    SET reserved_credits = GREATEST(0, reserved_credits - v_res.reserved_credits),
        updated_at = NOW()
    WHERE user_id = v_res.user_id AND period = v_period;

    -- Insert ledger record
    INSERT INTO "Voice_Studio"."credit_ledger" (user_id, operation, entry_type, credits, reference_id, metadata)
    VALUES (v_res.user_id, v_res.operation, 'release', v_res.reserved_credits, p_reservation_id, jsonb_build_object('reason', p_reason));

    RETURN jsonb_build_object('success', true);
  END;
  $$;

  -- 7. PL/pgSQL Function: recover_stale_credit_reservations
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
      SELECT * FROM "Voice_Studio"."credit_reservations"
      WHERE status = 'reserved' AND expires_at < NOW()
      FOR UPDATE
    LOOP
      PERFORM "Voice_Studio".release_credits(v_rec.id, 'stale_timeout');
      v_count := v_count + 1;
    END LOOP;
    RETURN v_count;
  END;
  $$;
`;

async function main() {
  try {
    console.log("Setting up Voice_Studio.credit_wallets, credit_ledger, credit_reservations, and atomic functions...");
    await runSql(setupSql);
    console.log("Tables and functions created successfully.");

    console.log("Tracking tables in Hasura metadata...");
    await trackTable("credit_wallets");
    await trackTable("credit_ledger");
    await trackTable("credit_reservations");

    console.log("Migration completed successfully!");
  } catch (err) {
    console.error("Migration failed:", err);
    process.exit(1);
  }
}

main();
