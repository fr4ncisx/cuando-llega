CREATE SCHEMA IF NOT EXISTS telemetry_auth;

CREATE TABLE IF NOT EXISTS telemetry_auth.usage_events (
    id BIGSERIAL PRIMARY KEY,
    event_type TEXT NOT NULL,
    origin TEXT NOT NULL,
    carrier_filter TEXT NOT NULL,
    mode_filter TEXT NOT NULL,
    theme TEXT NOT NULL,
    browser_family TEXT NOT NULL,
    os_family TEXT NOT NULL,
    device_form_factor TEXT NOT NULL,
    viewport_bucket TEXT NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    local_hour SMALLINT NOT NULL CHECK (local_hour >= 0 AND local_hour <= 23),
    local_date DATE NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_usage_events_local_date_origin
    ON telemetry_auth.usage_events (local_date, origin, local_hour);

CREATE TABLE IF NOT EXISTS telemetry_auth.admin_accounts (
    username TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    encrypted_totp_secret BYTEA,
    last_totp_step BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
