-- ==============================================================================
-- Migration: 001_auth_user_activity.sql
-- Description: Creates auth.user_activity table to track account status,
--              last login timestamp, and last login product.
-- Schema: auth
-- ==============================================================================

CREATE TABLE IF NOT EXISTS auth.user_activity (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    last_login_at TIMESTAMPTZ,
    last_login_product TEXT CHECK (last_login_product IS NULL OR last_login_product IN ('library', 'studio')),
    account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'inactive', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_auth_user_activity_status 
ON auth.user_activity(account_status);

CREATE INDEX IF NOT EXISTS idx_auth_user_activity_last_login 
ON auth.user_activity(last_login_at DESC);

-- Updated_at trigger function
CREATE OR REPLACE FUNCTION auth.set_user_activity_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_set_user_activity_updated_at ON auth.user_activity;
CREATE TRIGGER trigger_set_user_activity_updated_at
BEFORE UPDATE ON auth.user_activity
FOR EACH ROW
EXECUTE FUNCTION auth.set_user_activity_updated_at();

COMMENT ON TABLE auth.user_activity IS 'Stores account status and last successful login metadata for Muejam users.';
COMMENT ON COLUMN auth.user_activity.last_login_product IS 'Product used during last successful authentication (library | studio).';
COMMENT ON COLUMN auth.user_activity.account_status IS 'Administrative status (active | inactive | suspended).';
