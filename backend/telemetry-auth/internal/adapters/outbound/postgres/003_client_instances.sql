CREATE TABLE IF NOT EXISTS telemetry_auth.client_instances (
    client_hash CHAR(64) PRIMARY KEY,
    app_version VARCHAR(32) NOT NULL,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (client_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS idx_client_instances_version_seen
    ON telemetry_auth.client_instances (app_version, last_seen_at DESC);
