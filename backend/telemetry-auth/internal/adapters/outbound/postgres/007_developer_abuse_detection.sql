ALTER TABLE telemetry_auth.developer_accounts
    ADD COLUMN IF NOT EXISTS strike_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_strike_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS last_strike_reason TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS cooldown_until TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS suspension_reason TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS telemetry_auth.abuse_bans (
    id TEXT PRIMARY KEY,
    developer_id TEXT NULL REFERENCES telemetry_auth.developer_accounts(id) ON DELETE SET NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    subnet_ua_hash TEXT NOT NULL DEFAULT '',
    ua_lang_hash TEXT NOT NULL DEFAULT '',
    device_fp_hash TEXT NOT NULL DEFAULT '',
    client_hash TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL,
    strike_level INT NOT NULL,
    persistent_fp BOOLEAN NOT NULL DEFAULT TRUE,
    ip_expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_abuse_bans_active_ip
    ON telemetry_auth.abuse_bans (ip_hash)
    WHERE revoked_at IS NULL AND ip_hash <> '';

CREATE INDEX IF NOT EXISTS idx_abuse_bans_active_fp
    ON telemetry_auth.abuse_bans (device_fp_hash, client_hash)
    WHERE revoked_at IS NULL AND persistent_fp = TRUE;

CREATE TABLE IF NOT EXISTS telemetry_auth.developer_abuse_events (
    id TEXT PRIMARY KEY,
    developer_id TEXT NULL REFERENCES telemetry_auth.developer_accounts(id) ON DELETE SET NULL,
    key_id TEXT NULL,
    signal TEXT NOT NULL,
    action_taken TEXT NOT NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    subnet_ua_hash TEXT NOT NULL DEFAULT '',
    ua_lang_hash TEXT NOT NULL DEFAULT '',
    device_fp_hash TEXT NOT NULL DEFAULT '',
    client_hash TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_developer_abuse_events_created
    ON telemetry_auth.developer_abuse_events (created_at DESC);
