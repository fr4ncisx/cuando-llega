CREATE TABLE IF NOT EXISTS telemetry_auth.developer_accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS telemetry_auth.developer_api_keys (
    id TEXT PRIMARY KEY,
    developer_id TEXT NOT NULL REFERENCES telemetry_auth.developer_accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ NULL,
    revoked_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_developer_api_keys_developer_created
    ON telemetry_auth.developer_api_keys (developer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_developer_api_keys_hash_active
    ON telemetry_auth.developer_api_keys (key_hash)
    WHERE revoked_at IS NULL;
