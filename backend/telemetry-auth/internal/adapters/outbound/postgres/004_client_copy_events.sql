CREATE TABLE IF NOT EXISTS telemetry_auth.client_copy_events (
    id BIGSERIAL PRIMARY KEY,
    client_hash CHAR(64) NOT NULL REFERENCES telemetry_auth.client_instances(client_hash) ON DELETE CASCADE,
    app_version VARCHAR(32) NOT NULL,
    route VARCHAR(32) NOT NULL,
    browser_family VARCHAR(24) NOT NULL,
    os_family VARCHAR(24) NOT NULL,
    device_form_factor VARCHAR(24) NOT NULL,
    ip_hash CHAR(64) NOT NULL,
    copied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ip_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS idx_client_copy_events_hash_time
    ON telemetry_auth.client_copy_events (client_hash, copied_at DESC);
