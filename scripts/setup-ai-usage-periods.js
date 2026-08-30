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

  -- 1. Create monthly accounting table
  CREATE TABLE IF NOT EXISTS "Voice_Studio"."ai_usage_periods" (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    period VARCHAR(7) NOT NULL,
    plan VARCHAR(50) NOT NULL DEFAULT 'free',
    ai_limit_usd NUMERIC(18,12) NOT NULL DEFAULT 0.50,
    reserved_cost_usd NUMERIC(18,12) NOT NULL DEFAULT 0,
    actual_cost_usd NUMERIC(18,12) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_ai_usage_periods_user_period UNIQUE(user_id, period)
  );

  CREATE INDEX IF NOT EXISTS idx_ai_usage_periods_user_period ON "Voice_Studio"."ai_usage_periods"(user_id, period);

  -- 2. Atomic Reservation Function
  CREATE OR REPLACE FUNCTION "Voice_Studio".reserve_ai_budget(
    p_user_id UUID,
    p_period VARCHAR(7),
    p_plan VARCHAR(50),
    p_limit_usd NUMERIC(18,12),
    p_estimated_cost NUMERIC(18,12)
  )
  RETURNS JSONB
  LANGUAGE plpgsql
  AS $$
  DECLARE
    v_rec RECORD;
    v_effective_total NUMERIC(18,12);
  BEGIN
    -- Upsert accounting row for current period
    INSERT INTO "Voice_Studio"."ai_usage_periods" (user_id, period, plan, ai_limit_usd, reserved_cost_usd, actual_cost_usd)
    VALUES (p_user_id, p_period, p_plan, p_limit_usd, 0, 0)
    ON CONFLICT (user_id, period) DO UPDATE
    SET plan = EXCLUDED.plan,
        ai_limit_usd = EXCLUDED.ai_limit_usd,
        updated_at = NOW();

    -- Lock row for update atomically to prevent race conditions
    SELECT * INTO v_rec
    FROM "Voice_Studio"."ai_usage_periods"
    WHERE user_id = p_user_id AND period = p_period
    FOR UPDATE;

    v_effective_total := v_rec.actual_cost_usd + v_rec.reserved_cost_usd;

    -- Reject if reservation exceeds monthly limit
    IF (v_effective_total + p_estimated_cost) > (v_rec.ai_limit_usd + 0.000000000001) THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'AI_USAGE_LIMIT_REACHED',
        'actual_cost_usd', v_rec.actual_cost_usd,
        'reserved_cost_usd', v_rec.reserved_cost_usd,
        'ai_limit_usd', v_rec.ai_limit_usd,
        'remaining_usd', GREATEST(0::numeric(18,12), v_rec.ai_limit_usd - v_effective_total)
      );
    END IF;

    -- Update reservation atomically
    UPDATE "Voice_Studio"."ai_usage_periods"
    SET reserved_cost_usd = reserved_cost_usd + p_estimated_cost,
        updated_at = NOW()
    WHERE user_id = p_user_id AND period = p_period;

    RETURN jsonb_build_object(
      'allowed', true,
      'reason', 'ALLOWED',
      'actual_cost_usd', v_rec.actual_cost_usd,
      'reserved_cost_usd', v_rec.reserved_cost_usd + p_estimated_cost,
      'ai_limit_usd', v_rec.ai_limit_usd,
      'remaining_usd', GREATEST(0::numeric(18,12), v_rec.ai_limit_usd - (v_effective_total + p_estimated_cost))
    );
  END;
  $$;

  -- 3. Atomic Settlement Function
  CREATE OR REPLACE FUNCTION "Voice_Studio".settle_ai_budget(
    p_user_id UUID,
    p_period VARCHAR(7),
    p_estimated_cost NUMERIC(18,12),
    p_actual_cost NUMERIC(18,12)
  )
  RETURNS JSONB
  LANGUAGE plpgsql
  AS $$
  DECLARE
    v_rec RECORD;
  BEGIN
    SELECT * INTO v_rec
    FROM "Voice_Studio"."ai_usage_periods"
    WHERE user_id = p_user_id AND period = p_period
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'reason', 'RECORD_NOT_FOUND');
    END IF;

    UPDATE "Voice_Studio"."ai_usage_periods"
    SET reserved_cost_usd = GREATEST(0::numeric(18,12), reserved_cost_usd - p_estimated_cost),
        actual_cost_usd = actual_cost_usd + p_actual_cost,
        updated_at = NOW()
    WHERE user_id = p_user_id AND period = p_period;

    RETURN jsonb_build_object('success', true);
  END;
  $$;

  -- 4. Atomic Release Function
  CREATE OR REPLACE FUNCTION "Voice_Studio".release_ai_reservation(
    p_user_id UUID,
    p_period VARCHAR(7),
    p_estimated_cost NUMERIC(18,12)
  )
  RETURNS JSONB
  LANGUAGE plpgsql
  AS $$
  BEGIN
    UPDATE "Voice_Studio"."ai_usage_periods"
    SET reserved_cost_usd = GREATEST(0::numeric(18,12), reserved_cost_usd - p_estimated_cost),
        updated_at = NOW()
    WHERE user_id = p_user_id AND period = p_period;

    RETURN jsonb_build_object('success', true);
  END;
  $$;

  -- 5. Stale Reservation Recovery Function (> 5 min stale timeout)
  CREATE OR REPLACE FUNCTION "Voice_Studio".recover_stale_reservations(
    p_timeout_minutes INT DEFAULT 5
  )
  RETURNS INT
  LANGUAGE plpgsql
  AS $$
  DECLARE
    v_affected INT;
  BEGIN
    UPDATE "Voice_Studio"."ai_usage_periods"
    SET reserved_cost_usd = 0,
        updated_at = NOW()
    WHERE reserved_cost_usd > 0
      AND updated_at < (NOW() - (p_timeout_minutes || ' minutes')::INTERVAL);

    GET DIAGNOSTICS v_affected = ROW_COUNT;
    RETURN v_affected;
  END;
  $$;
`;

async function main() {
  try {
    console.log("Setting up Voice_Studio.ai_usage_periods and atomic functions...");
    await runSql(setupSql);
    console.log("Tables and functions created successfully.");

    console.log("Tracking Voice_Studio.ai_usage_periods in Hasura metadata...");
    await trackTable("ai_usage_periods");

    console.log("Migration completed successfully!");
  } catch (err) {
    console.error("Migration failed:", err);
    process.exit(1);
  }
}

main();
